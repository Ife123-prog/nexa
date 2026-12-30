"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { readIncomingMessages, sendTextMessage, verifySignature } = require("../src/whatsapp");

test("verifies WhatsApp webhook signatures with the app secret", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const signature = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;

  assert.equal(verifySignature(body, signature, "app-secret"), true);
  assert.equal(verifySignature(body, signature, "wrong-secret"), false);
  assert.equal(verifySignature(body, signature, ""), false);
});

test("parses only incoming text messages and ignores status callbacks", () => {
  const messages = readIncomingMessages({
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        value: {
          metadata: { phone_number_id: "123456" },
          messages: [
            { id: "msg-1", from: "2348012345678", type: "text", text: { body: "Can I book a cleaning?" } },
            { id: "msg-2", from: "2348012345678", type: "image" },
          ],
          statuses: [{ id: "msg-3", status: "delivered" }],
        },
      }],
    }],
  });

  assert.deepEqual(messages, [{
    phoneNumberId: "123456",
    id: "msg-1",
    fromPhone: "2348012345678",
    body: "Can I book a cleaning?",
  }]);
});

test("sends text through the official Cloud API with normalized recipient numbers", async () => {
  let request;
  await sendTextMessage({
    phoneNumberId: "123456789",
    recipient: "+2348012345678",
    text: "Hello",
    env: { WHATSAPP_ACCESS_TOKEN: "test-token", WHATSAPP_GRAPH_VERSION: "v23.0" },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ messages: [{ id: "wamid.test" }] }), { status: 200 });
    },
  });

  assert.equal(request.url, "https://graph.facebook.com/v23.0/123456789/messages");
  assert.match(request.options.headers.Authorization, /^Bearer test-token$/);
  assert.equal(JSON.parse(request.options.body).to, "2348012345678");
});

test("requires a configured access token before sending", async () => {
  await assert.rejects(
    sendTextMessage({
      phoneNumberId: "123456789",
      recipient: "2348012345678",
      text: "Hello",
      env: {},
    }),
    /WHATSAPP_ACCESS_TOKEN is not configured/,
  );
});
