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
- This prepared export does not feed the existing forecast training endpoint.
  That endpoint's Python history normalizer currently fills gaps with zero;
  use it only after confirming complete sales-record coverage or revising that
  assumption in a separately authorized forecasting change.

- Rows are aggregated by product and calendar date. Duplicate transactions on
  the same date are summed.
- The daily series spans the first completed sale through the database's
  `CURRENT_DATE`. A day with no completed sale is represented as zero demand,
  so predictions and stock projections begin after the current database date.
  The schema has no daily coverage/closure marker; an ingestion gap cannot be
  distinguished from a true zero-sales day. This zero-fill assumption is valid
  only when completed sales are recorded consistently.
- Invalid dates, non-numeric quantities, and negative quantities are excluded
  by the Python preprocessing function. Input statistics include invalid-row
  counts.
- Each product requires at least 56 calendar days and 8 positive-demand days.
  At least 21 training samples must remain after feature generation and
  chronological validation/test holdouts. Products that do not meet these
  thresholds return `insufficient_history` and are not trained or forecast.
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
untouched test period. The held-out metrics evaluate rolling one-day-ahead
predictions; production multi-day forecasts are recursive and use prior
predictions as later lag features. Both MAE and RMSE are persisted in the
per-product model metadata.

MAE is the average absolute daily demand error in units; RMSE is also in units
and penalizes larger errors more strongly. These metrics are not available
until an eligible product has been trained on actual sales. Forecast requests
reuse the saved model and never trigger training.

Model files and metadata are stored under
`forecasting/artifacts/<business_id>/<product_id>/` by default. Configure
`FORECAST_ARTIFACTS_DIR` to use another local or persistent directory. Artifact
directories and the Python virtual environment are git-ignored.

## Setup and protected training

From `Backend` on Windows:

```powershell
py -m venv forecasting\.venv
forecasting\.venv\Scripts\python.exe -m pip install -r forecasting\requirements.txt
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
product has sufficient data. Do not send the training token to the frontend.

Node sends the worker a single JSON document over standard input. Training
requests use `action: "train"` with product identifiers, per-product
date/quantity aggregates, and the database `as_of_date`; forecast requests use
`action: "forecast"` or `"forecast_batch"` with the same aggregates and a
validated horizon. The Python process writes one JSON result to standard
output and does not connect to PostgreSQL. Non-zero exits and timeouts are
surfaced as a forecasting-service error.

## API contract

Forecast read endpoints require a positive `business_id`; product forecasts
accept `horizon_days=7`, `14`, or `30` (default 7). Business scoping is not
authentication or authorization.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/forecast/overview` | Data readiness and per-product training status |
| GET | `/api/forecast/products/:id` | Actual daily history, forecast, and test metrics |
| GET | `/api/forecast/recommendations` | Not registered; requires authentication and business-membership authorization first |
| GET | `/api/forecast/model-performance` | Persisted validation and test MAE/RMSE |
| POST | `/api/forecast/train` | Protected, explicit model training |

The internal recommendation calculation uses current on-hand stock and the
configured `reorder_level`. It classifies products as `Reorder Stock` when
current stock is at or below that level, `Monitor Stock` when an available
forecast projects stock to or below it within the selected horizon, and
`Stock Sufficient` when the forecast remains above it. Without a validated
forecast, products above the configured reorder level are classified as
`Insufficient Historical Data`; no future demand or projected stock is
fabricated. The legacy `status` field remains unchanged for existing callers.

The calculation also returns `available_stock: null` because reservations and
unavailable quantities are not represented in the schema. Supplier lead time
and safety stock are unavailable, so calculated reorder points and suggested
order quantities remain null. Overstock risk is not classified because no
business-defined threshold exists. Stock movements are not added to sales
demand because `OUT` movements may already represent sales.

The recommendation calculation is not mounted as a public route. The project
has no authentication or business-membership authorization middleware;
filtering SQL by a caller-supplied `business_id` isolates query results but
does not authorize that caller to access the business. Do not mount or expose
the route until authenticated identity and business membership checks are
implemented. Existing forecast read routes have the same authorization
limitation.

## Optional IBM watsonx.ai explanations

Set `WATSONX_API_URL`, `WATSONX_API_KEY`, `WATSONX_PROJECT_ID`, and
`WATSONX_MODEL_ID` in the backend environment to enable explanations. The API
key is used only by the backend to obtain an IAM token. Explanations are
requested only when `include_explanation=true`; they receive a compact
forecast/inventory snapshot and do not generate or replace numerical
predictions. Missing configuration, timeout, or provider failure returns an
explicit fallback explanation without failing the forecast request.

## Current data limitation

As of 2026-12-07, the Stage 7.1 export contains 589 completed sales,
1,459 completed sale items, 12 products, and 1,617 stock movements across two
businesses. The data covers 2025-12-05 through 2026-12-04. It contains 1,350
observed product-days and 582 observed product-weeks. The export found 2,969
unobserved product-calendar days within the observed histories, and the schema
does not identify whether those gaps mean zero demand or incomplete recording.

No daily feature row has all required calendar lags; 393 weekly rows have
complete prior-period features, but these are only weeks with recorded sales.
Weeks without a sale record are absent, not verified zero-demand examples.
Training on only the observed weeks would condition the target on recorded
sales and would not support an unbiased total weekly-demand forecast.

Therefore no model was trained, no model artifact was created, and no
evaluation metrics or predictions are reported for this data snapshot. The
existing Python normalizer and backend history response fill missing calendar
dates with zero; do not use them for this dataset until sales-record coverage
is verified or the data source explicitly distinguishes complete zero-sales
periods from unobserved periods. Once coverage is trustworthy, re-export the
data, review per-product readiness, and use chronological validation and test
periods before enabling training.
