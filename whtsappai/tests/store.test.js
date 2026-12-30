"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Store } = require("../src/store");

function createConfiguredStore() {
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

test("keeps sensitive business actions pending until the owner approves them", () => {
  const store = createConfiguredStore();
  try {
    const action = store.createPendingAction({
      actionType: "expense",
      payload: { description: "Cleaning supplies", amountMinor: 250000 },
      requesterPhone: "2348012345678",
    });

    assert.equal(store.getDashboard().transactions.length, 0);
    assert.equal(store.getDashboard().pendingActions.length, 1);

    const approved = store.resolvePendingAction(action.id, "approve");
    assert.equal(approved.status, "approved");
    assert.equal(store.getDashboard().transactions[0].description, "Cleaning supplies");
    assert.equal(store.resolvePendingAction(action.id, "approve"), null);
  } finally {
    store.close();
  }
});

test("rejected actions do not change bookings or inventory", () => {
  const store = createConfiguredStore();
  try {
    const booking = store.createPendingAction({
      actionType: "booking",
      customerPhone: "2348098765432",
      payload: {
        serviceName: "Deep cleaning",
        customerName: "A Customer",
        startsAt: "2027-01-01T10:00:00.000Z",
      },
    });
    const stock = store.createPendingAction({
      actionType: "inventory",
      payload: { name: "Gloves", quantity: 12, unit: "boxes" },
    });

    store.resolvePendingAction(booking.id, "reject");
    store.resolvePendingAction(stock.id, "reject");

    const dashboard = store.getDashboard();
    assert.equal(dashboard.bookings.length, 0);
    assert.equal(dashboard.inventory.length, 0);
    assert.equal(dashboard.pendingActions.length, 0);
  } finally {
    store.close();
  }
});

test("marketing approval saves a draft but never sends it", () => {
  const store = createConfiguredStore();
  try {
    const draft = store.createPendingAction({
      actionType: "marketing",
      payload: {
        objective: "Promote a seasonal cleaning package",
        audience: "Customers who opted into updates",
        message: "Book your seasonal service this week.",
      },
    });

    store.resolvePendingAction(draft.id, "approve");

    assert.equal(store.getDashboard().marketingCampaigns[0].status, "approved_draft");
    assert.equal(store.getDashboard().pendingActions.length, 0);
    assert.deepEqual(store.getDashboard().marketingConsents, []);
  } finally {
    store.close();
  }
});

test("records explicit marketing opt-in and opt-out state", () => {
  const store = createConfiguredStore();
  try {
    store.recordMarketingConsent("2348098765432", "opted_in", "WhatsApp keyword opt-in");
    store.recordMarketingConsent("2348098765432", "opted_out", "Customer requested STOP");

    const [consent] = store.getDashboard().marketingConsents;
    assert.equal(consent.status, "opted_out");
    assert.equal(consent.source, "Customer requested STOP");
  } finally {
    store.close();
  }
});

test("reports finance, stock, and operations without including records outside the date range", () => {
  const store = createConfiguredStore();
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [year, month, day] = today.split("-").map(Number);
    const yesterday = new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
    const income = store.createPendingAction({
      actionType: "income",
      payload: { description: "Service payment", amountMinor: 500000 },
    });
    store.resolvePendingAction(income.id, "approve");
    store.createInventoryItem({ name: "Detergent", quantity: 1, unit: "bottles", reorderLevel: 2 });
    const task = store.createPendingAction({
      actionType: "operation_task",
      payload: { title: "Restock detergent", description: "", dueAt: "" },
    });
    store.resolvePendingAction(task.id, "approve");

    const report = store.getBusinessReport(today, today);
    assert.equal(report.transactions[0].kind, "income");
    assert.equal(report.transactions[0].amountMinor, 500000);
    assert.equal(report.lowStockItems[0].name, "Detergent");
    assert.equal(report.openOperationsTasks[0].title, "Restock detergent");
    assert.deepEqual(store.getBusinessReport(yesterday, yesterday).transactions, []);
  } finally {
    store.close();
  }
});
