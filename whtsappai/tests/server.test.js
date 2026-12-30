"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { Store } = require("../src/store");
const { createApplication } = require("../server");

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
  await new Promise((resolve) => server.close(resolve));
}

test("serves the dashboard, protects owner APIs with the configured token, and validates setup", async () => {
  const store = new Store();
  const env = { HOST: "127.0.0.1", DASHBOARD_TOKEN: "dashboard-secret" };
  const server = createApplication({ store, env, logger: { error() {} } });
  const origin = await listen(server);
  try {
    const page = await fetch(`${origin}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Business Agent/);

    const locked = await fetch(`${origin}/api/dashboard`);
    assert.equal(locked.status, 401);
    const health = await fetch(`${origin}/api/health`);
    assert.equal(health.status, 200);

    const invalid = await fetch(`${origin}/api/business`, {
      method: "POST",
      headers: { Authorization: "Bearer dashboard-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "", ownerPhone: "123", whatsappPhoneNumberId: "", currency: "US", timezone: "Mars/Olympus" }),
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /Business name is required/);

    const saved = await fetch(`${origin}/api/business`, {
      method: "POST",
      headers: { Authorization: "Bearer dashboard-secret", "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "North Star Cleaning",
        ownerPhone: "+2348012345678",
        whatsappPhoneNumberId: "1234567890",
        currency: "NGN",
        timezone: "Africa/Lagos",
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).business.owner_phone, "2348012345678");
  } finally {
    await close(server);
    store.close();
  }
});

test("verifies Meta webhooks, processes messages once, and sends through Cloud API", async () => {
  const store = new Store();
  store.saveBusiness({
    name: "North Star Cleaning",
    ownerPhone: "2348012345678",
    whatsappPhoneNumberId: "1234567890",
    currency: "NGN",
    timezone: "Africa/Lagos",
  });
  const sends = [];
  const env = {
    HOST: "127.0.0.1",
    OPENAI_API_KEY: "openai-test",
    WHATSAPP_ACCESS_TOKEN: "whatsapp-test",
    WHATSAPP_VERIFY_TOKEN: "verify-test",
    WHATSAPP_APP_SECRET: "app-secret",
    WHATSAPP_GRAPH_VERSION: "v23.0",
  };
  const fetchImpl = async (url, options) => {
    if (url === "https://api.openai.com/v1/responses") {
      return new Response(JSON.stringify({ output_text: "We can help with that. What date works for you?" }), { status: 200 });
    }
    if (url.startsWith("https://graph.facebook.com/")) {
      sends.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ messages: [{ id: "wamid.reply" }] }), { status: 200 });
    }
    throw new Error(`Unexpected request to ${url}`);
  };
  const server = createApplication({ store, env, fetchImpl, logger: { error() {} } });
  const origin = await listen(server);
  try {
    const verifyUrl = new URL(`${origin}/webhook`);
    verifyUrl.searchParams.set("hub.mode", "subscribe");
    verifyUrl.searchParams.set("hub.verify_token", "verify-test");
    verifyUrl.searchParams.set("hub.challenge", "challenge-value");
    const verification = await fetch(verifyUrl);
    assert.equal(verification.status, 200);
    assert.equal(await verification.text(), "challenge-value");

    const payload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{
        changes: [{
          value: {
            metadata: { phone_number_id: "1234567890" },
            messages: [{
              id: "wamid.inbound",
              from: "2348098765432",
              type: "text",
              text: { body: "Do you offer deep cleaning?" },
            }],
          },
        }],
      }],
    });
    const rawBody = Buffer.from(payload);
    const signature = `sha256=${createHmac("sha256", env.WHATSAPP_APP_SECRET).update(rawBody).digest("hex")}`;
    const inbound = () => fetch(`${origin}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
      body: rawBody,
    });

    const rejected = await fetch(`${origin}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=bad" },
      body: rawBody,
    });
    assert.equal(rejected.status, 401);

    const accepted = await inbound();
    assert.deepEqual(await accepted.json(), { received: 1 });
    const duplicate = await inbound();
    assert.deepEqual(await duplicate.json(), { received: 0 });

    for (let attempt = 0; attempt < 30 && store.listMessages()[0]?.status !== "sent"; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(store.listMessages()[0].status, "sent");
    assert.equal(sends.length, 1);
    assert.equal(sends[0].to, "2348098765432");
    assert.equal(sends[0].text.body, "We can help with that. What date works for you?");
  } finally {
    await close(server);
    store.close();
  }
});
