import json
import math
import os
import sys
from datetime import timedelta
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


MODEL_VERSION = "daily-demand-v1"
MIN_HISTORY_DAYS = 56
MIN_POSITIVE_DEMAND_DAYS = 8
MIN_TRAIN_SAMPLES = 21
EVALUATION_HORIZON_DAYS = 7
SUPPORTED_HORIZONS = {7, 14, 30}
FEATURE_NAMES = [
    "weekday_sin",
    "weekday_cos",
    "lag_1",
    "lag_7",
    "rolling_mean_7",
]


def artifact_root():
    configured = os.environ.get("FORECAST_ARTIFACTS_DIR")
    if configured:
        return Path(configured).resolve()
    return Path(__file__).resolve().parent / "artifacts"


def product_directory(business_id, product_id):
    return artifact_root() / str(business_id) / str(product_id)


def metadata_path(business_id, product_id):
    return product_directory(business_id, product_id) / "metadata.json"


def load_metadata(business_id, product_id):
    path = metadata_path(business_id, product_id)
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def normalize_history(records, as_of_date=None):
    if not records:
        return None, {
            "first_date": None,
            "last_date": None,
            "last_sale_date": None,
            "as_of_date": as_of_date,
            "calendar_days": 0,
            "positive_demand_days": 0,
            "valid_records": 0,
            "invalid_records": 0,
        }

    frame = pd.DataFrame(records)
    required = {"sale_date", "quantity_sold"}
    if not required.issubset(frame.columns):
        raise ValueError("History records must include sale_date and quantity_sold.")

    frame["sale_date"] = pd.to_datetime(
        frame["sale_date"],
        errors="coerce",
        utc=True,
    ).dt.tz_convert(None).dt.normalize()
    frame["quantity_sold"] = pd.to_numeric(
        frame["quantity_sold"],
        errors="coerce",
    )
    valid = (
        frame["sale_date"].notna()
        & frame["quantity_sold"].notna()
        & np.isfinite(frame["quantity_sold"])
        & (frame["quantity_sold"] >= 0)
    )
    invalid_records = int((~valid).sum())
    frame = frame.loc[valid, ["sale_date", "quantity_sold"]]
    if frame.empty:
        return None, {
            "first_date": None,
            "last_date": None,
            "last_sale_date": None,
            "as_of_date": as_of_date,
            "calendar_days": 0,
            "positive_demand_days": 0,
            "valid_records": 0,
            "invalid_records": invalid_records,
        }

    daily = frame.groupby("sale_date")["quantity_sold"].sum().sort_index()
    last_sale_date = daily.index.max()
    parsed_as_of_date = pd.to_datetime(
        as_of_date,
        errors="coerce",
        utc=True,
    )
    if pd.notna(parsed_as_of_date):
        parsed_as_of_date = parsed_as_of_date.tz_convert(None).normalize()
        series_end = max(last_sale_date, parsed_as_of_date)
    else:
        series_end = last_sale_date
    date_range = pd.date_range(daily.index.min(), series_end, freq="D")
    daily = daily.reindex(date_range, fill_value=0.0).astype(float)
    stats = {
        "first_date": daily.index.min().date().isoformat(),
        "last_date": daily.index.max().date().isoformat(),
        "last_sale_date": last_sale_date.date().isoformat(),
        "as_of_date": daily.index.max().date().isoformat(),
        "calendar_days": int(len(daily)),
        "positive_demand_days": int((daily > 0).sum()),
        "valid_records": int(len(frame)),
        "invalid_records": invalid_records,
    }
    return daily, stats


def feature_values(history, target_date):
    recent = np.asarray(history[-7:], dtype=float)
    weekday_angle = 2 * math.pi * target_date.weekday() / 7
    return {
        "weekday_sin": math.sin(weekday_angle),
        "weekday_cos": math.cos(weekday_angle),
        "lag_1": float(history[-1]),
        "lag_7": float(history[-7]),
        "rolling_mean_7": float(np.mean(recent)),
    }


def build_feature_frame(daily):
    rows = []
    targets = []
    target_indices = []
    values = daily.to_numpy(dtype=float)

    for index in range(7, len(values)):
        rows.append(feature_values(values[:index], daily.index[index].date()))
        targets.append(float(values[index]))
        target_indices.append(index)

    return (
        pd.DataFrame(rows, columns=FEATURE_NAMES),
        np.asarray(targets, dtype=float),
        target_indices,
    )


def rolling_baseline(daily, target_indices):
    values = daily.to_numpy(dtype=float)
    return np.asarray(
        [float(np.mean(values[index - 7 : index])) for index in target_indices],
        dtype=float,
    )


def calculate_metrics(actual, predicted):
    predicted = np.maximum(0, np.asarray(predicted, dtype=float))
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
    }


def history_requirements(stats):
    reasons = []
    if stats["calendar_days"] < MIN_HISTORY_DAYS:
        reasons.append(
            f"At least {MIN_HISTORY_DAYS} calendar days from the first completed sale through the database date are required."
        )
    if stats["positive_demand_days"] < MIN_POSITIVE_DEMAND_DAYS:
        reasons.append(
            f"At least {MIN_POSITIVE_DEMAND_DAYS} days with positive demand are required."
        )
    return reasons


def save_metadata(business_id, product_id, metadata, estimator=None):
    directory = product_directory(business_id, product_id)
    directory.mkdir(parents=True, exist_ok=True)

    if estimator is not None:
        model_path = directory / "model.joblib"
        temporary_model_path = directory / "model.joblib.tmp"
        joblib.dump(estimator, temporary_model_path)
        temporary_model_path.replace(model_path)

    destination = directory / "metadata.json"
    temporary_metadata_path = directory / "metadata.json.tmp"
    with temporary_metadata_path.open("w", encoding="utf-8") as file:
        json.dump(metadata, file, allow_nan=False, separators=(",", ":"))
    temporary_metadata_path.replace(destination)


def train_product(product, history, as_of_date=None):
    daily, stats = normalize_history(history, as_of_date)
    result = {
        "product_id": str(product["product_id"]),
        "product_name": product.get("product_name"),
        "history": stats,
    }
    reasons = history_requirements(stats)
    if daily is None or reasons:
        return {**result, "status": "insufficient_history", "reasons": reasons}

    features, targets, target_indices = build_feature_frame(daily)
    validation_size = EVALUATION_HORIZON_DAYS
    test_size = EVALUATION_HORIZON_DAYS
    train_end = len(targets) - validation_size - test_size
    if train_end < MIN_TRAIN_SAMPLES:
        reasons.append(
            f"At least {MIN_TRAIN_SAMPLES} chronological training samples are required."
        )
        return {**result, "status": "insufficient_history", "reasons": reasons}

    validation_end = train_end + validation_size
    baseline_validation = rolling_baseline(
        daily,
        target_indices[train_end:validation_end],
    )
    validation_actual = targets[train_end:validation_end]
    baseline_validation_metrics = calculate_metrics(
        validation_actual,
        baseline_validation,
    )

    candidates = [
        (
            "linear_regression_calendar_lags",
            make_pipeline(StandardScaler(), LinearRegression()),
        ),
        (
            "random_forest_calendar_lags",
            RandomForestRegressor(
                n_estimators=150,
                min_samples_leaf=2,
                random_state=17,
                n_jobs=1,
            ),
        ),
    ]
    validation_scores = {
        "moving_average_7_day": baseline_validation_metrics,
    }
    fitted_candidates = {}
    for name, estimator in candidates:
        estimator.fit(features.iloc[:train_end], targets[:train_end])
        validation_prediction = np.maximum(
            0,
            estimator.predict(features.iloc[train_end:validation_end]),
        )
        validation_scores[name] = calculate_metrics(
            validation_actual,
            validation_prediction,
        )
        fitted_candidates[name] = estimator

    best_candidate = min(
        (name for name, _ in candidates),
        key=lambda name: validation_scores[name]["mae"],
    )
    baseline_mae = baseline_validation_metrics["mae"]
    selected_algorithm = (
        best_candidate
        if validation_scores[best_candidate]["mae"] + 1e-9 < baseline_mae
        else "moving_average_7_day"
    )

    test_indices = target_indices[validation_end:]
    test_actual = targets[validation_end:]
    baseline_test_prediction = rolling_baseline(daily, test_indices)
    baseline_test_metrics = calculate_metrics(
        test_actual,
        baseline_test_prediction,
    )

    estimator = None
    if selected_algorithm == "moving_average_7_day":
        test_metrics = baseline_test_metrics
    else:
        estimator = fitted_candidates[selected_algorithm]
        estimator.fit(features.iloc[:validation_end], targets[:validation_end])
        test_prediction = estimator.predict(features.iloc[validation_end:])
        test_metrics = calculate_metrics(test_actual, test_prediction)

    metadata = {
        "model_version": MODEL_VERSION,
        "business_id": str(product["business_id"]),
        "product_id": str(product["product_id"]),
        "algorithm": selected_algorithm,
        "trained_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "training_data_from": stats["first_date"],
        "training_data_through": stats["last_date"],
        "training_as_of_date": stats["as_of_date"],
        "last_completed_sale_date": stats["last_sale_date"],
        "history_days": stats["calendar_days"],
        "positive_demand_days": stats["positive_demand_days"],
        "evaluation_horizon_days": EVALUATION_HORIZON_DAYS,
        "validation_metrics": validation_scores,
        "selected_test_metrics": test_metrics,
        "baseline_test_metrics": baseline_test_metrics,
        "selected_beats_baseline_on_validation": (
            selected_algorithm != "moving_average_7_day"
        ),
    }
    save_metadata(
        product["business_id"],
        product["product_id"],
        metadata,
        estimator,
    )
    return {
        **result,
        "status": "trained",
        "algorithm": selected_algorithm,
        "validation_metrics": validation_scores,
        "selected_test_metrics": test_metrics,
        "baseline_test_metrics": baseline_test_metrics,
    }


def forecast_product(
    business_id,
    product,
    history,
    horizon_days,
    as_of_date=None,
):
    if horizon_days not in SUPPORTED_HORIZONS:
        raise ValueError("horizon_days must be one of 7, 14, or 30.")

    daily, stats = normalize_history(history, as_of_date)
    base = {
        "product_id": str(product["product_id"]),
        "history": stats,
        "historical": [],
        "forecast": [],
    }
    reasons = history_requirements(stats)
    if daily is None or reasons:
        return {**base, "status": "insufficient_history", "reasons": reasons}

    metadata = load_metadata(business_id, product["product_id"])
    if not metadata:
        return {**base, "status": "model_not_trained"}
    if metadata.get("model_version") != MODEL_VERSION:
        return {**base, "status": "model_version_mismatch"}

    model_path = product_directory(business_id, product["product_id"]) / "model.joblib"
    estimator = None
    if metadata["algorithm"] != "moving_average_7_day":
        if not model_path.exists():
            return {**base, "status": "model_artifact_missing"}
        estimator = joblib.load(model_path)

    values = list(daily.to_numpy(dtype=float))
    last_date = daily.index[-1].date()
    predictions = []
    for offset in range(1, horizon_days + 1):
        forecast_date = last_date + timedelta(days=offset)
        if estimator is None:
            estimate = float(np.mean(values[-7:]))
        else:
            features = pd.DataFrame(
                [feature_values(values, forecast_date)],
                columns=FEATURE_NAMES,
            )
            estimate = float(estimator.predict(features)[0])
        estimate = max(0.0, estimate)
        rounded_estimate = round(estimate, 3)
        predictions.append(
            {"date": forecast_date.isoformat(), "predicted_demand": rounded_estimate}
        )
        values.append(rounded_estimate)

    historical_start = max(0, len(daily) - 90)
    historical = [
        {"date": index.date().isoformat(), "actual_demand": round(float(value), 3)}
        for index, value in daily.iloc[historical_start:].items()
    ]
    return {
        **base,
        "status": "ready",
        "historical": historical,
        "forecast": predictions,
        "forecast_total": round(
            sum(row["predicted_demand"] for row in predictions),
            3,
        ),
        "model": metadata,
        "stale_model": stats["last_sale_date"]
        > metadata.get("last_completed_sale_date", metadata["training_data_through"]),
    }


def run(payload):
    action = payload.get("action")
    if action == "train":
        products = payload.get("products", [])
        histories = payload.get("histories", {})
        results = [
            train_product(
                product,
                histories.get(str(product["product_id"]), []),
                payload.get("as_of_date"),
            )
            for product in products
        ]
        trained = sum(row["status"] == "trained" for row in results)
        return {
            "status": "trained" if trained else "insufficient_history",
            "models_trained": trained,
            "products": results,
        }
    if action == "forecast":
        return forecast_product(
            str(payload["business_id"]),
            payload["product"],
            payload.get("history", []),
            int(payload["horizon_days"]),
            payload.get("as_of_date"),
        )
    if action == "forecast_batch":
        business_id = str(payload["business_id"])
        horizon_days = int(payload["horizon_days"])
        return {
            "products": [
                forecast_product(
                    business_id,
                    product,
                    product.get("history", []),
                    horizon_days,
                    payload.get("as_of_date"),
                )
                for product in payload.get("products", [])
            ]
        }
    raise ValueError("Unsupported forecasting action.")


def main():
    payload = json.load(sys.stdin)
    result = run(payload)
    json.dump(result, sys.stdout, allow_nan=False, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Forecasting pipeline failed: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
