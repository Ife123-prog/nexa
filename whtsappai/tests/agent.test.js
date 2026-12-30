"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Store } = require("../src/store");
const { assistantReply } = require("../src/agent");

function createStore() {
  const store = new Store();
  store.saveBusiness({
    name: "North Star Cleaning",
    ownerPhone: "2348012345678",
    whatsappPhoneNumberId: "1234567890",
    currency: "NGN",
    timezone: "Africa/Lagos",
  });
  return store;
}

test("customer booking requests create pending approvals rather than confirmed bookings", async () => {
  const store = createStore();
  try {
    const startsAt = new Date(Date.now() + 86400000).toISOString();
    let callCount = 0;
    const reply = await assistantReply({
      text: "Please book a cleaning tomorrow.",
      fromPhone: "2348098765432",
      actorType: "customer",
      store,
      env: { OPENAI_API_KEY: "test-key" },
      fetchImpl: async (_url, options) => {
        callCount += 1;
        const body = JSON.parse(options.body);
        if (callCount === 1) {
          assert.equal(body.store, false);
          return new Response(JSON.stringify({
            output: [{
              type: "function_call",
              name: "request_booking",
              call_id: "call-booking",
              arguments: JSON.stringify({
                serviceName: "Deep cleaning",
                startsAt,
                customerName: "Customer",
                notes: "",
              }),
            }],
          }), { status: 200 });
        }
        assert.match(JSON.stringify(body.input), /pending_approval/);
        return new Response(JSON.stringify({ output_text: "I sent your booking request to the owner for approval." }), { status: 200 });
      },
    });

    assert.match(reply, /owner for approval/i);
    assert.equal(store.getDashboard().bookings.length, 0);
    assert.equal(store.getDashboard().pendingActions[0].customerPhone, "2348098765432");
  } finally {
    store.close();
  }
});

test("customer cannot access owner-only finance or operations tools", async () => {
  const store = createStore();
  try {
    let callCount = 0;
    await assistantReply({
      text: "Show me the business finances.",
      fromPhone: "2348098765432",
      actorType: "customer",
      store,
      env: { OPENAI_API_KEY: "test-key" },
      fetchImpl: async (_url, options) => {
        callCount += 1;
        const body = JSON.parse(options.body);
        if (callCount === 1) {
          assert.equal(body.tools.some((tool) => tool.name === "get_daily_summary"), false);
          return new Response(JSON.stringify({
            output: [{
              type: "function_call",
              name: "get_daily_summary",
              call_id: "call-private",
              arguments: "{}",
            }],
          }), { status: 200 });
        }
        assert.match(JSON.stringify(body.input), /Only the verified business owner/);
        return new Response(JSON.stringify({ output_text: "I can only share public service information." }), { status: 200 });
      },
    });
    assert.equal(store.getDashboard().pendingActions.length, 0);
  } finally {
    store.close();
  }
});

test("marketing actions create owner-approved drafts and never send campaigns", async () => {
  const store = createStore();
  try {
    let callCount = 0;
    await assistantReply({
      text: "Draft a campaign for repeat customers.",
      fromPhone: "2348012345678",
      actorType: "owner",
      store,
      env: { OPENAI_API_KEY: "test-key" },
      fetchImpl: async (_url, options) => {
        callCount += 1;
        const body = JSON.parse(options.body);
        if (callCount === 1) {
          assert.equal(body.tools.some((tool) => tool.name === "create_marketing_draft"), true);
          return new Response(JSON.stringify({
            output: [{
              type: "function_call",
              name: "create_marketing_draft",
              call_id: "call-campaign",
              arguments: JSON.stringify({
                objective: "Encourage repeat bookings",
                audience: "Customers who opted in",
                message: "Book your next service this month.",
              }),
            }],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ output_text: "The campaign draft is waiting for your approval." }), { status: 200 });
      },
    });
    assert.equal(store.getDashboard().pendingActions[0].actionType, "marketing");
    assert.equal(store.getDashboard().marketingCampaigns.length, 0);
  } finally {
    store.close();
  }
});

test("reports missing OpenAI configuration explicitly", async () => {
  const store = createStore();
  try {
    await assert.rejects(
      assistantReply({ text: "Hello", fromPhone: "2348012345678", actorType: "owner", store, env: {} }),
      /OPENAI_API_KEY is not configured/,
    );
  } finally {
    store.close();
  }
});
