# n8n inventory alerts

The exported workflows are in `workflows/`:

- `business-insights.json` accepts an authenticated webhook with a question,
  retrieves the backend's bounded authorized business context, conditionally
  marks inventory alerts, and calls the existing assistant API for Gemini-first
  business insights. It does not duplicate AI processing.
- `inventory-alerts.json` accepts authenticated low-stock and out-of-stock
  events, validates the fields and stock thresholds, deduplicates event IDs,
  records accepted alerts in the n8n execution output, and responds to the API.
- `inventory-alert-errors.json` is an Error Trigger workflow that records
  sanitized execution-error metadata. n8n also retains failed execution
  records according to the workflow settings.

The notification is the n8n execution log. No email account or delivery is
configured by these exports.

## Import and configure

1. Import both workflow JSON files into your n8n instance.
2. Create an **HTTP Header Auth** credential. Set the header name to
   `x-inventory-webhook-token` and its value to a long, unique random secret.
3. Open **Inventory low and out-of-stock alerts**, select that credential on
   **Receive inventory alert**, save, and activate the workflow.
4. Copy its **Production URL**. It should end in `/webhook/inventory-alerts`;
   do not use the test URL.
5. Add the URL and the exact same secret to the backend's ignored `Backend/.env`:

   ```dotenv
   INVENTORY_ALERT_WEBHOOK_URL=https://your-n8n-host/webhook/inventory-alerts
   INVENTORY_ALERT_WEBHOOK_TOKEN=replace-with-a-long-random-secret
   ```

6. Restart the backend so it loads these settings.
7. Open the alert workflow's settings and set **Error workflow** to
   **Inventory alert workflow errors**. Save and activate the error workflow.
8. Keep successful and failed execution saving enabled so alert payloads and
   workflow failures are inspectable in n8n's Executions view.

Keep the n8n endpoint on HTTPS when it is reachable outside localhost. Keep
the token only in backend and n8n credential storage; never put it in frontend
configuration, source control, or a request URL. Restrict access to execution
history because it contains product and stock data.

## Business insights workflow

Import `workflows/business-insights.json` and configure:

1. On the Render backend, set `N8N_AUTOMATION_TOKEN` to a random secret with at
   least 32 bytes and `N8N_AUTOMATION_BUSINESS_ID` to the one business this
   integration may access. These are separate from the inventory-alert token.
2. In n8n, create an HTTP Header Auth credential for the webhook with header
   name `x-workflow-token` and a separate random value.
3. Configure the **Receive business question** Webhook node to use that
   credential.
4. Create an HTTP Header Auth credential with header name `Authorization` and
   value `Bearer <N8N_AUTOMATION_TOKEN>`. Select it on both backend HTTP Request
   nodes.
5. Add the non-secret n8n variable `BACKEND_API_URL` with the deployed backend
   origin, without a trailing slash. The workflow calls the existing
   `/api/automation/context` and `/api/automation/assistant` endpoints.
6. Disable saving successful, failed, and manual execution data. The context
   request contains business records, so executions must not persist input or
   node output.
7. Test with an authorized business question, then activate the workflow. The
   webhook request is authenticated independently from the backend service
   token. Do not send backend credentials in webhook payloads.

The API credential is read-only and hard-scoped to one business on the backend.
The caller cannot choose or override the authorized business. The webhook
accepts a question and optional recent conversation history only. The backend
performs the actual Gemini/Watsonx provider selection.

The workflow diagram is in `diagrams/business-insights-workflow.md`.
Importing the export does not activate or execute it. This repository does not
bundle n8n; successful import and execution must be verified in the target n8n
instance.

The primary workflow keeps a bounded set of the last 5,000 event IDs in n8n
workflow static data. It persists after successful production executions;
manual test executions do not prove production deduplication. The backend
also sends events only when a product's stock status changes into or between
alert states, so repeated movements while the same low-stock status remains
active do not generate repeated notifications. Restocking to normal and later
crossing an alert threshold creates a new event.

n8n static data is intended for low-volume workflows and can be unreliable
under concurrent executions. For higher-volume deployments, use a durable
idempotency store such as an n8n Data Table or a database table with a unique
event ID.

## Local availability

An n8n instance is not part of this repository's dependencies. Import and
activate the workflow in an existing n8n deployment before configuring the
backend URL/token. Without both backend settings, the API keeps its normal
response behavior and reports `not_configured` in its server log. Network,
timeout, and non-2xx webhook failures are logged and do not roll back stock or
fail the inventory API request.
