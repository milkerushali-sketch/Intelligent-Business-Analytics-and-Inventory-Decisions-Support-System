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

Every read endpoint requires a positive `business_id`. Product forecasts and recommendations accept `horizon_days=7`, `14`, or `30`
(default 7).

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/forecast/overview` | Data readiness and per-product training status |
| GET | `/api/forecast/products/:id` | Actual daily history, forecast, and test metrics |
| GET | `/api/forecast/recommendations` | Rule-based inventory attention using actual stock and forecasts |
| GET | `/api/forecast/model-performance` | Persisted validation and test MAE/RMSE |
| POST | `/api/forecast/train` | Protected, explicit model training |

Recommendation status is `ATTENTION` when current stock or projected
post-horizon stock is at or below the existing `reorder_level`; otherwise it
is `MONITOR`. A current-stock alert remains visible even when forecasting
history or a trained model is unavailable. This is a rule-based decision,
distinct from the numerical ML forecast. Order quantity and reorder point
remain unavailable until the schema provides lead time and safety stock.

## Optional IBM watsonx.ai explanations

Set `WATSONX_API_URL`, `WATSONX_API_KEY`, `WATSONX_PROJECT_ID`, and
`WATSONX_MODEL_ID` in the backend environment to enable explanations. The API
key is used only by the backend to obtain an IAM token. Explanations are
requested only when `include_explanation=true`; they receive a compact
forecast/inventory snapshot and do not generate or replace numerical
predictions. Missing configuration, timeout, or provider failure returns an
explicit fallback explanation without failing the forecast request.

## Current data limitation

The project database inspection for this implementation found no products or
sales, so no model was trained and no predictions, MAE, or RMSE values are
reported. Once genuine completed sales exist, use the readiness endpoint to
check each product before initiating protected training.
