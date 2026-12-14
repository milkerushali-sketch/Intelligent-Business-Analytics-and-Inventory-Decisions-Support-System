import json
import math
import os
import sys
import uuid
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


LEGACY_MODEL_VERSION = "daily-demand-v2-verified-coverage"
MODEL_VERSION = "daily-demand-v3-chronological-evaluation"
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


def normalize_history(records, as_of_date=None, verified_coverage_dates=None):
    frame = pd.DataFrame(records or [])
    if not frame.empty and not {"sale_date", "quantity_sold"}.issubset(frame.columns):
        raise ValueError("History records must include sale_date and quantity_sold.")
    if frame.empty:
        frame = pd.DataFrame(columns=["sale_date", "quantity_sold"])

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
    observed = frame.groupby("sale_date")["quantity_sold"].sum().sort_index()

    coverage_dates = set()
    invalid_coverage_dates = 0
    for value in verified_coverage_dates or []:
        parsed_date = pd.to_datetime(value, errors="coerce", utc=True)
        if pd.isna(parsed_date):
            invalid_coverage_dates += 1
            continue
        coverage_dates.add(parsed_date.tz_convert(None).normalize())

    observed_first = observed.index.min() if not observed.empty else None
    observed_last = observed.index.max() if not observed.empty else None
    latest_verified = max(coverage_dates) if coverage_dates else None
    first_verified = min(coverage_dates) if coverage_dates else None
    latest_verified_sale = max(
        (day for day in observed.index if day in coverage_dates),
        default=None,
    )
    expected_dates = (
        pd.date_range(first_verified, latest_verified, freq="D")
        if coverage_dates
        else pd.DatetimeIndex([])
    )
    coverage_complete = (
        bool(coverage_dates)
        and invalid_coverage_dates == 0
        and invalid_records == 0
        and len(expected_dates) == len(coverage_dates)
    )
    coverage_status = (
        "untracked"
        if not coverage_dates
        else "verified"
        if coverage_complete
        else "incomplete"
    )
    verified_observed = observed[observed.index.isin(coverage_dates)]
    stats = {
        "first_date": (
            first_verified.date().isoformat()
            if coverage_complete
            else observed_first.date().isoformat()
            if observed_first is not None
            else None
        ),
        "last_date": (
            latest_verified.date().isoformat()
            if coverage_complete
            else observed_last.date().isoformat()
            if observed_last is not None
            else None
        ),
        "last_sale_date": (
            observed_last.date().isoformat()
            if observed_last is not None
            else None
        ),
        "last_verified_sale_date": (
            latest_verified_sale.date().isoformat()
            if latest_verified_sale is not None
            else None
        ),
        "as_of_date": (
            latest_verified.date().isoformat()
            if coverage_complete
            else as_of_date
        ),
        "latest_verified_date": (
            latest_verified.date().isoformat()
            if latest_verified is not None
            else None
        ),
        "coverage_status": coverage_status,
        "calendar_days": int(len(coverage_dates)),
        "verified_calendar_days": int(len(coverage_dates)),
        "observed_sale_days": int(len(observed)),
        "positive_demand_days": int((verified_observed > 0).sum()),
        "unverified_sale_days": int(
            len(observed.index.difference(coverage_dates))
        ),
        "uncovered_sales_after_latest_verified": int(
            sum(day > latest_verified for day in observed.index)
            if latest_verified is not None
            else 0
        ),
        "valid_records": int(len(frame)),
        "invalid_records": invalid_records,
        "invalid_coverage_dates": invalid_coverage_dates,
    }

    if not coverage_complete:
        return None, stats

    daily = observed.reindex(expected_dates, fill_value=0.0).astype(float)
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
    actual = np.asarray(actual, dtype=float)
    predicted = np.maximum(0, np.asarray(predicted, dtype=float))
    if (
        actual.ndim != 1
        or predicted.ndim != 1
        or actual.size == 0
        or actual.shape != predicted.shape
        or not np.isfinite(actual).all()
        or not np.isfinite(predicted).all()
        or (actual < 0).any()
    ):
        raise ValueError("Evaluation observations must be finite, non-negative, and aligned.")

    nonzero_actual = actual != 0
    symmetric_denominator = np.abs(actual) + np.abs(predicted)
    symmetric_percentage_errors = np.divide(
        2 * np.abs(actual - predicted),
        symmetric_denominator,
        out=np.zeros_like(actual),
        where=symmetric_denominator > 0,
    )
    actual_variance = float(np.sum((actual - np.mean(actual)) ** 2))
    r_squared = (
        float(
            1
            - np.sum((actual - predicted) ** 2) / actual_variance
        )
        if actual.size >= 2 and actual_variance > 0
        else None
    )
    mape = (
        float(
            np.mean(
                np.abs(
                    (actual[nonzero_actual] - predicted[nonzero_actual])
                    / actual[nonzero_actual]
                )
            ) * 100
        )
        if nonzero_actual.any()
        else None
    )
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "mape": mape,
        "mape_observations": int(nonzero_actual.sum()),
        "smape": float(np.mean(symmetric_percentage_errors) * 100),
        "r2": r_squared,
        "observations": int(actual.size),
    }


def history_requirements(stats):
    reasons = []
    if stats.get("coverage_status") != "verified":
        reasons.append(
            "Daily sales coverage is not verified; missing dates cannot be used as zero demand."
        )
    if stats.get("invalid_records", 0) > 0:
        reasons.append(
            "Invalid sales observations must be corrected before training."
        )
    if stats.get("uncovered_sales_after_latest_verified", 0) > 0:
        reasons.append(
            "Completed sales exist after the latest verified coverage date; reconcile coverage before training."
        )
    if stats["calendar_days"] < MIN_HISTORY_DAYS:
        reasons.append(
            f"At least {MIN_HISTORY_DAYS} verified calendar days are required."
        )
    if stats["positive_demand_days"] < MIN_POSITIVE_DEMAND_DAYS:
        reasons.append(
            f"At least {MIN_POSITIVE_DEMAND_DAYS} verified days with positive demand are required."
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


def chronological_split(
    target_indices,
    validation_size=EVALUATION_HORIZON_DAYS,
    test_size=EVALUATION_HORIZON_DAYS,
    min_train_samples=MIN_TRAIN_SAMPLES,
):
    train_end = len(target_indices) - validation_size - test_size
    if train_end < min_train_samples:
        return None
    validation_end = train_end + validation_size
    return {
        "train": target_indices[:train_end],
        "validation": target_indices[train_end:validation_end],
        "test": target_indices[validation_end:],
    }


def train_product(
    product,
    history,
    as_of_date=None,
    verified_coverage_dates=None,
    coverage_source="business",
):
    daily, stats = normalize_history(
        history,
        as_of_date,
        verified_coverage_dates,
    )
    result = {
        "product_id": str(product["product_id"]),
        "product_name": product.get("product_name"),
        "history": stats,
    }
    reasons = history_requirements(stats)
    if daily is None or reasons:
        status = (
            "incomplete_data_coverage"
            if (
                stats["coverage_status"] != "verified"
                or stats["uncovered_sales_after_latest_verified"] > 0
            )
            else "insufficient_history"
        )
        return {**result, "status": status, "reasons": reasons}

    features, targets, target_indices = build_feature_frame(daily)
    split = chronological_split(target_indices)
    if split is None:
        reasons.append(
            f"At least {MIN_TRAIN_SAMPLES} chronological training samples are required."
        )
        return {**result, "status": "insufficient_history", "reasons": reasons}

    train_end = len(split["train"])
    validation_end = train_end + len(split["validation"])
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

    test_comparisons = [{
        "algorithm": "moving_average_7_day",
        "selected": selected_algorithm == "moving_average_7_day",
        "metrics": baseline_test_metrics,
    }]
    selected_estimator = None
    selected_test_prediction = baseline_test_prediction
    for name, candidate in fitted_candidates.items():
        candidate.fit(features.iloc[:validation_end], targets[:validation_end])
        candidate_test_prediction = np.maximum(
            0,
            candidate.predict(features.iloc[validation_end:]),
        )
        candidate_metrics = calculate_metrics(
            test_actual,
            candidate_test_prediction,
        )
        test_comparisons.append({
            "algorithm": name,
            "selected": name == selected_algorithm,
            "metrics": candidate_metrics,
        })
        if name == selected_algorithm:
            selected_estimator = candidate
            selected_test_prediction = candidate_test_prediction

    estimator = (
        selected_estimator
        if selected_algorithm != "moving_average_7_day"
        else None
    )
    test_metrics = next(
        comparison["metrics"]
        for comparison in test_comparisons
        if comparison["algorithm"] == selected_algorithm
    )
    test_predictions = [
        {
            "date": daily.index[index].date().isoformat(),
            "actual_demand": float(actual),
            "predicted_demand": float(predicted),
        }
        for index, actual, predicted in zip(
            test_indices,
            test_actual,
            selected_test_prediction,
        )
    ]

    metadata = {
        "model_version": MODEL_VERSION,
        "training_run_id": str(uuid.uuid4()),
        "business_id": str(product["business_id"]),
        "product_id": str(product["product_id"]),
        "algorithm": selected_algorithm,
        "coverage_status": stats["coverage_status"],
        "coverage_source": coverage_source,
        "verified_coverage_from": stats["first_date"],
        "latest_verified_coverage_date": stats["latest_verified_date"],
        "trained_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "training_data_from": daily.index[
            target_indices[0]
        ].date().isoformat(),
        "training_data_through": daily.index[
            target_indices[train_end - 1]
        ].date().isoformat(),
        "training_observations": len(split["train"]),
        "validation_data_from": daily.index[
            target_indices[train_end]
        ].date().isoformat(),
        "validation_data_through": daily.index[
            target_indices[validation_end - 1]
        ].date().isoformat(),
        "validation_observations": len(split["validation"]),
        "model_fit_data_through": daily.index[
            target_indices[validation_end - 1]
        ].date().isoformat(),
        "model_fit_observations": validation_end,
        "evaluation_test_from": daily.index[test_indices[0]].date().isoformat(),
        "evaluation_test_through": daily.index[test_indices[-1]].date().isoformat(),
        "evaluation_method": "chronological_rolling_one_day_ahead",
        "evaluation_horizon_days": len(test_indices),
        "test_observations": len(test_indices),
        "training_as_of_date": stats["as_of_date"],
        "last_completed_sale_date": stats["last_verified_sale_date"],
        "history_days": stats["calendar_days"],
        "positive_demand_days": stats["positive_demand_days"],
        "validation_metrics": validation_scores,
        "selected_test_metrics": test_metrics,
        "baseline_test_metrics": baseline_test_metrics,
        "model_comparison": test_comparisons,
        "selected_test_predictions": test_predictions,
        "model_selection_metric": "validation_mae",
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
        "model_comparison": test_comparisons,
        "selected_test_predictions": test_predictions,
        "training_observations": len(split["train"]),
        "validation_observations": len(split["validation"]),
        "model_fit_observations": validation_end,
        "test_observations": len(test_indices),
    }


def forecast_product(
    business_id,
    product,
    history,
    horizon_days,
    as_of_date=None,
    verified_coverage_dates=None,
):
    if horizon_days not in SUPPORTED_HORIZONS:
        raise ValueError("horizon_days must be one of 7, 14, or 30.")

    daily, stats = normalize_history(
        history,
        as_of_date,
        verified_coverage_dates,
    )
    base = {
        "product_id": str(product["product_id"]),
        "coverage_status": stats["coverage_status"],
        "latest_verified_coverage_date": stats["latest_verified_date"],
        "history": stats,
        "historical": [],
        "forecast": [],
    }
    reasons = history_requirements(stats)
    if daily is None or reasons:
        status = (
            "incomplete_data_coverage"
            if (
                stats["coverage_status"] != "verified"
                or stats["uncovered_sales_after_latest_verified"] > 0
            )
            else "insufficient_history"
        )
        return {**base, "status": status, "reasons": reasons}

    metadata = load_metadata(business_id, product["product_id"])
    if not metadata:
        return {**base, "status": "model_not_trained"}
    if (
        metadata.get("coverage_status") != "verified"
        or metadata.get("business_id") != str(business_id)
        or metadata.get("product_id") != str(product["product_id"])
    ):
        return {**base, "status": "unvalidated_model"}
    if metadata.get("model_version") not in {
        LEGACY_MODEL_VERSION,
        MODEL_VERSION,
    }:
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
                payload.get("verified_coverage_dates"),
                payload.get("coverage_source", "business"),
            )
            for product in products
        ]
        trained = sum(row["status"] == "trained" for row in results)
        return {
            "status": "trained" if trained else (
                "incomplete_data_coverage"
                if any(
                    row["status"] == "incomplete_data_coverage"
                    for row in results
                )
                else "insufficient_history"
            ),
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
            payload.get("verified_coverage_dates"),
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
                    payload.get("verified_coverage_dates"),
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
