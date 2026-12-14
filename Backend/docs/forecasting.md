# Demand forecasting

The forecasting API uses the existing PostgreSQL `sales`, `sale_items`, and
`products` tables. Demand is the sum of `sale_items.quantity` by product and
`sales.sale_date`, using only sales whose status is `completed`. Pending,
cancelled, and refunded sales are excluded. No sales or product records are
created by the forecasting module.

## Data readiness and preprocessing

- To export the current project records into local, reproducible ML-preparation
  files, run `node forecasting/prepare_dataset.js` from the `Backend`
  directory. The read-only extraction writes `forecasting/generated-data/`
  with observed daily and weekly demand features, a current inventory/pricing
  snapshot, raw stock movements, and a data-quality report. It retains
  `business_id` on every record and uses `(business_id, product_id)` for
  product grouping.
- Demand includes completed sales only. Sale items are summed per product and
  UTC calendar date; pending, cancelled, and refunded sales are excluded.
  Product-date rows with no recorded completed sale are omitted, not filled
  with zero. The quality report counts gaps between observed sale dates but
  does not classify them as zero demand.
- Lag-1, lag-7, and rolling seven-calendar-day features use prior dates only.
  A feature remains blank if the corresponding earlier date is not observed;
  no missing demand is imputed. `features_complete` identifies rows with all
  three daily demand-history features. The weekly dataset similarly includes
  prior-week, prior-four-week, and trailing-four-week features only where those
  calendar periods have observations.
- Current stock, reorder level, and current purchase/selling prices are
  exported separately from historical demand. They are point-in-time
  attributes, not historical values, and must not be joined into past training
  rows as if they were known at that date. Historical sale-item price/revenue
  remains tied to actual completed-sale rows.
- Stock movements are exported separately. `OUT` movements can include sales,
  so they must not be added to sale-item demand.
- The generated directory is ignored by Git. The exporter does not train a
  model or alter the existing forecast API. It uses the backend's existing
  `DATABASE_URL` and PostgreSQL driver; it does not print or store credentials.
- This prepared export does not feed the forecast training endpoint. Its
  observed-only rows do not prove that dates without sales are complete
  zero-demand periods.

- Rows are aggregated by product and calendar date. Duplicate transactions on
  the same date are summed.
- The `sales` table stores individual transactions; the sales API inserts a
  completed sale but does not record that a business-day import or close is
  complete. Migration `006_verified_sales_coverage.sql` adds the
  business-scoped `business_daily_sales_coverage` ledger and sales provenance
  fields. Existing sales default to `data_source='business'` and are not
  retroactively marked complete. A missing ledger row remains unverified, not
  zero demand.
- Only a complete ledger row whose source matches the sales records can
  authorize zero-demand inference. For `synthetic_demo`, forecasts include
  only rows with the same dataset reference; older sample sales remain intact
  but are not mixed into this forecast series. Non-demo businesses remain
  unverified until a trusted sales import or daily-close process records and
  reconciles their coverage.
- The dedicated local demo seed creates deterministic, explicitly labelled
  synthetic sales for the existing 12 PBI sample products and records each
  covered day, including dates on which an individual product has zero
  demand. It refuses non-development or non-local databases, checks the
  existing demo account and product markers, never creates another account or
  business, and does not alter existing transactions, products, or stock.
- Invalid dates, non-numeric quantities, and negative quantities are excluded
  by the Python preprocessing function. Input statistics include invalid-row
  counts.
- Until trusted daily coverage is available for a business, the forecasting
  API excludes its sales from training, returns no forecast or holdout metrics,
  and displays only recorded completed-sale observations. Existing model
  artifacts without verified-coverage provenance are not treated as validated
  models.
- Each product requires at least 56 verified consecutive calendar days and 8
  verified positive-demand days. At least 21 training samples must remain
  after feature generation and chronological validation/test holdouts.
  Unverified coverage is reported separately from insufficient history; a
  long observed date span alone does not make a product eligible.
- The current schema has no supplier lead-time or safety-stock field. The
  module therefore does not calculate a replenishment point or a proposed
  purchase quantity.

## Training and evaluation

The reusable pipeline is `forecasting/forecast_model.py`. It starts with a
seven-day moving-average baseline and compares:

1. Standardized linear regression using calendar and lag features.
2. Random forest regression using the same features.

Features include weekday sine/cosine, previous-day demand, previous-week
demand, and the trailing seven-day mean. The first seven dates are used only to
build lag features. Remaining samples are split chronologically: the final
seven days are test data, the preceding seven days are validation data, and
earlier samples are training data. Scalers are fitted only as part of the
training pipeline. Validation MAE selects a candidate only if it beats the
moving-average baseline; otherwise the baseline remains selected. The chosen
model is re-fitted on training plus validation data and measured on the
untouched test period, whose first observation is later than the final
fit observation. All candidates and the baseline are compared on that same
holdout; test results do not select the model. The held-out metrics evaluate
rolling one-day-ahead predictions; production multi-day forecasts are
recursive and use prior predictions as later lag features. MAE, RMSE, MAPE,
sMAPE, R² when defined, sample counts, date boundaries, and each actual/
predicted holdout point are persisted with a training-run ID,
product/business identity, and verified-coverage provenance. MAPE excludes
zero-actual test observations and is unavailable when the holdout contains no
non-zero actual demand. sMAPE treats zero/zero pairs as zero error. R² is
unavailable for a holdout with fewer than two observations or constant actual
demand.

MAE is the average absolute daily demand error in units; RMSE is also in units
and penalizes larger errors more strongly. These metrics are not available
until an eligible product has been trained on verified sales coverage and
successfully evaluated. Forecast requests reuse the saved model and never
trigger training. The Model Performance panel shows only the selected
product's validated holdout results, training/validation/test ranges, an
actual-versus-predicted holdout chart, and models compared on the identical
test period. Legacy verified model artifacts remain eligible for forecasting
but are not displayed as fully validated Model Performance evaluations unless
they contain the current evaluation metadata.

The evaluation holdout is the final seven verified observations.
`training_data_through` is the final training observation;
`validation_data_through` / `model_fit_data_through` is the final
training-plus-validation observation and must precede `evaluation_test_from`.
Metrics are produced only after predictions and held-out observations pass
validation.

Model files and metadata are stored under
`forecasting/artifacts/<business_id>/<product_id>/` by default. Configure
`FORECAST_ARTIFACTS_DIR` to use another local or persistent directory. Artifact
directories and the Python virtual environment are git-ignored.

## Setup and protected training

From `Backend` on Windows:

```powershell
py -m venv forecasting\.venv
forecasting\.venv\Scripts\python.exe -m pip install -r forecasting\requirements.txt
forecasting\.venv\Scripts\python.exe -m unittest discover -s forecasting -p "test_forecast_model.py"
```

Set `FORECAST_PYTHON_EXECUTABLE` to
`forecasting\.venv\Scripts\python.exe`. Set a long, secret
`FORECAST_TRAINING_TOKEN` in the backend environment before enabling model
training. Training is initiated by an administrative caller, not the browser:

```http
POST /api/forecast/train
Content-Type: application/json
X-Forecast-Training-Token: <configured secret>

{"business_id":"<business id>"}
```

The training API returns HTTP 409 with per-product readiness details when no
product can be trained, including when coverage is unverified. Do not send the
training token to the frontend.

For a fresh local development database, from `Backend` run `npm run db:migrate`,
then `npm run db:seed:demo` to create the existing Power BI demo account and
products, and finally `npm run db:seed:demo-forecast`. The latter
requires the existing active demo owner membership and the marked
`Power BI Sample Business`; it seeds a deterministic 120-day history ending
yesterday (UTC) under source reference `demo-forecast-demand-v1`. Re-running
it is idempotent and refuses conflicting records or another database.

Node sends the worker a single JSON document over standard input. Training
requests use `action: "train"` with product identifiers, per-product
date/quantity aggregates, the database `as_of_date`, and trusted
`verified_coverage_dates` and the ledger's source type; forecast requests use `action: "forecast"` or
`"forecast_batch"` with the same aggregates and a validated horizon. The
Node service reads coverage and sales from the same authorized business. The
Python process writes one JSON result to standard output and does not connect
to PostgreSQL. Non-zero exits and timeouts are surfaced as a
forecasting-service error.

## API contract

Forecast read endpoints derive the business ID from the authenticated
session's active membership; a caller-supplied ID is never authorization.
Product forecasts accept `horizon_days=7`, `14`, or `30` (default 7).

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/forecast/overview` | Data readiness and per-product training status |
| GET | `/api/forecast/products/:id` | Actual daily history, forecast, and test metrics |
| GET | `/api/forecast/recommendations` | Authorized on-hand inventory recommendations using validated forecasts |
| GET | `/api/forecast/model-performance` | Persisted chronological evaluation metrics, date/sample metadata, candidate comparison, and holdout predictions |
| POST | `/api/forecast/train` | Protected, explicit model training |

The internal recommendation calculation uses current on-hand stock and the
configured `reorder_level`. It classifies products as `Reorder Stock` when
current stock is at or below that level, `Monitor Stock` when an available
forecast projects stock to or below it within the selected horizon, and
`Stock Sufficient` when the forecast remains above it. Without a validated
forecast, products above the configured reorder level are classified as
`Incomplete Data Coverage` when daily coverage is untracked, or
`Insufficient Historical Data` when verified history is too short; no future
demand or projected stock is fabricated. Products already at or below reorder
level remain `Reorder Stock` independent of forecast availability.

The calculation also returns `available_stock: null` because reservations and
unavailable quantities are not represented in the schema. Supplier lead time
and safety stock are unavailable, so calculated reorder points and suggested
order quantities remain null. Overstock risk is not classified because no
business-defined threshold exists. Stock movements are not added to sales
demand because `OUT` movements may already represent sales.

Forecast routes run after the application's authenticated-session and active
business-membership middleware. The authorized business ID is derived from
the session, and all database queries are scoped to that ID. Training
additionally requires the backend-only training token.

## Optional IBM watsonx.ai explanations

Set `WATSONX_API_URL`, `WATSONX_API_KEY`, `WATSONX_PROJECT_ID`, and
`WATSONX_MODEL_ID` in the backend environment to enable explanations. The API
key is used only by the backend to obtain an IAM token. Explanations are
requested only when `include_explanation=true`; they receive a compact
forecast/inventory snapshot and do not generate or replace numerical
predictions. Missing configuration, timeout, or provider failure returns an
explicit fallback explanation without failing the forecast request.

## Coverage and provenance limitation

The demo history is synthetic and suitable only for demonstrating the
forecasting workflow; it is not real customer data or evidence of expected
retail performance. Its source is the deterministic generator in
`src/services/demo-forecast-dataset.js`, not an external retail dataset. The
generated products have weekday, intermittent-zero, and rising/declining
demand patterns. Existing `PBI-*` sales stay unchanged and outside this
forecast source.

For other businesses, the ordinary sales-entry process still does not verify
daily completeness. Do not backfill their coverage from a long date range or
from absent sales rows. Only an authorized, reconciled close/import process
may mark those dates complete. Demo model scores must remain labelled
synthetic and must never be used to claim production forecasting accuracy.
