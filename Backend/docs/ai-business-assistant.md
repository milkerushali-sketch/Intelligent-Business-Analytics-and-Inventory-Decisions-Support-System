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

## watsonx.ai configuration

Configure these backend environment variables outside frontend code:

- `WATSONX_API_URL`
- `WATSONX_API_KEY`
- `WATSONX_PROJECT_ID`
- `WATSONX_MODEL_ID`
- `WATSONX_API_VERSION` (optional; defaults in backend configuration)

`GET /api/assistant/status` reports IBM configuration and whether either
provider is configured, without exposing credentials. IBM remains the primary
provider. If IBM is misconfigured or any IBM provider request fails, the
backend attempts Google Gemini when its configuration is available. If Gemini is
not configured or also fails, `POST /api/assistant/chat` returns a safe error.
Application authentication, authorization, validation, and rate-limit errors
are handled before provider selection and never trigger failover. User
cancellation also stops provider work without fallback.
The API key is used only by the backend to obtain an IBM IAM token. Requests
have a bounded timeout (15 seconds for IBM watsonx.ai; 20 seconds for Gemini)
and chat is limited to 10 requests per minute per IP, in addition to the general
API limit.
Questions are limited to 1,000 characters, with at most three prior messages of
up to 300 characters each.

Questions and the bounded summarized business context are sent to the configured
IBM watsonx.ai model first. When IBM is misconfigured or fails—including
authentication, model, quota, network, timeout, HTTP 4xx, or HTTP 5xx errors—the
same bounded prompt and history are sent to the configured Google Gemini model
if available. Gemini is called at most once per request. Application rate limits
apply before provider selection and are not bypassed.
Google Gemini configuration is optional:

- `GEMINI_API_KEY` (required to enable Gemini)
- `GEMINI_MODEL` (optional; defaults to `gemini-3.8-flash`)

Keep both values server-side (including in Render backend environment settings;
never expose `GEMINI_API_KEY` in frontend `VITE_*` variables). The fallback
makes one Gemini request without provider-level retries. The response includes
safe provider metadata, and the frontend identifies answers produced by Gemini.
The frontend discloses that questions and summarized business facts may be sent
to either configured provider.
Assistant history is held in page memory only and is not persisted; clearing the
conversation or reloading the page removes it.

No schema changes or database migrations are needed.
