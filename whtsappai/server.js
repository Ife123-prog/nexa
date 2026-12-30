"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { timingSafeEqual } = require("node:crypto");
const { Store } = require("./src/store");
const { assistantReply } = require("./src/agent");
const { readIncomingMessages, sendTextMessage, verifySignature } = require("./src/whatsapp");

const ROOT = __dirname;
const PUBLIC_ROOT = path.join(ROOT, "public");
const MAX_BODY_BYTES = 1024 * 1024;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function safeEqualString(first, second) {
  if (typeof first !== "string" || typeof second !== "string" || first.length !== second.length) return false;
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  return firstBuffer.length === secondBuffer.length && timingSafeEqual(firstBuffer, secondBuffer);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        reject(Object.assign(new Error("Request body is too large."), { statusCode: 413 }));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

function parseJson(rawBody) {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 });
  }
}

function validateBusiness(input) {
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 120) : "";
  const ownerPhone = typeof input?.ownerPhone === "string" ? input.ownerPhone.trim() : "";
  const whatsappPhoneNumberId = typeof input?.whatsappPhoneNumberId === "string" ? input.whatsappPhoneNumberId.trim() : "";
  const currency = typeof input?.currency === "string" ? input.currency.trim().toUpperCase() : "";
  const timezone = typeof input?.timezone === "string" ? input.timezone.trim() : "";
  if (!name) throw Object.assign(new Error("Business name is required."), { statusCode: 400 });
  if (!/^\+?[1-9]\d{6,14}$/.test(ownerPhone)) {
    throw Object.assign(new Error("Owner WhatsApp number must use international format."), { statusCode: 400 });
  }
  if (!/^\d{5,30}$/.test(whatsappPhoneNumberId)) {
    throw Object.assign(new Error("A valid WhatsApp phone number ID is required."), { statusCode: 400 });
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw Object.assign(new Error("Currency must be a three-letter ISO code, such as NGN or USD."), { statusCode: 400 });
  }
  try {
    new Intl.NumberFormat("en", { style: "currency", currency });
    new Intl.DateTimeFormat("en", { timeZone: timezone || "UTC" });
  } catch {
    throw Object.assign(new Error("Choose a valid currency and timezone."), { statusCode: 400 });
  }
  return { name, ownerPhone: ownerPhone.replace(/^\+/, ""), whatsappPhoneNumberId, currency, timezone: timezone || "UTC" };
}

function validateService(input) {
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 100) : "";
  const description = typeof input?.description === "string" ? input.description.trim().slice(0, 500) : "";
  const priceMinor = Number(input?.priceMinor);
  const durationMinutes = Number(input?.durationMinutes);
  if (!name || !Number.isSafeInteger(priceMinor) || priceMinor < 0 || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    throw Object.assign(new Error("Provide a service name, a non-negative price in minor currency units, and a duration from 1 to 1440 minutes."), { statusCode: 400 });
  }
  return { name, description, priceMinor, durationMinutes };
}

function validateInventory(input) {
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 100) : "";
  const quantity = Number(input?.quantity);
  const reorderLevel = Number(input?.reorderLevel ?? 0);
  const unit = typeof input?.unit === "string" ? input.unit.trim().slice(0, 30) || "units" : "units";
  if (!name || !Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(reorderLevel) || reorderLevel < 0) {
    throw Object.assign(new Error("Provide an item name and non-negative quantity and reorder level."), { statusCode: 400 });
  }
  return { name, quantity, reorderLevel, unit };
}

function validatePhone(value) {
  return typeof value === "string" && /^\+?[1-9]\d{6,14}$/.test(value);
}

function approvalMessage(action) {
  const payload = action.payload;
  if (action.actionType === "booking") {
    return `Your booking request for ${payload.serviceName} at ${payload.startsAt} has been reviewed. Please contact the business if you need more details.`;
  }
  if (action.actionType === "quote") {
    return `Your quote request for ${payload.description} has been reviewed. Please contact the business for the approved quote details.`;
  }
  if (action.actionType === "invoice") {
    return "The business has approved and recorded your invoice request. Please contact them for the official invoice.";
  }
  return "";
}

function createApplication({ store, env = process.env, fetchImpl = fetch, logger = console } = {}) {
  const dataPath = env.DATABASE_PATH
    ? path.resolve(ROOT, env.DATABASE_PATH)
    : path.join(ROOT, "data", "business-agent.sqlite");
  const activeStore = store || (() => {
    fs.mkdirSync(path.dirname(dataPath), { recursive: true });
    return new Store(dataPath);
  })();
  let queueRunning = false;

  async function processQueue() {
    if (queueRunning) return;
    queueRunning = true;
    try {
      while (true) {
        const message = activeStore.getQueuedMessages(1)[0];
        if (!message) break;
        activeStore.updateMessageStatus(message.id, "processing");
        try {
          const business = activeStore.getBusiness();
          const text = await assistantReply({
            text: message.body,
            fromPhone: message.fromPhone,
            actorType: message.actorType,
            store: activeStore,
            env,
            fetchImpl,
          });
          await sendTextMessage({
            phoneNumberId: business.whatsapp_phone_number_id,
            recipient: message.fromPhone,
            text,
            env,
            fetchImpl,
          });
          activeStore.updateMessageStatus(message.id, "sent");
        } catch (error) {
          activeStore.updateMessageStatus(message.id, "failed", error.message);
          logger.error(`Message processing failed for ${message.id}: ${error.message}`);
        }
      }
    } finally {
      queueRunning = false;
      if (activeStore.getQueuedMessages(1).length) setImmediate(processQueue);
    }
  }

  function authorizedDashboardRequest(req, res) {
    const token = env.DASHBOARD_TOKEN;
    if (!token) return true;
    const authorization = req.headers.authorization || "";
    if (safeEqualString(authorization, `Bearer ${token}`)) return true;
    sendJson(res, 401, { error: "Dashboard access token required." });
    return false;
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, {
        status: "ok",
        aiConfigured: Boolean(env.OPENAI_API_KEY),
        whatsappConfigured: Boolean(env.WHATSAPP_ACCESS_TOKEN),
        webhookConfigured: Boolean(env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN),
      });
    }

    if (url.pathname === "/webhook" && req.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      if (mode === "subscribe" && challenge && safeEqualString(token, env.WHATSAPP_VERIFY_TOKEN || "")) {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        return res.end(challenge);
      }
      return sendJson(res, 403, { error: "Webhook verification failed." });
    }

    if (url.pathname === "/webhook" && req.method === "POST") {
      let rawBody;
      try {
        rawBody = await readBody(req);
      } catch (error) {
        return sendJson(res, error.statusCode || 400, { error: error.message });
      }
      if (!env.WHATSAPP_APP_SECRET) return sendJson(res, 503, { error: "WHATSAPP_APP_SECRET is not configured." });
      if (!verifySignature(rawBody, req.headers["x-hub-signature-256"], env.WHATSAPP_APP_SECRET)) {
        return sendJson(res, 401, { error: "Webhook signature is invalid." });
      }
      let payload;
      try {
        payload = parseJson(rawBody);
      } catch (error) {
        return sendJson(res, error.statusCode || 400, { error: error.message });
      }
      let accepted = 0;
      for (const message of readIncomingMessages(payload)) {
        const business = activeStore.findBusinessByPhoneNumberId(message.phoneNumberId);
        if (!business) {
          logger.error(`Received a WhatsApp message for an unconfigured phone number ID: ${message.phoneNumberId}`);
          continue;
        }
        const actorType = message.fromPhone === business.owner_phone ? "owner" : "customer";
        if (activeStore.insertMessage({ ...message, actorType })) accepted += 1;
      }
      sendJson(res, 200, { received: accepted });
      if (accepted) setImmediate(processQueue);
      return;
    }

    if (url.pathname.startsWith("/api/") && !authorizedDashboardRequest(req, res)) return;

    if (url.pathname === "/api/dashboard" && req.method === "GET") {
      return sendJson(res, 200, activeStore.getDashboard());
    }

    if (url.pathname === "/api/business" && req.method === "POST") {
      const input = validateBusiness(parseJson(await readBody(req)));
      return sendJson(res, 200, { business: activeStore.saveBusiness(input) });
    }

    if (url.pathname === "/api/services" && req.method === "POST") {
      return sendJson(res, 201, { service: activeStore.createService(validateService(parseJson(await readBody(req)))) });
    }

    if (url.pathname === "/api/inventory" && req.method === "POST") {
      return sendJson(res, 201, { item: activeStore.createInventoryItem(validateInventory(parseJson(await readBody(req)))) });
    }

    if (url.pathname === "/api/marketing/consents" && req.method === "POST") {
      const input = parseJson(await readBody(req));
      if (!validatePhone(input.phone) || !["opted_in", "opted_out"].includes(input.status)) {
        return sendJson(res, 400, { error: "Provide a valid customer phone and explicit opted_in or opted_out status." });
      }
      const source = typeof input.source === "string" ? input.source.trim().slice(0, 120) : "";
      if (input.status === "opted_in" && !source) {
        return sendJson(res, 400, { error: "Record how the customer gave marketing consent." });
      }
      return sendJson(res, 200, {
        consent: activeStore.recordMarketingConsent(input.phone, input.status, source || "customer opt-out"),
      });
    }

    const taskMatch = url.pathname.match(/^\/api\/operations\/tasks\/([0-9a-f-]{36})$/i);
    if (taskMatch && req.method === "PATCH") {
      const input = parseJson(await readBody(req));
      if (!["open", "in_progress", "done"].includes(input.status)) {
        return sendJson(res, 400, { error: "Task status must be open, in_progress, or done." });
      }
      const updated = activeStore.updateOperationsTask(taskMatch[1], input.status);
      return updated
        ? sendJson(res, 200, { status: input.status })
        : sendJson(res, 404, { error: "Operations task not found." });
    }

    const approvalMatch = url.pathname.match(/^\/api\/approvals\/([0-9a-f-]{36})$/i);
    if (approvalMatch && req.method === "POST") {
      const input = parseJson(await readBody(req));
      if (!["approve", "reject"].includes(input.decision)) {
        return sendJson(res, 400, { error: "Decision must be approve or reject." });
      }
      const action = activeStore.resolvePendingAction(approvalMatch[1], input.decision);
      if (!action) return sendJson(res, 404, { error: "Pending approval not found." });
      const result = { action, notification: { sent: false, reason: "No customer notification was required." } };
      const recipient = action.customerPhone || action.payload.customerPhone || "";
      const text = approvalMessage(action);
      if (input.decision === "approve" && recipient && text) {
        try {
          const business = activeStore.getBusiness();
          await sendTextMessage({
            phoneNumberId: business.whatsapp_phone_number_id,
            recipient,
            text,
            env,
            fetchImpl,
          });
          result.notification = { sent: true };
        } catch (error) {
          result.notification = { sent: false, reason: error.message };
        }
      }
      return sendJson(res, 200, result);
    }

    if (url.pathname === "/api/test-message" && req.method === "POST") {
      const input = parseJson(await readBody(req));
      const business = activeStore.getBusiness();
      if (!business) return sendJson(res, 409, { error: "Set up the business profile first." });
      if (!validatePhone(input.fromPhone) || typeof input.text !== "string" || !input.text.trim()) {
        return sendJson(res, 400, { error: "Provide a valid sender phone and message." });
      }
      const fromPhone = input.fromPhone.replace(/^\+/, "");
      const actorType = fromPhone === business.owner_phone ? "owner" : "customer";
      const reply = await assistantReply({
        text: input.text.trim(),
        fromPhone,
        actorType,
        store: activeStore,
        env,
        fetchImpl,
      });
      return sendJson(res, 200, { actorType, reply });
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      return res.end();
    }
    let requestedPath;
    try {
      requestedPath = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const relativePath = requestedPath === "/" ? "index.html" : requestedPath.replace(/^\/+/, "");
    const filePath = path.resolve(PUBLIC_ROOT, relativePath);
    if (!filePath.startsWith(`${PUBLIC_ROOT}${path.sep}`) || path.basename(filePath).startsWith(".")) {
      res.writeHead(404);
      return res.end();
    }
    const extension = path.extname(filePath).toLowerCase();
    if (!MIME_TYPES[extension]) {
      res.writeHead(404);
      return res.end();
    }
    fs.readFile(filePath, (error, content) => {
      if (error) {
        res.writeHead(error.code === "ENOENT" ? 404 : 500);
        return res.end();
      }
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[extension],
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (req.method === "HEAD") return res.end();
      res.end(content);
    });
  }

  const host = env.HOST || "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && !env.DASHBOARD_TOKEN) {
    throw new Error("DASHBOARD_TOKEN is required before binding the dashboard to a non-local address.");
  }
  const server = http.createServer((req, res) => {
    Promise.resolve(handle(req, res)).catch((error) => {
      logger.error(`Request failed: ${error.message}`);
      if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: error.message || "The request could not be completed." });
      else res.destroy();
    });
  });
  if (!store) setImmediate(processQueue);
  return server;
}

if (require.main === module) {
  const envPath = path.join(ROOT, ".env.local");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
      }
    }
  }
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.PORT) || 4180;
  createApplication({ env: process.env }).listen(port, host, () => {
    console.log(`WhatsApp business agent listening at http://${host}:${port}`);
  });
}

module.exports = { createApplication, validateBusiness, validateInventory, validateService };
