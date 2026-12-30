"use strict";

const { randomUUID } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const BUSINESS_ID = "default";

function now() {
  return new Date().toISOString();
}

class Store {
  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS businesses (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Services',
        owner_phone TEXT NOT NULL,
        whatsapp_phone_number_id TEXT NOT NULL UNIQUE,
        currency TEXT NOT NULL DEFAULT 'NGN',
        timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS services (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        UNIQUE (business_id, phone)
      );

      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        customer_phone TEXT NOT NULL,
        customer_name TEXT NOT NULL DEFAULT '',
        service_id TEXT REFERENCES services(id) ON DELETE SET NULL,
        service_name TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'quote', 'invoice')),
        description TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
        currency TEXT NOT NULL,
        counterparty TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('approved', 'paid', 'unpaid')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS inventory_items (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 0,
        unit TEXT NOT NULL DEFAULT 'units',
        reorder_level REAL NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE (business_id, name)
      );

      CREATE TABLE IF NOT EXISTS pending_actions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        action_type TEXT NOT NULL CHECK (action_type IN ('booking', 'quote', 'invoice', 'expense', 'income', 'inventory', 'operation_task', 'marketing')),
        payload_json TEXT NOT NULL,
        requester_phone TEXT NOT NULL DEFAULT '',
        customer_phone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        from_phone TEXT NOT NULL,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('owner', 'customer')),
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'sent', 'failed')),
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS operations_tasks (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        due_at TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'done')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS marketing_campaigns (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        objective TEXT NOT NULL,
        audience TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'approved_draft')),
        created_at TEXT NOT NULL,
        approved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS customer_marketing_consents (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        customer_phone TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('opted_in', 'opted_out')),
        source TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        UNIQUE (business_id, customer_phone)
      );
    `);
  }

  getBusiness() {
    return this.db.prepare("SELECT * FROM businesses WHERE id = ?").get(BUSINESS_ID) || null;
  }

  findBusinessByPhoneNumberId(phoneNumberId) {
    return this.db.prepare("SELECT * FROM businesses WHERE whatsapp_phone_number_id = ?").get(phoneNumberId) || null;
  }

  saveBusiness(input) {
    const timestamp = now();
    this.db.prepare(`
      INSERT INTO businesses
        (id, name, category, owner_phone, whatsapp_phone_number_id, currency, timezone, created_at, updated_at)
      VALUES (?, ?, 'Services', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        owner_phone = excluded.owner_phone,
        whatsapp_phone_number_id = excluded.whatsapp_phone_number_id,
        currency = excluded.currency,
        timezone = excluded.timezone,
        updated_at = excluded.updated_at
    `).run(
      BUSINESS_ID,
      input.name,
      input.ownerPhone,
      input.whatsappPhoneNumberId,
      input.currency,
      input.timezone,
      timestamp,
      timestamp,
    );
    return this.getBusiness();
  }

  createService(input) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile before adding services.");
    const service = {
      id: randomUUID(),
      businessId: business.id,
      ...input,
      createdAt: now(),
    };
    this.db.prepare(`
      INSERT INTO services (id, business_id, name, description, price_minor, duration_minutes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(service.id, service.businessId, service.name, service.description, service.priceMinor, service.durationMinutes, service.createdAt);
    return service;
  }

  listServices() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, name, description, price_minor AS priceMinor, duration_minutes AS durationMinutes, active
      FROM services WHERE business_id = ? ORDER BY name COLLATE NOCASE
    `).all(business.id);
  }

  createInventoryItem(input) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile before adding inventory.");
    const id = randomUUID();
    const timestamp = now();
    this.db.prepare(`
      INSERT INTO inventory_items (id, business_id, name, quantity, unit, reorder_level, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(business_id, name) DO UPDATE SET
        quantity = excluded.quantity,
        unit = excluded.unit,
        reorder_level = excluded.reorder_level,
        updated_at = excluded.updated_at
    `).run(id, business.id, input.name, input.quantity, input.unit, input.reorderLevel, timestamp);
    return this.db.prepare(`
      SELECT id, name, quantity, unit, reorder_level AS reorderLevel, updated_at AS updatedAt
      FROM inventory_items WHERE business_id = ? AND name = ?
    `).get(business.id, input.name);
  }

  listInventory() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, name, quantity, unit, reorder_level AS reorderLevel, updated_at AS updatedAt
      FROM inventory_items WHERE business_id = ? ORDER BY name COLLATE NOCASE
    `).all(business.id);
  }

  listOperationsTasks() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, title, description, due_at AS dueAt, status, created_at AS createdAt
      FROM operations_tasks WHERE business_id = ? ORDER BY
        CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
        due_at, created_at DESC LIMIT 100
    `).all(business.id);
  }

  updateOperationsTask(id, status) {
    const business = this.getBusiness();
    if (!business) return false;
    const result = this.db.prepare(`
      UPDATE operations_tasks SET status = ?
      WHERE id = ? AND business_id = ?
    `).run(status, id, business.id);
    return Number(result.changes) === 1;
  }

  listMarketingCampaigns() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, objective, audience, message, status, created_at AS createdAt, approved_at AS approvedAt
      FROM marketing_campaigns WHERE business_id = ? ORDER BY created_at DESC LIMIT 50
    `).all(business.id);
  }

  recordMarketingConsent(customerPhone, status, source) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile before recording consent.");
    const timestamp = now();
    this.db.prepare(`
      INSERT INTO customer_marketing_consents (id, business_id, customer_phone, status, source, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(business_id, customer_phone) DO UPDATE SET
        status = excluded.status, source = excluded.source, recorded_at = excluded.recorded_at
    `).run(randomUUID(), business.id, customerPhone, status, source, timestamp);
    return this.db.prepare(`
      SELECT customer_phone AS customerPhone, status, source, recorded_at AS recordedAt
      FROM customer_marketing_consents WHERE business_id = ? AND customer_phone = ?
    `).get(business.id, customerPhone);
  }

  listMarketingConsents() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT customer_phone AS customerPhone, status, source, recorded_at AS recordedAt
      FROM customer_marketing_consents WHERE business_id = ? ORDER BY recorded_at DESC LIMIT 100
    `).all(business.id);
  }

  createPendingAction(input) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile before using the assistant.");
    const action = {
      id: randomUUID(),
      businessId: business.id,
      actionType: input.actionType,
      payload: input.payload,
      requesterPhone: input.requesterPhone || "",
      customerPhone: input.customerPhone || "",
      createdAt: now(),
    };
    this.db.prepare(`
      INSERT INTO pending_actions
        (id, business_id, action_type, payload_json, requester_phone, customer_phone, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      action.id,
      action.businessId,
      action.actionType,
      JSON.stringify(action.payload),
      action.requesterPhone,
      action.customerPhone,
      action.createdAt,
    );
    return { ...action, status: "pending" };
  }

  listPendingActions() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, action_type AS actionType, payload_json AS payloadJson,
        requester_phone AS requesterPhone, customer_phone AS customerPhone, created_at AS createdAt
      FROM pending_actions WHERE business_id = ? AND status = 'pending'
      ORDER BY created_at ASC
    `).all(business.id).map((action) => ({
      ...action,
      payload: JSON.parse(action.payloadJson),
      payloadJson: undefined,
    }));
  }

  resolvePendingAction(id, decision) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile first.");
    const action = this.db.prepare(`
      SELECT * FROM pending_actions WHERE id = ? AND business_id = ? AND status = 'pending'
    `).get(id, business.id);
    if (!action) return null;

    const payload = JSON.parse(action.payload_json);
    const timestamp = now();
    this.db.exec("BEGIN");
    try {
      if (decision === "approve") this.#applyAction(action.action_type, payload, business);
      this.db.prepare(`
        UPDATE pending_actions SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'
      `).run(decision === "approve" ? "approved" : "rejected", timestamp, id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return {
      id,
      status: decision === "approve" ? "approved" : "rejected",
      actionType: action.action_type,
      payload,
      customerPhone: action.customer_phone,
    };
  }

  #applyAction(actionType, payload, business) {
    const timestamp = now();
    if (actionType === "booking") {
      this.db.prepare(`
        INSERT INTO bookings
          (id, business_id, customer_phone, customer_name, service_id, service_name, starts_at, notes, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
      `).run(
        randomUUID(),
        business.id,
        payload.customerPhone || "",
        payload.customerName || "",
        payload.serviceId || null,
        payload.serviceName,
        payload.startsAt,
        payload.notes || "",
        timestamp,      );
      return;
    }

    if (actionType === "inventory") {
      this.db.prepare(`
        INSERT INTO inventory_items (id, business_id, name, quantity, unit, reorder_level, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(business_id, name) DO UPDATE SET
          quantity = excluded.quantity,
          unit = excluded.unit,
          updated_at = excluded.updated_at
      `).run(randomUUID(), business.id, payload.name, payload.quantity, payload.unit || "units", timestamp);
      return;
    }

    if (actionType === "operation_task") {
      this.db.prepare(`
        INSERT INTO operations_tasks (id, business_id, title, description, due_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'open', ?)
      `).run(
        randomUUID(),
        business.id,
        payload.title,
        payload.description || "",
        payload.dueAt || "",
        timestamp,
      );
      return;
    }

    if (actionType === "marketing") {
      this.db.prepare(`
        INSERT INTO marketing_campaigns
          (id, business_id, objective, audience, message, status, created_at, approved_at)
        VALUES (?, ?, ?, ?, ?, 'approved_draft', ?, ?)
      `).run(
        randomUUID(),
        business.id,
        payload.objective,
        payload.audience,
        payload.message,
        timestamp,
        timestamp,
      );
      return;
    }

    const kind = actionType === "expense" ? "expense"
      : actionType === "income" ? "income"
        : actionType;
    const status = kind === "invoice" ? "unpaid" : "approved";
    this.db.prepare(`
      INSERT INTO transactions
        (id, business_id, kind, description, amount_minor, currency, counterparty, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      business.id,
      kind,
      payload.description,
      payload.amountMinor,
      business.currency,
      payload.counterparty || "",
      status,
      timestamp,
    );
  }

  listBookings() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, customer_phone AS customerPhone, customer_name AS customerName,
        service_name AS serviceName, starts_at AS startsAt, notes, status, created_at AS createdAt
      FROM bookings WHERE business_id = ? ORDER BY starts_at DESC LIMIT 50
    `).all(business.id);
  }

  listTransactions() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, kind, description, amount_minor AS amountMinor, currency, counterparty, status, created_at AS createdAt
      FROM transactions WHERE business_id = ? ORDER BY created_at DESC LIMIT 50
    `).all(business.id);
  }

  listMessages() {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, from_phone AS fromPhone, actor_type AS actorType, body, status, error, created_at AS createdAt
      FROM messages WHERE business_id = ? ORDER BY created_at DESC LIMIT 100
    `).all(business.id);
  }

  getDashboard() {
    const business = this.getBusiness();
    if (!business) {
      return {
        business: null,
        services: [],
        bookings: [],
        transactions: [],
        inventory: [],
        pendingActions: [],
        operationsTasks: [],
        marketingCampaigns: [],
        marketingConsents: [],
        messages: [],
        metrics: { pending: 0, bookings: 0, incomeMinor: 0, expensesMinor: 0, lowStock: 0, openTasks: 0, campaignDrafts: 0 },
      };
    }
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const metrics = this.db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM pending_actions WHERE business_id = ? AND status = 'pending') AS pending,
        (SELECT COUNT(*) FROM bookings WHERE business_id = ? AND status = 'confirmed') AS bookings,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM transactions
          WHERE business_id = ? AND kind = 'income' AND created_at LIKE ?) AS incomeMinor,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM transactions
          WHERE business_id = ? AND kind = 'expense' AND created_at LIKE ?) AS expensesMinor,
        (SELECT COUNT(*) FROM inventory_items WHERE business_id = ? AND quantity <= reorder_level) AS lowStock,
        (SELECT COUNT(*) FROM operations_tasks WHERE business_id = ? AND status != 'done') AS openTasks,
        (SELECT COUNT(*) FROM marketing_campaigns WHERE business_id = ? AND status = 'draft') AS campaignDrafts
    `).get(business.id, business.id, business.id, `${monthPrefix}%`, business.id, `${monthPrefix}%`, business.id, business.id, business.id);
    return {
      business,
      services: this.listServices(),
      bookings: this.listBookings(),
      transactions: this.listTransactions(),
      inventory: this.listInventory(),
      pendingActions: this.listPendingActions(),
      operationsTasks: this.listOperationsTasks(),
      marketingCampaigns: this.listMarketingCampaigns(),
      marketingConsents: this.listMarketingConsents(),
      messages: this.listMessages(),
      metrics,
    };
  }

  getBusinessReport(from, through) {
    const business = this.getBusiness();
    if (!business) throw new Error("Set up the business profile before requesting a report.");
    const endExclusive = new Date(`${through}T00:00:00.000Z`);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    const rows = this.db.prepare(`
      SELECT kind, SUM(amount_minor) AS amountMinor, COUNT(*) AS count
      FROM transactions
      WHERE business_id = ? AND created_at >= ? AND created_at < ?
      GROUP BY kind
    `).all(business.id, `${from}T00:00:00.000Z`, endExclusive.toISOString());
    return {
      currency: business.currency,
      from,
      through,
      transactions: rows,
      bookings: this.db.prepare(`
        SELECT COUNT(*) AS count FROM bookings
        WHERE business_id = ? AND starts_at >= ? AND starts_at < ? AND status = 'confirmed'
      `).get(business.id, `${from}T00:00:00.000Z`, endExclusive.toISOString()).count,
      lowStockItems: this.listInventory().filter((item) => item.quantity <= item.reorderLevel),
      openOperationsTasks: this.listOperationsTasks().filter((task) => task.status !== "done"),
    };
  }

  insertMessage(input) {
    const business = this.getBusiness();
    if (!business) return false;
    const result = this.db.prepare(`
      INSERT OR IGNORE INTO messages (id, business_id, from_phone, actor_type, body, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'queued', ?)
    `).run(input.id, business.id, input.fromPhone, input.actorType, input.body, now());
    return Number(result.changes) === 1;
  }

  getQueuedMessages(limit = 10) {
    const business = this.getBusiness();
    if (!business) return [];
    return this.db.prepare(`
      SELECT id, business_id AS businessId, from_phone AS fromPhone, actor_type AS actorType, body
      FROM messages WHERE business_id = ? AND status = 'queued' ORDER BY created_at ASC LIMIT ?
    `).all(business.id, limit);
  }

  updateMessageStatus(id, status, error = "") {
    this.db.prepare("UPDATE messages SET status = ?, error = ? WHERE id = ?").run(status, error, id);
  }

  close() {
    this.db.close();
  }
}

module.exports = { Store };
