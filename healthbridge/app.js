"use strict";

const STORAGE_KEY = "healthbridge-demo-v1";
const sampleRecords = [
  { id: "rec-1", title: "Visit summary", category: "Care notes", provider: "Harmony Family Clinic", date: "2026-03-12", icon: "note" },
  { id: "rec-2", title: "Routine wellness check", category: "Encounter", provider: "Harmony Family Clinic", date: "2026-02-26", icon: "heart" },
  { id: "rec-3", title: "Sample blood panel", category: "Lab report", provider: "Meridian Diagnostics", date: "2026-02-20", icon: "flask" },
];
const sampleResults = [
  { id: "res-1", test: "Sample blood panel", lab: "Meridian Diagnostics", hospital: "Harmony Family Clinic", date: "2026-02-20", status: "Ready", summary: "Fictional report linked to a sample encounter. Not for care decisions." },
  { id: "res-2", test: "Sample wellness screen", lab: "Meridian Diagnostics", hospital: "Harmony Family Clinic", date: "2026-01-18", status: "Reviewed", summary: "Fictional report linked to a sample encounter. Not for care decisions." },
];
const sampleAccess = [
  { id: "grant-harmony", name: "Harmony Family Clinic", kind: "Hospital", initials: "HF", detail: "Primary care · Ikeja, Lagos", status: "active", date: "Shared on 12 Mar 2026" },
];
const views = {
  overview: "Overview",
  records: "My records",
  results: "Lab results",
  access: "Access & consent",
};

let state = loadState();
let activeView = "overview";
let activeRole = "patient";
let resultFilter = "";

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || saved.version !== 1) return freshState();
    return {
      version: 1,
      records: Array.isArray(saved.records) ? saved.records : sampleRecords,
      results: Array.isArray(saved.results) ? saved.results : sampleResults,
      access: Array.isArray(saved.access) ? saved.access : sampleAccess,
      activity: Array.isArray(saved.activity) ? saved.activity : [],
    };
  } catch (error) {
    console.warn("Could not load the demo workspace; starting with sample data.", error);
    return freshState();
  }
}

function freshState() {
  return {
    version: 1,
    records: sampleRecords.map((record) => ({ ...record })),
    results: sampleResults.map((result) => ({ ...result })),
    access: sampleAccess.map((grant) => ({ ...grant })),
    activity: [],
  };
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.error("Could not save this demo action in browser storage.", error);
    toast("This change could not be saved in this browser.");
  }
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatDate(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function todayLabel() {
  return new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
}

function icon(name) {
  const icons = {
    note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.8h7l4 4V20a1.2 1.2 0 0 1-1.2 1.2H7A1.2 1.2 0 0 1 5.8 20V5A1.2 1.2 0 0 1 7 3.8Z"/><path d="M14 4v4h4M9 13h6M9 16h6"/></svg>',
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 8.8c0 4.6-8 9.4-8 9.4S4 13.4 4 8.8A4.3 4.3 0 0 1 12 6.6a4.3 4.3 0 0 1 8 2.2Z"/><path d="M6.5 11h3l1.5-3 2 6 1.5-3h3"/></svg>',
    flask: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.8h6M10 3.8v6.1l-5.3 8.7A1.7 1.7 0 0 0 6.1 21h11.8a1.7 1.7 0 0 0 1.4-2.4L14 9.9V3.8"/><path d="M8.3 15h7.4"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    building: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V7l8-4 8 4v13M2.5 20h19M9 20v-4h6v4M9 9h.01M15 9h.01M9 12h.01M15 12h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  };
  return icons[name] || icons.note;
}

function badge(status) {
  const type = status === "active" || status === "Ready" || status === "Reviewed" ? "" : status === "pending" ? "pending" : "neutral";
  const label = status === "active" ? "Active access" : status === "pending" ? "Awaiting consent" : status;
  return `<span class="badge ${type}">${escapeHTML(label)}</span>`;
}

function pageHeading(title, description, action = "") {
  return `<div class="page-heading"><div><span class="greeting-label">${activeRole === "patient" ? "Good to see you" : activeRole === "hospital" ? "Care team workspace" : "Partner laboratory"}</span><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}

function cardHeader(title, description = "", action = "") {
  return `<div class="card-header"><div><h2 class="card-title">${title}</h2>${description ? `<p class="card-description">${description}</p>` : ""}</div>${action}</div>`;
}

function recordRow(record) {
  return `<div class="list-row"><span class="item-icon">${icon(record.icon)}</span><div class="list-main"><div class="list-title">${escapeHTML(record.title)}</div><div class="list-subtitle">${escapeHTML(record.category)} · ${escapeHTML(record.provider)}</div></div><div class="list-meta">${formatDate(record.date)}</div></div>`;
}

function resultRow(result) {
  return `<div class="list-row"><span class="item-icon blue">${icon("flask")}</span><div class="list-main"><div class="list-title">${escapeHTML(result.test)}</div><div class="list-subtitle">${escapeHTML(result.lab)} · ${formatDate(result.date)}</div></div>${badge(result.status)}</div>`;
}

function accessSummary(grant) {
  const avatarClass = grant.kind === "Laboratory" ? "org-avatar lab" : "org-avatar";
  return `<div class="access-summary"><div class="access-org"><span class="${avatarClass}">${escapeHTML(grant.initials)}</span><div><strong>${escapeHTML(grant.name)}</strong><span>${escapeHTML(grant.kind)} · ${escapeHTML(grant.detail)}</span></div></div>${badge(grant.status)}</div>`;
}

function statsMarkup(stats) {
  const definitions = [
    { title: "Health records", value: stats.records, caption: "Across your care journey", icon: "note" },
    { title: "Lab results", value: stats.results, caption: "Shared to this record", icon: "flask", color: "blue" },
    { title: "Care connections", value: stats.connections, caption: "Currently shared with", icon: "building", color: "amber" },
    { title: "Your control", value: "You", caption: "Decide who can see records", icon: "lock", color: "gray" },
  ];
  return `<div class="stat-grid">${definitions.map((stat) => `<article class="card stat-card"><div class="stat-top"><span>${stat.title}</span><span class="stat-icon ${stat.color || ""}">${icon(stat.icon)}</span></div><strong class="stat-value">${stat.value}</strong><div class="stat-caption">${stat.caption}</div></article>`).join("")}</div>`;
}

function patientOverview() {
  const activeAccess = state.access.filter((grant) => grant.status === "active");
  return `
    ${pageHeading("Your health, connected.", "A clear view of your records and test results. You decide which care teams can access your information.", `<span class="today-label">${todayLabel()}</span>`)}
    ${statsMarkup({ records: state.records.length.toString().padStart(2, "0"), results: state.results.length.toString().padStart(2, "0"), connections: activeAccess.length.toString().padStart(2, "0") })}
    <div class="dashboard-grid">
      <div class="stack">
        <section class="card">${cardHeader("Recent records", "Your care history in one place.", '<button class="card-link" data-navigate="records" type="button">View all records →</button>')}<div class="record-list">${state.records.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map(recordRow).join("")}</div></section>
        <section class="card">${cardHeader("Latest lab results", "Results shared to your record.", '<button class="card-link" data-navigate="results" type="button">All results →</button>')}${state.results.length ? `<div class="result-list">${state.results.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map(resultRow).join("")}</div>` : emptyState("No lab results yet", "Results sent by connected laboratories will appear here.")}</section>
      </div>
      <div class="stack">
        <section class="card notice-card"><div class="notice-heading">${icon("lock")} Your records, your choice</div><p>Care providers only see your records after you approve a request. You can review or revoke access at any time.</p><button class="quiet-button" data-navigate="access" type="button">Manage sharing ${icon("arrow")}</button></section>
        <section class="card consent-card">${cardHeader("Care connections", "Providers you have chosen to share with.", '<button class="card-link" data-navigate="access" type="button">Manage</button>')}${activeAccess.length ? activeAccess.slice(0, 3).map(accessSummary).join("") : emptyState("No active connections", "Review provider requests in Access & consent.")}</section>
      </div>
    </div>`;
}

function providerOverview() {
  const activeGrants = state.access.filter((grant) => grant.status === "active");
  const requests = state.access.filter((grant) => grant.status === "pending");
  const isHospital = activeRole === "hospital";
  const org = isHospital ? "Harmony Family Clinic" : "Meridian Diagnostics";
  const orgAccess = activeGrants.some((grant) => grant.name === org);
  return `
    ${pageHeading(isHospital ? "Care, connected." : "Results, connected.", isHospital ? "Review the sample patient record and request access with the patient's permission." : "Share a test result to a linked encounter and keep the care team in the loop.", `<span class="today-label">${todayLabel()}</span>`)}
    ${statsMarkup({ records: state.records.length.toString().padStart(2, "0"), results: state.results.length.toString().padStart(2, "0"), connections: activeGrants.length.toString().padStart(2, "0") })}
    <div class="dashboard-grid">
      <div class="stack">
        <section class="card">${cardHeader(isHospital ? "Patient record overview" : "Recent sample results", isHospital ? "Patient details are limited until consent is granted." : "Reports sent through the demo workflow.")}${isHospital && !orgAccess ? `<div class="info-strip">${icon("lock")} Patient-identifying details and record contents remain hidden until the patient approves access.</div>` : ""}
          ${isHospital && orgAccess ? `<div class="record-list">${state.records.map(recordRow).join("")}</div>` : !isHospital ? `<div class="result-list">${state.results.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4).map(resultRow).join("")}</div>` : emptyState("Waiting for patient consent", "Send an access request so the patient can review what your team needs.")}</section>
        <section class="card">${cardHeader("Recent activity", "A demo-only log of record sharing and result delivery.")}<div class="record-list">${activityMarkup()}</div></section>
      </div>
      <div class="stack">
        <section class="card">${cardHeader(isHospital ? "Request access" : "Send a test result", isHospital ? "The patient stays in control." : "Deliver a result to the patient and ordering provider.")}<div class="steps-card"><div class="step"><span class="step-number">1</span><div><strong>${isHospital ? "Request only what you need" : "Select the linked care team"}</strong><span>${isHospital ? "Choose a clear purpose and request time-limited access." : "Match a fictional report to a sample encounter."}</span></div></div><div class="step"><span class="step-number">2</span><div><strong>${isHospital ? "Patient reviews the request" : "Patient gets a copy"}</strong><span>${isHospital ? "Nothing is shared until the patient approves." : "The report is saved to their Healthbridge record."}</span></div></div><div class="step"><span class="step-number">3</span><div><strong>${isHospital ? "Access can be revoked" : "Ordering provider is notified"}</strong><span>${isHospital ? "The patient can withdraw access at any time." : "Delivery status appears in the shared activity log."}</span></div></div><button class="primary-button" data-action="${isHospital ? "request-access" : "add-result"}" type="button">${isHospital ? "Request patient consent" : "Create sample result"} ${icon("arrow")}</button></div></section>
        ${requests.length ? `<section class="card">${cardHeader("Pending requests", "Awaiting the patient's decision.")}${requests.map(accessSummary).join("")}</section>` : ""}
      </div>
    </div>`;
}

function emptyState(title, message) {
  return `<div class="empty-state"><span class="empty-icon">${icon("note")}</span><strong>${title}</strong><p>${message}</p></div>`;
}

function activityMarkup() {
  const entries = state.activity.slice(0, 5);
  if (!entries.length) return emptyState("No new activity", "Actions taken in this demo will be shown here.");
  return entries.map((entry) => `<div class="list-row"><span class="item-icon ${entry.kind === "result" ? "blue" : ""}">${icon(entry.kind === "result" ? "flask" : "lock")}</span><div class="list-main"><div class="list-title">${escapeHTML(entry.text)}</div><div class="list-subtitle">${escapeHTML(entry.actor)}</div></div><div class="list-meta">${formatDate(entry.date)}</div></div>`).join("");
}

function recordsView() {
  const rows = state.records.slice().sort((a, b) => b.date.localeCompare(a.date));
  return `${pageHeading("My health records", "A secure, organized timeline of your care. In this prototype, every record is fictional.", activeRole === "patient" ? '<button class="secondary-button" data-action="about-data" type="button">How data works</button>' : "")}
    <section class="card">${cardHeader("All records", `${rows.length} records · Stored in this browser for this demo only.`, '<div class="filter-row"><input class="search-input" type="search" id="record-search" placeholder="Search records" aria-label="Search records"></div>')}
      ${rows.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Record</th><th>Category</th><th>Provider</th><th>Date</th><th>Status</th></tr></thead><tbody id="record-table-body">${rows.map((record) => `<tr data-searchable="${escapeHTML(`${record.title} ${record.category} ${record.provider}`.toLowerCase())}"><td><span class="table-title"><span class="item-icon">${icon(record.icon)}</span>${escapeHTML(record.title)}</span></td><td>${escapeHTML(record.category)}</td><td>${escapeHTML(record.provider)}</td><td>${formatDate(record.date)}</td><td>${badge("Ready")}</td></tr>`).join("")}</tbody></table></div>` : emptyState("No records yet", "Reports shared by a connected hospital will appear here.")}</section>
    <div class="info-strip" style="margin:12px 0 0">${icon("info")} Sample entries illustrate a record timeline only. They are not authentic medical records and must not be used to guide care.</div>`;
}

function resultsView() {
  const results = state.results.slice().sort((a, b) => b.date.localeCompare(a.date));
  const addAction = activeRole === "lab" ? '<button class="primary-button" data-action="add-result" type="button">' + icon("plus") + " Send sample result</button>" : "";
  const filtered = resultFilter.trim().toLowerCase();
  const visible = results.filter((result) => `${result.test} ${result.lab} ${result.hospital} ${result.status}`.toLowerCase().includes(filtered));
  return `${pageHeading("Lab results", activeRole === "lab" ? "Send a fictional result into a linked hospital encounter. Patient and provider views update together." : "Reports from connected laboratories are delivered to your record and the ordering hospital.", addAction)}
    <div class="workflow-grid">
      <section class="card">${cardHeader("Result inbox", `${results.length} sample results in this browser.`, '<div class="filter-row"><input class="search-input" type="search" id="result-search" placeholder="Search results" aria-label="Search lab results" value="' + escapeHTML(resultFilter) + '"></div>')}
        ${visible.length ? `<div class="result-list">${visible.map((result) => `<div class="list-row"><span class="item-icon blue">${icon("flask")}</span><div class="list-main"><div class="list-title">${escapeHTML(result.test)}</div><div class="list-subtitle">From ${escapeHTML(result.lab)} · For ${escapeHTML(result.hospital)}</div><div class="list-subtitle">${escapeHTML(result.summary)}</div></div><div class="list-meta">${formatDate(result.date)}<br>${badge(result.status)}</div></div>`).join("")}</div>` : emptyState(filtered ? "No matching results" : "No results yet", filtered ? "Try another search." : "Connected labs can share reports to this record.")}
      </section>
      <aside class="stack">
        <section class="card notice-card"><div class="notice-heading">${icon("lock")} Consent follows the record</div><p>Hospitals can view linked results only when the patient has granted access. Lab-to-hospital delivery is simulated in this demo.</p></section>
        <section class="card steps-card"><h2>How delivery works</h2><p>A simple, consent-aware handoff for a connected care network.</p><div class="step"><span class="step-number">1</span><div><strong>Hospital requests an investigation</strong><span>A lab order is linked to a patient and care encounter.</span></div></div><div class="step"><span class="step-number">2</span><div><strong>Lab verifies the order</strong><span>The lab enters the result in its workspace.</span></div></div><div class="step"><span class="step-number">3</span><div><strong>Both parties receive the result</strong><span>Patient and authorized ordering provider see the update.</span></div></div></section>
      </aside>
    </div>`;
}

function accessView() {
  const requestAction = activeRole === "hospital" ? `<button class="primary-button" data-action="request-access" type="button">${icon("plus")} Request access</button>` : "";
  return `${pageHeading(activeRole === "patient" ? "Access & consent" : "Patient consent", activeRole === "patient" ? "You choose who can see your information. Review every connection and withdraw access whenever you want." : "Request only the minimum access you need. Patient permission is required before records are shared.", requestAction)}
    <div class="workflow-grid">
      <section class="card">${cardHeader("Care team access", `${state.access.length} connections or requests on this demo profile.`)}
        ${state.access.length ? `<div class="access-list">${state.access.map((grant) => {
    const actions = activeRole === "patient" && grant.status === "pending"
      ? `<button class="primary-button" data-action="approve" data-id="${escapeHTML(grant.id)}" type="button">Approve</button><button class="danger-button" data-action="decline" data-id="${escapeHTML(grant.id)}" type="button">Decline</button>`
      : activeRole === "patient" && grant.status === "active"
        ? `<button class="danger-button" data-action="revoke" data-id="${escapeHTML(grant.id)}" type="button">Revoke access</button>`
        : grant.status === "active" ? '<span class="badge">Access approved</span>' : '<span class="badge pending">Awaiting patient</span>';
    return `<div class="access-detail"><span class="item-icon ${grant.kind === "Laboratory" ? "blue" : ""}">${icon(grant.kind === "Laboratory" ? "flask" : "building")}</span><div class="list-main"><div class="list-title">${escapeHTML(grant.name)} ${badge(grant.status)}</div><div class="list-subtitle">${escapeHTML(grant.kind)} · ${escapeHTML(grant.detail)}<br>${escapeHTML(grant.date)}</div></div><div class="access-detail-actions">${actions}</div></div>`;
  }).join("")}</div>` : emptyState("No care team requests", "A hospital can request access to a sample patient record.") }
        <div class="info-strip">${icon("info")} In this prototype, access requests and approvals only change fictional data in this browser. No real provider is connected.</div>
      </section>
      <aside class="stack">
        <section class="card notice-card"><div class="notice-heading">${icon("lock")} Permission stays with you</div><p>In a real service, permissions would need clear purposes, limited access periods, identity checks and a revocation process.</p></section>
        <section class="card steps-card"><h2>What a request should show</h2><p>Patients should understand a request before making a decision.</p><div class="step"><span class="step-number">${icon("info")}</span><div><strong>Who is asking?</strong><span>Verified facility, responsible staff and care relationship.</span></div></div><div class="step"><span class="step-number">${icon("note")}</span><div><strong>What do they need?</strong><span>Specific record categories and a clear reason.</span></div></div><div class="step"><span class="step-number">${icon("lock")}</span><div><strong>For how long?</strong><span>Time-limited access with a clear way to withdraw.</span></div></div></section>
      </aside>
    </div>`;
}

function render() {
  const container = document.getElementById("view-container");
  if (activeView === "overview") container.innerHTML = activeRole === "patient" ? patientOverview() : providerOverview();
  else if (activeView === "records") container.innerHTML = recordsView();
  else if (activeView === "results") container.innerHTML = resultsView();
  else container.innerHTML = accessView();
  document.querySelectorAll(".nav-link").forEach((button) => {
    const active = button.dataset.view === activeView;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.getElementById("records-count").textContent = String(state.records.length).padStart(2, "0");
  document.getElementById("results-count").textContent = String(state.results.length).padStart(2, "0");
  updateRoleDetails();
}

function updateRoleDetails() {
  const labels = { patient: ["Patient", "P"], hospital: ["Hospital", "H"], lab: ["Laboratory", "L"] };
  const [label, initial] = labels[activeRole];
  document.getElementById("role-title").textContent = label;
  document.getElementById("role-avatar").textContent = initial;
  document.getElementById("profile-button").setAttribute("aria-label", `Current demo profile: ${label}`);
  document.querySelector(".profile-name").textContent = activeRole === "patient" ? "Demo Patient" : activeRole === "hospital" ? "Harmony Family Clinic" : "Meridian Diagnostics";
  document.querySelector(".profile-initials").textContent = activeRole === "patient" ? "DP" : activeRole === "hospital" ? "HF" : "MD";
}

function toast(message) {
  const region = document.getElementById("toast-region");
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  region.append(item);
  window.setTimeout(() => item.remove(), 3500);
}

function addActivity(text, actor, kind = "access") {
  state.activity.unshift({ id: `act-${Date.now()}`, text, actor, kind, date: new Date().toISOString().slice(0, 10) });
  state.activity = state.activity.slice(0, 10);
}

function closeModal() {
  document.getElementById("modal-root").innerHTML = "";
}

function showModal({ title, description, fields, submitText, onSubmit }) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `<div class="modal-backdrop" data-modal-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><div><h2 id="modal-title">${title}</h2><p>${description}</p></div><button class="modal-close" type="button" aria-label="Close dialog">×</button></header><form id="modal-form"><div class="modal-body">${fields}<div id="form-error" class="form-error" role="alert"></div></div><footer class="modal-footer"><button class="secondary-button modal-cancel" type="button">Cancel</button><button class="primary-button" type="submit">${submitText}</button></footer></form></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", closeModal);
  root.querySelector(".modal-cancel").addEventListener("click", closeModal);
  root.querySelector("[data-modal-backdrop]").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  root.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const error = onSubmit(new FormData(event.currentTarget));
    if (error) {
      const errorNode = root.querySelector("#form-error");
      errorNode.textContent = error;
      errorNode.classList.add("visible");
    } else closeModal();
  });
  root.querySelector("input, select, textarea")?.focus();
}

function openRequestModal() {
  const choices = [
    ["Harmony Family Clinic", "Primary care · Ikeja, Lagos"],
    ["Unity Community Hospital", "General hospital · Surulere, Lagos"],
  ];
  showModal({
    title: "Request patient consent",
    description: "A request does not reveal the patient's record. Access starts only if they approve.",
    submitText: "Send request",
    fields: `<div class="field"><label for="request-facility">Requesting facility</label><select id="request-facility" name="facility">${choices.map(([name, detail]) => `<option value="${escapeHTML(name)}" data-detail="${escapeHTML(detail)}">${escapeHTML(name)}</option>`).join("")}</select></div><div class="field"><label for="request-reason">Purpose of access</label><select id="request-reason" name="reason" required><option value="">Choose a reason</option><option>Continuity of care</option><option>Follow-up on a referral</option><option>Review a laboratory result</option></select></div><div class="field"><label for="request-duration">Access duration</label><select id="request-duration" name="duration"><option>7 days</option><option>30 days</option><option>90 days</option></select><span class="field-hint">A real system would require verified provider identity and a more detailed, auditable consent process.</span></div>`,
    onSubmit: (formData) => {
      const facility = String(formData.get("facility") || "");
      const reason = String(formData.get("reason") || "");
      const duration = String(formData.get("duration") || "30 days");
      if (!facility || !reason) return "Choose a facility and explain why access is needed.";
      if (state.access.some((grant) => grant.name === facility && grant.status !== "declined")) return "This facility already has an active or pending request.";
      const option = document.querySelector(`#request-facility option[value="${CSS.escape(facility)}"]`);
      const detail = option?.dataset.detail || "Care provider · Nigeria";
      const initials = facility.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
      state.access.unshift({ id: `grant-${Date.now()}`, name: facility, kind: "Hospital", initials, detail, status: "pending", reason, duration, date: "Requested just now" });
      addActivity(`${facility} requested record access`, "Waiting for patient consent");
      persist();
      render();
      toast("Access request sent. The patient will review it before anything is shared.");
      return "";
    },
  });
}

function openResultModal() {
  showModal({
    title: "Send a sample result",
    description: "This creates fictional demo content and adds it to the shared patient record. Do not enter real health information.",
    submitText: "Deliver sample result",
    fields: `<div class="field"><label for="test-name">Test or report name</label><input id="test-name" name="test" type="text" maxlength="70" placeholder="e.g. Sample blood panel" required><span class="field-hint">Use only a clearly fictional label.</span></div><div class="field"><label for="hospital-name">Ordering hospital</label><select id="hospital-name" name="hospital"><option value="Harmony Family Clinic">Harmony Family Clinic · Sample encounter</option><option value="Unity Community Hospital">Unity Community Hospital · Sample encounter</option></select></div><div class="field"><label for="result-summary">Demo delivery note</label><textarea id="result-summary" name="summary" maxlength="180" placeholder="Write a non-clinical sample note" required></textarea><span class="field-hint">No diagnoses, measurements or real patient details.</span></div>`,
    onSubmit: (formData) => {
      const test = String(formData.get("test") || "").trim();
      const hospital = String(formData.get("hospital") || "");
      const summary = String(formData.get("summary") || "").trim();
      if (!test || !summary) return "Enter a sample test name and a fictional delivery note.";
      if (test.length < 4 || summary.length < 8) return "Add a little more detail so this sample report is identifiable.";
      const result = {
        id: `res-${Date.now()}`,
        test,
        lab: "Meridian Diagnostics",
        hospital,
        date: new Date().toISOString().slice(0, 10),
        status: "Ready",
        summary: `SAMPLE ONLY · ${summary}`,
      };
      state.results.unshift(result);
      state.records.unshift({ id: `rec-${Date.now()}`, title: test, category: "Lab report", provider: result.lab, date: result.date, icon: "flask" });
      addActivity(`A sample result was delivered to ${hospital}`, "Meridian Diagnostics · Demo workflow", "result");
      persist();
      render();
      toast("Sample result delivered to the patient record and ordering provider.");
      return "";
    },
  });
}

function performAction(button) {
  const action = button.dataset.action;
  const id = button.dataset.id;
  if (action === "request-access") return openRequestModal();
  if (action === "add-result") return openResultModal();
  if (action === "about-data") return showAboutDemo();
  const grant = state.access.find((entry) => entry.id === id);
  if (!grant) return;
  if (action === "approve") {
    grant.status = "active";
    grant.date = `Approved on ${new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric" }).format(new Date())}`;
    addActivity(`You approved ${grant.name}`, "Patient consent", "access");
    toast(`${grant.name} can now view this sample record. You can revoke access at any time.`);
  } else if (action === "decline") {
    grant.status = "declined";
    grant.date = "Declined by patient just now";
    addActivity(`You declined ${grant.name}'s request`, "Patient consent", "access");
    toast("Request declined. No records were shared.");
  } else if (action === "revoke") {
    grant.status = "revoked";
    grant.date = "Access revoked just now";
    addActivity(`You revoked ${grant.name}'s access`, "Patient consent", "access");
    toast("Access revoked in the demo. This action is recorded in the sample activity log.");
  }
  persist();
  render();
}

function showAboutDemo() {
  showModal({
    title: "About this prototype",
    description: "Healthbridge is an early concept for consent-aware record sharing between patients, hospitals and laboratories in Nigeria.",
    submitText: "Got it",
    fields: `<div class="notice-card"><div class="notice-heading">${icon("info")} This is not a real health service</div><p>All content is fictional and stored only in this browser. There is no sign-in, patient identity verification, clinical system connection, secure server, or real lab integration. Do not enter real patient information, and do not use sample content for care decisions.</p></div><div class="field"><span class="small-label">Before any real pilot</span><span class="field-hint">The design needs local legal and clinical review, privacy and security assessment, validated identities, access audit, reliable consent and revocation, secure infrastructure, backups, incident response, and tested integrations with participating providers.</span></div>`,
    onSubmit: () => "",
  });
}

document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => {
  activeView = button.dataset.view;
  render();
}));

document.getElementById("role-select").addEventListener("change", (event) => {
  activeRole = event.currentTarget.value;
  activeView = "overview";
  render();
});

document.getElementById("view-container").addEventListener("click", (event) => {
  const nav = event.target.closest("[data-navigate]");
  if (nav) {
    activeView = nav.dataset.navigate;
    render();
    return;
  }
  const action = event.target.closest("[data-action]");
  if (action) performAction(action);
});

document.getElementById("view-container").addEventListener("input", (event) => {
  if (event.target.id === "record-search") {
    const query = event.target.value.trim().toLowerCase();
    document.querySelectorAll("#record-table-body tr").forEach((row) => {
      row.hidden = !row.dataset.searchable.includes(query);
    });
  }
  if (event.target.id === "result-search") {
    resultFilter = event.target.value;
    const cursor = event.target.selectionStart;
    render();
    const replacement = document.getElementById("result-search");
    replacement?.focus();
    replacement?.setSelectionRange(cursor, cursor);
  }
});

document.getElementById("about-demo").addEventListener("click", showAboutDemo);
document.getElementById("profile-button").addEventListener("click", () => document.getElementById("role-select").focus());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
});

render();
