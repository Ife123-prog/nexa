"use strict";

const { createHmac, timingSafeEqual } = require("node:crypto");

function verifySignature(rawBody, signature, appSecret) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== "string" || !appSecret) return false;
  const expected = `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signature);
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

function readIncomingMessages(payload) {
  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) return [];
  const messages = [];
  for (const entry of payload.entry) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      const value = change.value;
      const phoneNumberId = value?.metadata?.phone_number_id;
      for (const message of Array.isArray(value?.messages) ? value.messages : []) {
        if (
          message.type !== "text"
          || typeof phoneNumberId !== "string"
          || typeof message.id !== "string"
          || typeof message.from !== "string"
          || typeof message.text?.body !== "string"
        ) continue;
        messages.push({
          phoneNumberId,
          id: message.id,
          fromPhone: message.from,
          body: message.text.body.slice(0, 4000),
        });
      }
    }
  }
  return messages;
}

async function sendTextMessage({ phoneNumberId, recipient, text, env = process.env, fetchImpl = fetch }) {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN;
  const graphVersion = env.WHATSAPP_GRAPH_VERSION || "v23.0";
  if (!accessToken) throw new Error("WHATSAPP_ACCESS_TOKEN is not configured.");
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(phoneNumberId) || !/^\+?\d{7,20}$/.test(recipient)) {
    throw new Error("A valid WhatsApp phone number ID and recipient are required.");
  }
  if (!/^v\d+\.\d+$/.test(graphVersion)) throw new Error("WHATSAPP_GRAPH_VERSION has an invalid format.");
  if (typeof text !== "string" || !text.trim()) throw new Error("A non-empty WhatsApp message is required.");

  let response;
  try {
    response = await fetchImpl(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient.replace(/^\+/, ""),
        type: "text",
        text: { body: text.slice(0, 4096) },
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("The WhatsApp service could not be reached.");
  }
  if (!response.ok) {
    throw new Error(`WhatsApp could not send the message (HTTP ${response.status}).`);
  }
  return response.json();
}

module.exports = { readIncomingMessages, sendTextMessage, verifySignature };
