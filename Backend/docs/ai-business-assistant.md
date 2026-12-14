# AI Business Assistant

The authenticated assistant uses the business ID established by
`requireBusinessMembership`. The frontend includes its selected business ID
with requests, but the backend verifies that ID against the signed-in user's
active membership and uses only `req.authorizedBusinessId` for data retrieval.
The chat request does not accept SQL or tool instructions.

## Data context

The assistant assembles a bounded context through existing PostgreSQL-backed
services:

- Current inventory and low/out-of-stock alert summaries.
- Completed-sale totals, daily results for the latest 30 days, top products,
  and a comparison with the preceding 30 days.
- Stock movement summaries for the latest 30 days.
- Forecast readiness and stored evaluation metrics; seven-day recommendations
  are requested only when trained models exist.

The context excludes sale notes and customer details. Missing sale dates are
not described as zero demand. The model is instructed to rely only on retrieved
facts and to call out absent data.

The context is deliberately bounded: 20 inventory/readiness products, 10 alert
products per alert type, 5 ranked products per sales period, 10 models, and 10
recommendations. Returned totals and truncation metadata are included. The
declining-sales comparison covers only products present in the top-five results
for both periods, so it is not exhaustive when the business has more products.
The assistant should disclose these limits rather than imply a complete scan.

## Gemini and watsonx.ai configuration

Configure `GEMINI_API_KEY` on the backend to enable the primary provider.
`GEMINI_MODEL` is optional and defaults to `gemini-3.8-flash`. Gemini requests
use the Google Gen AI JavaScript SDK against the Gemini Developer API and have
a 90-second timeout. The backend requires Node.js 22 or later, matching the
installed `@google/genai` SDK.

IBM watsonx.ai is retained as a fallback. Configure these backend-only values
to enable it:

- `WATSONX_API_URL`
- `WATSONX_API_KEY`
- `WATSONX_PROJECT_ID`
- `WATSONX_MODEL_ID`
- `WATSONX_API_VERSION` (optional; defaults in backend configuration)

`GET /api/assistant/status` reports Gemini primary-provider status and whether
the watsonx.ai fallback is configured, without exposing credentials. Gemini is
tried first. If it is unavailable or a request fails, the backend attempts
watsonx.ai when configured. If neither provider succeeds,
`POST /api/assistant/chat` returns a safe error.
Application authentication, authorization, validation, and rate-limit errors
are handled before provider selection and never trigger failover. User
cancellation also stops provider work without fallback.
The IBM API key is used only by the backend to obtain an IBM IAM token.
Requests have bounded provider timeouts (15 seconds for each IBM network
request; 90 seconds for Gemini), and chat is limited to 10 requests per minute
per IP, in addition to the general API limit.
Questions are limited to 1,000 characters, with at most three prior messages of
up to 300 characters each.

Questions and the bounded summarized business context are sent to the configured
Gemini model first. Authentication, permission, quota, unsupported-model,
network, timeout, and server failures are classified without logging prompts,
credentials, or business records. The same bounded prompt and history are sent
to IBM watsonx.ai only if Gemini fails and watsonx.ai is available. Provider
requests are not retried; the configured fallback is used instead.
Keep Gemini and IBM credentials server-side (including in Render backend
environment settings; never expose keys in frontend `VITE_*` variables). The
response includes safe provider metadata, and the frontend identifies answers
produced by the watsonx.ai fallback.
The frontend discloses that questions and summarized business facts may be sent
to either configured provider.
Assistant history is held in page memory only and is not persisted; clearing the
conversation or reloading the page removes it.

No schema changes or database migrations are needed.

## n8n read-only business insights

The n8n integration uses the existing assistant service and Gemini-first
provider orchestration; it does not call Gemini directly or duplicate prompt
construction. Its API is isolated from cookie-session routes:

- `GET /api/automation/context` retrieves the same bounded inventory, sales,
  alert, and forecasting context used by the assistant.
- `POST /api/automation/assistant` accepts the existing question/history shape
  and invokes the same assistant service.

Both routes require `Authorization: Bearer <N8N_AUTOMATION_TOKEN>` and are
restricted to the single `N8N_AUTOMATION_BUSINESS_ID` configured on the backend.
The credential must contain at least 32 bytes. The business scope is not
accepted from the workflow request, and attempts to name another business are
rejected. The endpoints are read-only and use the existing global API limit;
assistant requests also use the existing assistant rate limit.

Store the backend token in Render and in an n8n HTTP Header Auth credential.
Use a separate n8n Header Auth credential to protect the incoming workflow
webhook. Do not place either token in exported workflow JSON or execution
payloads. Configure the non-secret `BACKEND_API_URL` n8n variable to the
backend origin. Disable saving successful, failed, and manual execution data
for this workflow because the context endpoint includes business data.

The workflow source, import steps, and diagram are documented in
[`../n8n/README.md`](../n8n/README.md) and
[`../n8n/diagrams/business-insights-workflow.md`](../n8n/diagrams/business-insights-workflow.md).
