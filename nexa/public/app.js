"use strict";

const byId = (id) => document.getElementById(id);
const tokenKey = "business-agent-dashboard-token";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function token() {
  try {
    return sessionStorage.getItem(tokenKey) || "";
  } catch (error) {
    console.error("Could not read dashboard access token.", error);
    return "";
  }
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  const accessToken = token();
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed with HTTP ${response.status}.`);
  return result;
}

function notify(message, isError = false) {
  const element = byId("app-message");
  element.textContent = message;
  element.className = `notice${isError ? " error" : ""}`;
  element.hidden = false;
}

function formatMoney(amountMinor, currency) {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amountMinor / (10 ** digits));
}

function emptyList(message) {
  return `<p class="list-empty">${escapeHtml(message)}</p>`;
}

function renderServices(services, currency) {
  byId("services-list").innerHTML = services.length
    ? services.map((service) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(service.name)}</strong><p>${escapeHtml(service.description || `${service.durationMinutes} minutes`)}</p></div><span class="row-meta">${formatMoney(service.priceMinor, currency)}</span></div>`).join("")
    : emptyList("Add your first service and published price.");
}

function renderInventory(items) {
  byId("inventory-list").innerHTML = items.length
    ? items.map((item) => {
      const low = item.quantity <= item.reorderLevel;
      return `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(item.name)}</strong><p>${low ? "Low stock · " : ""}Reorder at ${escapeHtml(item.reorderLevel)} ${escapeHtml(item.unit)}</p></div><span class="row-meta">${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}</span></div>`;
    }).join("")
    : emptyList("No inventory items yet.");
}

function actionSummary(action, currency) {
  const payload = action.payload;
  if (action.actionType === "booking") {
    return {
      title: `Booking · ${payload.serviceName}`,
      details: `${payload.customerName || payload.customerPhone || "Customer"} · ${new Date(payload.startsAt).toLocaleString()}`,
    };
  }
  if (["quote", "invoice", "expense", "income"].includes(action.actionType)) {
    const amount = Number.isSafeInteger(payload.amountMinor) ? formatMoney(payload.amountMinor, currency) : "Amount not set";
    return { title: `${action.actionType} · ${payload.description}`, details: [amount, payload.counterparty].filter(Boolean).join(" · ") };
  }
  if (action.actionType === "inventory") {
    return { title: `Stock update · ${payload.name}`, details: `${payload.quantity} ${payload.unit || "units"}` };
  }
  if (action.actionType === "operation_task") {
    return { title: `Operations task · ${payload.title}`, details: [payload.description, payload.dueAt].filter(Boolean).join(" · ") };
  }
  if (action.actionType === "marketing") {
    return { title: `Marketing draft · ${payload.objective}`, details: `${payload.audience} · ${payload.message}` };
  }
  return { title: "Business action", details: "" };
}

function renderApprovals(actions, currency) {
  byId("approval-count").textContent = String(actions.length);
  byId("approvals-list").innerHTML = actions.length
    ? actions.map((action) => {
      const summary = actionSummary(action, currency);
      return `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(summary.title)}</strong><p>${escapeHtml(summary.details)}</p><p>Requested ${new Date(action.createdAt).toLocaleString()}</p></div><div class="row-actions"><button type="button" data-approval-id="${escapeHtml(action.id)}" data-decision="approve">Approve</button><button type="button" data-approval-id="${escapeHtml(action.id)}" data-decision="reject">Reject</button></div></div>`;
    }).join("")
    : emptyList("Nothing needs your approval right now.");
}

function renderTasks(tasks) {
  byId("operations-list").innerHTML = tasks.length
    ? tasks.map((task) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(task.title)}</strong><p>${escapeHtml(task.description || task.dueAt || "No notes")}</p></div><div class="row-actions"><select aria-label="Status for ${escapeHtml(task.title)}" data-task-id="${escapeHtml(task.id)}"><option value="open" ${task.status === "open" ? "selected" : ""}>Open</option><option value="in_progress" ${task.status === "in_progress" ? "selected" : ""}>In progress</option><option value="done" ${task.status === "done" ? "selected" : ""}>Done</option></select></div></div>`).join("")
    : emptyList("No approved operations tasks.");
}

function renderCampaigns(campaigns) {
  byId("campaigns-list").innerHTML = campaigns.length
    ? campaigns.map((campaign) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(campaign.objective)}</strong><p>Audience: ${escapeHtml(campaign.audience)} · Approved draft — not sent</p><p>${escapeHtml(campaign.message)}</p></div></div>`).join("")
    : emptyList("Ask the owner assistant to draft a campaign. It will never send it automatically.");
}

function renderConsents(consents) {
  byId("consents-list").innerHTML = consents.length
    ? consents.map((consent) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(consent.customerPhone)}</strong><p>${consent.status === "opted_in" ? "Opted in" : "Opted out"} · ${escapeHtml(consent.source)}</p></div><span class="row-meta">${new Date(consent.recordedAt).toLocaleDateString()}</span></div>`).join("")
    : emptyList("No marketing consent records. The assistant does not send campaigns.");
}

function renderBookings(bookings) {
  byId("bookings-list").innerHTML = bookings.length
    ? bookings.map((booking) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(booking.serviceName)}</strong><p>${escapeHtml(booking.customerName || booking.customerPhone || "Customer")} · ${escapeHtml(new Date(booking.startsAt).toLocaleString())}</p></div><span class="row-meta">${escapeHtml(booking.status)}</span></div>`).join("")
    : emptyList("Approved booking requests will show here.");
}

function renderTransactions(transactions) {
  byId("transactions-list").innerHTML = transactions.length
    ? transactions.map((entry) => `<div class="list-row"><div class="row-copy"><strong>${escapeHtml(entry.kind)} · ${escapeHtml(entry.description)}</strong><p>${escapeHtml(entry.counterparty || entry.status)}</p></div><span class="row-meta">${formatMoney(entry.amountMinor, entry.currency)}</span></div>`).join("")
    : emptyList("Approved finance entries and invoices will show here.");
}

function renderMessages(messages) {
  byId("messages-list").innerHTML = messages.length
    ? messages.slice(0, 20).map((message) => `<div class="list-row"><div class="row-copy"><strong>${message.actorType === "owner" ? "Owner" : "Customer"} · ${escapeHtml(message.fromPhone)}</strong><p>${escapeHtml(message.body)}</p></div><span class="row-meta">${escapeHtml(message.status)}<br />${new Date(message.createdAt).toLocaleString()}</span></div>`).join("")
    : emptyList("Inbound WhatsApp messages will appear here.");
}

function renderIntegrations(health, dashboard) {
  const items = [
    ["Business profile", Boolean(dashboard.business)],
    ["OpenAI API key", health.aiConfigured],
    ["WhatsApp access token", health.whatsappConfigured],
    ["WhatsApp webhook secret", health.webhookConfigured],
  ];
  byId("integration-checklist").innerHTML = items
    .map(([label, ready]) => `<li>${escapeHtml(label)}<span class="check-status">${ready ? "READY" : "NEEDS SETUP"}</span></li>`)
    .join("");
  byId("connection-state").textContent = health.aiConfigured
    ? "AI connected"
    : "AI setup needed";
  byId("business-state").textContent = dashboard.business ? "Profile saved" : "Not configured";
}

function renderDashboard(dashboard, health) {
  const currency = dashboard.business?.currency || "NGN";
  byId("metric-pending").textContent = String(dashboard.metrics.pending);
  byId("metric-bookings").textContent = String(dashboard.metrics.bookings);
  byId("metric-income").textContent = formatMoney(dashboard.metrics.incomeMinor, currency);
  byId("metric-expenses").textContent = formatMoney(dashboard.metrics.expensesMinor, currency);
  byId("metric-stock").textContent = String(dashboard.metrics.lowStock);
  byId("metric-tasks").textContent = String(dashboard.metrics.openTasks || 0);
  byId("metric-currency").textContent = `${currency} · current month`;
  if (dashboard.business) {
    const form = byId("business-form");
    for (const [name, value] of Object.entries({
      name: dashboard.business.name,
      ownerPhone: dashboard.business.owner_phone,
      whatsappPhoneNumberId: dashboard.business.whatsapp_phone_number_id,
      currency,
      timezone: dashboard.business.timezone,
    })) {
      if (document.activeElement !== form.elements[name]) form.elements[name].value = value;
    }
  }
  renderServices(dashboard.services, currency);
  renderInventory(dashboard.inventory);
  renderApprovals(dashboard.pendingActions, currency);
  renderTasks(dashboard.operationsTasks);
  renderCampaigns(dashboard.marketingCampaigns);
  renderConsents(dashboard.marketingConsents);
  renderBookings(dashboard.bookings);
  renderTransactions(dashboard.transactions);
  renderMessages(dashboard.messages);
  renderIntegrations(health, dashboard);
}

async function refreshDashboard() {
  try {
    const [dashboard, health] = await Promise.all([
      api("/api/dashboard"),
      api("/api/health"),
    ]);
    renderDashboard(dashboard, health);
  } catch (error) {
    notify(error.message, true);
    if (error.message.includes("Dashboard access token")) byId("dashboard-token").focus();
  }
}

function formObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function numericFields(input, fields) {
  for (const field of fields) input[field] = Number(input[field]);
  return input;
}

async function submitJsonForm(form, path, transform = (value) => value, successMessage = "Saved.") {
  const submitButton = form.querySelector("button[type=submit]");
  submitButton.disabled = true;
  try {
    await api(path, { method: "POST", body: JSON.stringify(transform(formObject(form))) });
    form.reset();
    notify(successMessage);
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
}

byId("token-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    sessionStorage.setItem(tokenKey, byId("dashboard-token").value.trim());
  } catch (error) {
    notify(`Could not save the dashboard token: ${error.message}`, true);
    return;
  }
  byId("dashboard-token").value = "";
  await refreshDashboard();
});

byId("business-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitJsonForm(event.currentTarget, "/api/business", (input) => ({
    ...input,
    currency: input.currency.toUpperCase(),
  }), "Business profile saved.");
});

byId("service-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitJsonForm(event.currentTarget, "/api/services", (input) => numericFields(input, ["priceMinor", "durationMinutes"]), "Service added.");
});

byId("inventory-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitJsonForm(event.currentTarget, "/api/inventory", (input) => numericFields(input, ["quantity", "reorderLevel"]), "Inventory saved.");
});

byId("consent-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitJsonForm(event.currentTarget, "/api/marketing/consents", (input) => ({
    ...input,
    phone: input.phone.trim(),
    source: input.source.trim(),
  }), "Marketing consent record saved.");
});

byId("message-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const reply = byId("assistant-reply");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  reply.hidden = false;
  reply.textContent = "Thinking…";
  try {
    const response = await api("/api/test-message", {
      method: "POST",
      body: JSON.stringify(formObject(form)),
    });
    reply.textContent = `${response.actorType === "owner" ? "Owner assistant" : "Customer reply"}:\n${response.reply}`;
    await refreshDashboard();
  } catch (error) {
    reply.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-approval-id]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await api(`/api/approvals/${encodeURIComponent(button.dataset.approvalId)}`, {
      method: "POST",
      body: JSON.stringify({ decision: button.dataset.decision }),
    });
    const notification = result.notification;
    notify(notification?.reason && !notification.sent
      ? `Approval ${result.action.status}; customer notification was not sent: ${notification.reason}`
      : result.action.actionType === "marketing"
        ? "Campaign draft approved. It has not been sent."
        : `Action ${result.action.status}.`);
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
    button.disabled = false;
  }
});

document.addEventListener("change", async (event) => {
  const select = event.target.closest("[data-task-id]");
  if (!select) return;
  select.disabled = true;
  try {
    await api(`/api/operations/tasks/${encodeURIComponent(select.dataset.taskId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: select.value }),
    });
    notify("Operations task updated.");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
    select.disabled = false;
  }
});

byId("refresh-button").addEventListener("click", refreshDashboard);
if (token()) byId("token-form").querySelector("button").textContent = "Update";
refreshDashboard();
