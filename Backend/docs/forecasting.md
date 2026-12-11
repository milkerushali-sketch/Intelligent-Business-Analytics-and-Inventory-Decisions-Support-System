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
  complete. The current schema has no import log, daily coverage marker, or
  other reliable completeness indicator. Dates without sale rows are
  therefore missing observations, not zero demand.
- Until trusted daily coverage is available, the forecasting API reports
  coverage as untracked, excludes products from training, returns no forecast
  or holdout metrics, and displays only recorded completed-sale observations.
  Existing model artifacts without verified-coverage provenance are not
  treated as validated models.
- Correctly representing verified zero-demand days requires a new
  business-scoped daily coverage ledger, with a coverage date, completion
  status, source/import reference, and verification timestamp. An authorized
  sales-import or daily-close process must mark a date complete only after
  reconciling its source; a complete date with no completed sale then means
  zero demand. This requires a schema migration and ingestion-process
  integration. No migration has been added or applied.
- Invalid dates, non-numeric quantities, and negative quantities are excluded
  by the Python preprocessing function. Input statistics include invalid-row
  counts.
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
training observation. The held-out metrics evaluate rolling one-day-ahead
predictions; production multi-day forecasts are recursive and use prior
predictions as later lag features. MAE, RMSE, and MAPE are persisted with a
training-run ID, product/business identity, verified-coverage period, and
explicit test-period boundaries. MAPE excludes zero-actual test observations
and is unavailable when the holdout contains no non-zero actual demand.

MAE is the average absolute daily demand error in units; RMSE is also in units
and penalizes larger errors more strongly. These metrics are not available
until an eligible product has been trained on verified sales coverage and
successfully evaluated. Forecast requests reuse the saved model and never
trigger training.

The evaluation holdout is the final seven verified observations. The
`training_data_through` metadata boundary is the final training-plus-validation
observation, which must precede `evaluation_test_from`; metrics are produced
only after predictions and held-out observations pass validation.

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

Node sends the worker a single JSON document over standard input. Training
requests use `action: "train"` with product identifiers, per-product
date/quantity aggregates, the database `as_of_date`, and trusted
`verified_coverage_dates`; forecast requests use `action: "forecast"` or
`"forecast_batch"` with the same aggregates and a validated horizon. The
current backend has no source for `verified_coverage_dates` and therefore
does not invoke training or forecasting. The Python process writes one JSON
result to standard output and does not connect to PostgreSQL. Non-zero exits
and timeouts are surfaced as a forecasting-service error.

## API contract

Forecast read endpoints derive the business ID from the authenticated
session's active membership; a caller-supplied ID is never authorization.
Product forecasts accept `horizon_days=7`, `14`, or `30` (default 7).

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/forecast/overview` | Data readiness and per-product training status |
| GET | `/api/forecast/products/:id` | Actual daily history, forecast, and test metrics |
| GET | `/api/forecast/recommendations` | Authorized on-hand inventory recommendations using validated forecasts |
| GET | `/api/forecast/model-performance` | Persisted validation and test MAE/RMSE |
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

## Current coverage limitation

The schema and current sales-entry process do not prove complete daily sales
coverage. Consequently, the existing records cannot establish a latest
verified coverage date; it is reported as unavailable. No model is eligible,
and no forecast or validated evaluation result is currently exposed. Recorded
sale quantities remain available as observed history, while all absent dates
remain missing.

Do not treat synthetic demo records, a long date range, or persisted artifacts
from the previous zero-fill model version as evidence of production readiness.
After a coverage ledger and trusted close/import process are approved and
implemented, backfill coverage only where source records can be reconciled,
train on verified consecutive periods, and evaluate on a later chronological
holdout before reporting metrics.
