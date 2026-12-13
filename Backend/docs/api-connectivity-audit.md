# API Connectivity Audit

## Scope and result

Audited the Express route mounts and frontend Axios callers in this repository.
There are **38 declared REST endpoints**. Local PostgreSQL health and schema
checks passed, and the API integration suites exercised all endpoint paths.
**31 endpoints have verified core behavior** across authenticated,
rollback-only integration tests. **7 forecasting and AI endpoints have only
their empty, gated, or unavailable behavior verified**; real trained forecasts
and generated AI answers could not be verified because the local business
fixtures have no trained models and watsonx.ai is not configured. No endpoint
is currently known to fail after fixing the analytics verifier.

Verification was against the local PostgreSQL database only. Integration
scripts create temporary fixtures inside a transaction and roll them back.
No migrations were run and no production services or records were accessed.

## Endpoint inventory

All business endpoints below are session-authenticated, membership-authorized,
and protected by the global CSRF middleware for state-changing requests.
Their business scope is taken from the server-verified membership; a frontend
`business_id` is not accepted as authorization by itself.

| Module | Method and endpoint | Frontend caller | Backend route | Authentication and database dependency | Local status and evidence |
|---|---|---|---|---|---|
| Health | `GET /api/health` | None (probe) | `Backend/src/routes/health.routes.js` | Public; no database | Verified: live HTTP 200 |
| Health | `GET /api/health/db` | None (probe) | `Backend/src/routes/health.routes.js` | Public; PostgreSQL `SELECT 1` | Verified: live HTTP 200 |
| Authentication | `GET /api/auth/csrf` | `Frontend/src/context/AuthProvider.jsx` / shared `Frontend/src/services/api.js` | `Backend/src/routes/auth.routes.js` | Public; PostgreSQL-backed `user_sessions` | Verified: auth integration test and live HTTP 200 |
| Authentication | `POST /api/auth/register` | `Frontend/src/context/AuthProvider.jsx` | `Backend/src/routes/auth.routes.js` | CSRF required; `app_users`, `businesses`, `business_memberships`, `user_sessions` | Verified: valid and invalid registration tested |
| Authentication | `POST /api/auth/login` | `Frontend/src/context/AuthProvider.jsx` | `Backend/src/routes/auth.routes.js` | CSRF required; `app_users`, memberships, `user_sessions` | Verified: success, failure, rate limit, and session rotation tested |
| Authentication | `GET /api/auth/me` | `Frontend/src/context/AuthProvider.jsx` | `Backend/src/routes/auth.routes.js` | Session required; `app_users`, memberships | Verified: valid session and unauthenticated session tested |
| Authentication | `POST /api/auth/logout` | `Frontend/src/context/AuthProvider.jsx` | `Backend/src/routes/auth.routes.js` | Session and CSRF required; `user_sessions` | Verified: logout and subsequent invalidation tested |
| Catalog | `GET /api/categories` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/catalog.routes.js` | Session and membership; `categories` | Verified: authorized read and cross-business denial tested |
| Catalog | `GET /api/suppliers` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/catalog.routes.js` | Session and membership; `suppliers` | Verified: authorized read tested |
| Analytics | `GET /api/analytics/overview` | `Frontend/src/services/analyticsApi.js` | `Backend/src/routes/analytics.routes.js` | Session and membership; businesses, products, sales, inventory/analytics views | Verified: API result compared with direct SQL; empty and foreign-business scopes tested |
| Analytics | `GET /api/analytics/sales-trends` | `Frontend/src/services/analyticsApi.js` | `Backend/src/routes/analytics.routes.js` | Session and membership; completed sales and analytics views | Verified: date/granularity and direct SQL comparison tested |
| Analytics | `GET /api/analytics/top-products` | `Frontend/src/services/analyticsApi.js` | `Backend/src/routes/analytics.routes.js` | Session and membership; completed sales, sale items, analytics views | Verified: ranking, pagination, empty data, invalid input, and injection strings tested |
| Analytics | `GET /api/analytics/inventory` | Assistant context loader only | `Backend/src/routes/analytics.routes.js` | Session and membership; products, categories, suppliers, analytics views | Verified: inventory metrics and empty data tested |
| Analytics | `GET /api/analytics/stock-movements` | `Frontend/src/services/analyticsApi.js` | `Backend/src/routes/analytics.routes.js` | Session and membership; `stock_movements`, analytics views | Verified: totals, date scope, pagination, and empty data tested |
| Demand forecasting | `GET /api/forecast/overview` | `Frontend/src/services/forecastApi.js` | `Backend/src/routes/forecast.routes.js` | Session and membership; products, completed sales, model metadata | Empty-business state verified; live eligible history not available |
| Demand forecasting | `GET /api/forecast/products/:id` | `Frontend/src/services/forecastApi.js` | `Backend/src/routes/forecast.routes.js` | Session and membership; product, completed sales, trained model artifacts; Python worker for prediction | Invalid/missing product response verified; no real prediction/model available |
| Demand forecasting | `GET /api/forecast/model-performance` | `Frontend/src/services/forecastApi.js` | `Backend/src/routes/forecast.routes.js` | Session and membership; products and model metadata | `not_trained` response verified; no genuine model metrics available |
| Demand forecasting | `GET /api/forecast/recommendations` | `Frontend/src/services/forecastApi.js` | `Backend/src/routes/forecast.routes.js` | Session and membership; current stock, demand history, trained models, Python worker | Empty/no-model response verified; no recommendations generated |
| Demand forecasting | `POST /api/forecast/train` | No frontend caller found | `Backend/src/routes/forecast.routes.js` | Session, membership, CSRF, and separate `FORECAST_TRAINING_TOKEN`; writes model artifacts | Training gate verified without invoking training; model training not run |
| AI assistant | `GET /api/assistant/status` | `Frontend/src/services/assistantApi.js` | `Backend/src/routes/assistant.routes.js` | Session and membership; watsonx configuration | Verified: reports `not_configured` |
| AI assistant | `POST /api/assistant/chat` | `Frontend/src/services/assistantApi.js` | `Backend/src/routes/assistant.routes.js` | Session, membership, CSRF, rate limit; business context plus watsonx.ai | Verified: returns explicit 503 unavailable state; real generation not available |
| Inventory alerts | `GET /api/alerts/low-stock` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/alert.routes.js` | Session and membership; products, categories, suppliers | Verified: low-stock listing tested against rollback fixtures |
| Inventory alerts | `GET /api/alerts/out-of-stock` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/alert.routes.js` | Session and membership; products, categories, suppliers | Verified: out-of-stock listing tested against rollback fixtures |
| Inventory alerts | `GET /api/alerts/summary` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/alert.routes.js` | Session and membership; products | Verified: summary counts tested |
| Inventory alerts | `GET /api/alerts/:id` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/alert.routes.js` | Session and membership; products, categories, suppliers | Verified: product alert details tested |
| Products | `GET /api/products` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/product.routes.js` | Session and membership; products, categories, suppliers | Verified: list tested |
| Products | `GET /api/products/:id` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/product.routes.js` | Session and membership; products, categories, suppliers | Verified: existing and missing product tested |
| Products | `POST /api/products` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/product.routes.js` | Session, membership, CSRF; products and catalog references | Verified: create and authorization/validation failures tested |
| Products | `PUT /api/products/:id` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/product.routes.js` | Session, membership, CSRF; products | Verified: update tested |
| Products | `DELETE /api/products/:id` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/product.routes.js` | Session, membership, CSRF; products and movement history | Verified: delete and missing record tested |
| Stock movements | `POST /api/stock-movements` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/stock-movement.routes.js` | Session, membership, CSRF; products and `stock_movements` | Verified: stock-in, stock-out, insufficient stock, and resulting stock tested |
| Stock movements | `GET /api/stock-movements` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/stock-movement.routes.js` | Session and membership; products and `stock_movements` | Verified: list tested |
| Stock movements | `GET /api/stock-movements/:id` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/stock-movement.routes.js` | Session and membership; products and `stock_movements` | Verified: detail tested |
| Stock movements | `GET /api/products/:id/stock-movements` | `Frontend/src/services/inventoryApi.js` | `Backend/src/routes/stock-movement.routes.js` | Session and membership; products and `stock_movements` | Verified: product movement history tested |
| Sales | `POST /api/sales` | `Frontend/src/services/salesApi.js` | `Backend/src/routes/sales.routes.js` | Session, membership, CSRF; sales, sale items, products, stock movements | Verified: multi-item sale, price snapshots, stock update, invalid input, insufficient stock, and rollback tested |
| Sales | `GET /api/sales` | `Frontend/src/services/salesApi.js` | `Backend/src/routes/sales.routes.js` | Session and membership; sales, sale items | Verified: pagination, date filters, and business isolation tested |
| Sales | `GET /api/sales/:id` | `Frontend/src/services/salesApi.js` | `Backend/src/routes/sales.routes.js` | Session and membership; sales, sale items, products | Verified: detail tested |
| Sales | `GET /api/sales/summary` | No direct frontend caller found | `Backend/src/routes/sales.routes.js` | Session and membership; sales | Verified: summary totals compared against fixture values |

## Connectivity and root causes

- At the start of this local verification, the frontend was responding on port
  5173 while no backend listener existed on port 5000. That prevented the
  browser from reaching `/api/auth/csrf` and explains the connection failure.
  Starting the backend restored local API reachability; `/api/health` and
  `/api/health/db` both returned HTTP 200.
- `AuthProvider` previously replaced every non-401 session-restore failure with
  “Unable to verify your session. Check the API connection.” That obscured
  backend network failures, timeouts, missing configuration, database failures,
  and server errors. It now uses shared API error classification.
- Frontend requests now share one Axios client with one normalized base URL,
  one trailing `/api` prefix, credentials, a bounded timeout, and CSRF handling.
  Development defaults to localhost only when the variable is absent; invalid
  configuration and production builds without a valid HTTPS URL fail clearly.
- Development session secret generation was random on every process start when
  `SESSION_SECRET` was missing. That invalidated cookies after restarts. The
  fallback was removed: a stable secret is required, and business endpoints
  remain fail-closed when session configuration is unavailable.
- Backend errors now return safe error codes for database unavailability and
  schema mismatch and log only the request path, method, and error code rather
  than dumping database error objects.
- The analytics verifier itself initially omitted a signed-in session and
  failed with HTTP 401. It was corrected to authenticate a transaction-scoped
  fixture user and to expect 403 for malformed business scopes rejected by the
  membership guard before route validation.
- The README previously advertised a nonexistent root `package.json` startup
  command and stale API paths. It now documents the separate frontend/backend
  startup process and links to this inventory.

## Database, auth, and external services

- Local database connection passed `/api/health/db`. `npm run db:verify` found
  the required tables, including `user_sessions`, and confirmed schema
  constraints. No migration was executed.
- Local session, CSRF, rate-limit, and membership checks passed with the
  rollback-only authentication API suite. Requests without a session returned
  HTTP 401 as expected.
- The Python forecasting worker is present and called by the existing Node
  forecast service. Forecast readiness and no-model response paths were
  exercised; model training and actual predictions were not run because no
  eligible trained business/model data was provided.
- watsonx.ai code is present, but none of its four required settings are
  configured locally. Assistant status and its explicit unavailable response
  were verified. No fake AI answer was returned and no external request was
  made.
- The inventory alert webhook/n8n URL is not configured. Alert endpoints work;
  webhook delivery was not available.
- The RAG implementation is an in-memory service without a mounted REST route.
  No MCP or OpenClaw API implementation was found. Power BI is a separate
  documented/manual database-view integration, not a frontend API.

## Local and production verification

Local:

- Frontend responded on `http://localhost:5173`; backend responded on
  `http://localhost:5000`.
- PostgreSQL connection and required schema were verified.
- The integration suites covered authentication, catalog, product CRUD,
  movements, alerts, sales, analytics, forecast readiness/gates, and assistant
  availability. Fixture rows were rolled back.
- A credentialed CORS preflight from `http://localhost:5173` succeeded. In the
  running browser session, session verification and the dashboard's six unique
  API paths returned HTTP 200; no business identifiers or response data were
  included in the verification output.
- Frontend API URL/error unit tests, lint, and production build were run.

Production:

- Not verified. No deployed Vercel/Render URL or production environment access
  is available in this checkout, so deployed revision, frontend API URL,
  backend `FRONTEND_URL`, CORS, secure session cookies, Render PostgreSQL, and
  production external integrations cannot be confirmed.
- Set Vercel `VITE_API_BASE_URL` to the HTTPS Render API origin, and set Render
  `FRONTEND_URL`, stable `SESSION_SECRET`, database settings (`DATABASE_URL`),
  `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, defaulting to
  `gemini-3.8-flash`), and any other desired external-service credentials. Then
  verify the deployed endpoints separately.
