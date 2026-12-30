# WhatsApp Business Agent

A local-first MVP for a service-business copilot across customer service, finance, inventory, marketing, business analysis, and operations. Owners can maintain services and stock, review booking and financial requests, manage tasks, record marketing consent, and test the OpenAI assistant from the dashboard. The official WhatsApp Cloud API webhook accepts inbound text messages.

## Run locally

Requires Node.js 22 or newer. No npm packages are needed.

```sh
cp .env.example .env.local
# Set OPENAI_API_KEY in .env.local to enable the assistant.
npm start
```

Open `http://127.0.0.1:4180`. The dashboard can be used locally without Meta credentials; use its message simulator to test once an OpenAI key is configured. Set up a business profile, then add services and inventory. Prices and finance amounts are stored as integer minor currency units (for example, kobo for NGN).

## WhatsApp Cloud API

1. Create and configure a WhatsApp Business Cloud API app in Meta.
2. Put `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, and `WHATSAPP_GRAPH_VERSION` in `.env.local`.
3. Save the Cloud API `phone_number_id` and the owner's WhatsApp number in the dashboard.
4. Expose the `/webhook` endpoint over HTTPS and configure Meta's webhook verification token and app secret.
5. Subscribe the app to the `messages` webhook field.

Only inbound text messages are handled in this MVP. Webhook signatures are verified, duplicate message IDs are ignored, and sender identity is matched against the configured owner number. Outbound replies are sent through the official Cloud API. WhatsApp's customer-service window and template rules still apply; a post-approval customer notification can fail if the window has closed, and that failure is shown to the owner.

## Capabilities and safeguards

- **Customer service:** answer using the published service list; booking and quote requests wait for owner approval.
- **Finance:** request income, expense, quote, and invoice records; the owner approves each before it reaches the ledger.
- **Inventory:** ask for stock levels and request owner-approved updates.
- **Marketing:** draft campaigns for owner approval and record customer opt-in/opt-out. Campaigns are never sent by this MVP. Any future send must use recorded opt-in and comply with WhatsApp's approved-template and messaging-window rules.
- **Business analysis:** summarize approved records, bookings, low stock, and open tasks over a date range of up to 90 days.
- **Operations:** create owner-approved tasks and update task status from the dashboard.

Model tool permissions are enforced in application code, not just in the prompt. Customer messages cannot access owner-only finance, inventory, marketing-consent, or operations data. Writes from the assistant remain pending until an owner approves or rejects them.

## Configuration and data

Copy `.env.example` to `.env.local`; do not commit tokens or API keys. The app stores its SQLite database under `data/`, which is git-ignored. OpenAI requests use `store: false`; message content is still sent to OpenAI for processing when the assistant is enabled. Tell customers about this processing and review applicable privacy requirements before using real customer data.

The server binds to `127.0.0.1` by default. Binding to a non-local host requires `DASHBOARD_TOKEN`; the dashboard sends it as a bearer token and keeps it only in the current browser tab. This is a single-business local MVP, not a production multi-tenant SaaS. Before public launch, add owner accounts and roles, encrypted secret storage, retention controls, monitoring, and a reviewed production hosting setup.

Bookings, quotes, invoices, and ledger entries are basic records, not calendar availability checks, tax advice, payment processing, or generated accounting documents.

## Tests

```sh
npm test
```
