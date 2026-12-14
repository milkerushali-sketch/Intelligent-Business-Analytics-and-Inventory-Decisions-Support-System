import json
import unittest
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
import forecast_model


def date_range(start, days):
    first = date.fromisoformat(start)
    return [(first + timedelta(days=offset)).isoformat() for offset in range(days)]


def sales_for(dates, positive_dates=None):
    positive = set(positive_dates or [])
    return [
        {"sale_date": day, "quantity_sold": 2 if day in positive else 1}
        for day in dates
        if day in positive
    ]


class ForecastModelTests(unittest.TestCase):
    def test_missing_sales_dates_are_not_zero_filled_without_coverage(self):
        daily, stats = forecast_model.normalize_history(
            [
                {"sale_date": "2026-01-01", "quantity_sold": 2},
                {"sale_date": "2026-01-03", "quantity_sold": 4},
            ]
        )

        self.assertIsNone(daily)
        self.assertEqual(stats["coverage_status"], "untracked")
        self.assertEqual(stats["observed_sale_days"], 2)
        self.assertEqual(stats["verified_calendar_days"], 0)
        self.assertIsNone(stats["latest_verified_date"])

    def test_incomplete_coverage_does_not_create_zero_demand(self):
        daily, stats = forecast_model.normalize_history(
            [
                {"sale_date": "2026-01-01", "quantity_sold": 2},
                {"sale_date": "2026-01-03", "quantity_sold": 4},
            ],
            verified_coverage_dates=["2026-01-01", "2026-01-03"],
        )

        self.assertIsNone(daily)
        self.assertEqual(stats["coverage_status"], "incomplete")
        self.assertEqual(stats["verified_calendar_days"], 2)

    def test_verified_zero_sales_day_is_explicitly_zero(self):
        daily, stats = forecast_model.normalize_history(
            [
                {"sale_date": "2026-01-01", "quantity_sold": 2},
                {"sale_date": "2026-01-03", "quantity_sold": 4},
            ],
            verified_coverage_dates=[
                "2026-01-01",
                "2026-01-02",
                "2026-01-03",
            ],
        )

        self.assertEqual(stats["coverage_status"], "verified")
        self.assertEqual(float(daily.loc["2026-01-02"]), 0.0)
        self.assertEqual(float(daily.loc["2026-01-01"]), 2.0)
        self.assertEqual(float(daily.loc["2026-01-03"]), 4.0)

    def test_duplicate_sales_aggregate_and_invalid_rows_block_evaluation(self):
        dates = date_range("2026-01-01", 3)
        history = [
            {"sale_date": dates[0], "quantity_sold": 2},
            {"sale_date": dates[0], "quantity_sold": 3},
            {"sale_date": dates[1], "quantity_sold": -1},
        ]

        daily, stats = forecast_model.normalize_history(
            history,
            verified_coverage_dates=dates,
        )

        self.assertIsNone(daily)
        self.assertEqual(stats["invalid_records"], 1)
        self.assertEqual(stats["coverage_status"], "incomplete")

    def test_history_requirements_count_verified_observations_only(self):
        coverage = date_range("2026-01-01", 56)
        positive_days = coverage[:8]
        history = sales_for(coverage, positive_days)
        daily, stats = forecast_model.normalize_history(
            history,
            verified_coverage_dates=coverage,
        )

        self.assertEqual(stats["verified_calendar_days"], 56)
        self.assertEqual(stats["positive_demand_days"], 8)
        self.assertEqual(forecast_model.history_requirements(stats), [])

        _, incomplete_stats = forecast_model.normalize_history(
            history,
            verified_coverage_dates=coverage[:30] + coverage[31:],
        )
        self.assertEqual(incomplete_stats["coverage_status"], "incomplete")
        self.assertIsNone(
            forecast_model.normalize_history(
                history,
                verified_coverage_dates=coverage[:30] + coverage[31:],
            )[0]
        )
        self.assertIsNotNone(daily)

    def test_seven_positive_days_do_not_meet_the_eight_day_threshold(self):
        coverage = date_range("2026-01-01", 56)
        history = sales_for(coverage, coverage[:7])
        _, stats = forecast_model.normalize_history(
            history,
            verified_coverage_dates=coverage,
        )

        self.assertIn(
            "At least 8 verified days with positive demand are required.",
            forecast_model.history_requirements(stats),
        )

    def test_long_unverified_history_is_not_training_eligible(self):
        dates = date_range("2026-01-01", 120)
        product = {"business_id": "10", "product_id": "1", "product_name": "Test"}

        with TemporaryDirectory() as artifacts:
            with patch.object(forecast_model, "artifact_root", return_value=Path(artifacts)):
                result = forecast_model.train_product(
                    product,
                    sales_for(dates, dates[:20]),
                    as_of_date=dates[-1],
                )
            self.assertEqual(list(Path(artifacts).iterdir()), [])

        self.assertEqual(result["status"], "incomplete_data_coverage")
        self.assertEqual(result["history"]["calendar_days"], 0)
        self.assertTrue(result["reasons"])

    def test_sale_after_latest_coverage_blocks_forecast_and_training(self):
        coverage = date_range("2026-01-01", 56)
        history = sales_for(coverage, coverage[:8]) + [
            {"sale_date": "2026-02-26", "quantity_sold": 3}
        ]
        product = {"business_id": "10", "product_id": "1", "product_name": "Test"}
        result = forecast_model.train_product(
            product,
            history,
            verified_coverage_dates=coverage,
        )

        self.assertEqual(result["status"], "incomplete_data_coverage")
        self.assertEqual(result["history"]["latest_verified_date"], coverage[-1])
        self.assertEqual(
            result["history"]["uncovered_sales_after_latest_verified"],
            1,
        )

    def test_chronological_split_keeps_validation_and_test_after_training(self):
        target_indices = list(range(7, 63))
        split = forecast_model.chronological_split(target_indices)

        self.assertIsNotNone(split)
        self.assertLess(max(split["train"]), min(split["validation"]))
        self.assertLess(max(split["validation"]), min(split["test"]))
        self.assertEqual(len(split["test"]), 7)

    def test_mape_excludes_zero_actuals_and_is_unavailable_for_all_zero_holdout(self):
        metrics = forecast_model.calculate_metrics([0, 2, 4], [100, 1, 2])
        self.assertEqual(metrics["mape"], 50.0)
        self.assertEqual(metrics["mape_observations"], 2)
        self.assertAlmostEqual(metrics["smape"], 111.1111111111)
        self.assertAlmostEqual(metrics["r2"], -1249.625)
        self.assertEqual(metrics["observations"], 3)

        zero_metrics = forecast_model.calculate_metrics([0, 0], [1, 2])
        self.assertIsNone(zero_metrics["mape"])
        self.assertEqual(zero_metrics["mape_observations"], 0)
        self.assertEqual(zero_metrics["smape"], 200.0)
        self.assertIsNone(zero_metrics["r2"])

    def test_metrics_match_independent_calculation_and_constant_r2_is_undefined(self):
        actual = np.array([3.0, 0.0, 5.0, 2.0])
        predicted = np.array([2.0, 1.0, 4.0, 4.0])
        metrics = forecast_model.calculate_metrics(actual, predicted)
        errors = np.abs(actual - predicted)
        expected_mae = float(np.mean(errors))
        expected_rmse = float(np.sqrt(np.mean((actual - predicted) ** 2)))
        nonzero = actual != 0
        expected_mape = float(
            np.mean(errors[nonzero] / np.abs(actual[nonzero])) * 100
        )
        expected_smape = float(
            np.mean(
                np.divide(
                    2 * errors,
                    np.abs(actual) + np.abs(predicted),
                    out=np.zeros_like(actual),
                    where=(np.abs(actual) + np.abs(predicted)) > 0,
                )
            ) * 100
        )
        expected_r2 = float(
            1 - np.sum((actual - predicted) ** 2)
            / np.sum((actual - np.mean(actual)) ** 2)
        )

        self.assertAlmostEqual(metrics["mae"], expected_mae)
        self.assertAlmostEqual(metrics["rmse"], expected_rmse)
        self.assertAlmostEqual(metrics["mape"], expected_mape)
        self.assertAlmostEqual(metrics["smape"], expected_smape)
        self.assertAlmostEqual(metrics["r2"], expected_r2)
        self.assertIsNone(
            forecast_model.calculate_metrics([2, 2, 2], [1, 2, 3])["r2"]
        )

    def test_training_saves_chronological_holdout_predictions_and_comparisons(self):
        dates = date_range("2026-01-01", 120)
        product = {
            "business_id": "10",
            "product_id": "1",
            "product_name": "Test",
        }

        with TemporaryDirectory() as artifacts:
            with patch.object(forecast_model, "artifact_root", return_value=Path(artifacts)):
                result = forecast_model.train_product(
                    product,
                    sales_for(dates, dates[:30]),
                    verified_coverage_dates=dates,
                    as_of_date=dates[-1],
                )
                metadata_path = (
                    Path(artifacts) / "10" / "1" / "metadata.json"
                )
                metadata = json.loads(metadata_path.read_text(encoding="utf-8"))

        predictions = metadata["selected_test_predictions"]
        self.assertEqual(result["status"], "trained")
        self.assertEqual(len(predictions), 7)
        self.assertEqual(metadata["test_observations"], 7)
        self.assertEqual(metadata["training_observations"], 99)
        self.assertEqual(metadata["validation_observations"], 7)
        self.assertEqual(metadata["model_fit_observations"], 106)
        self.assertLess(
            metadata["training_data_through"],
            metadata["validation_data_from"],
        )
        self.assertLess(
            metadata["model_fit_data_through"],
            metadata["evaluation_test_from"],
        )
        self.assertEqual(
            [point["date"] for point in predictions],
            dates[-7:],
        )
        self.assertEqual(
            {row["metrics"]["observations"] for row in metadata["model_comparison"]},
            {7},
        )
        self.assertEqual(
            sum(row["selected"] for row in metadata["model_comparison"]),
            1,
        )

    def test_model_training_failure_does_not_save_evaluation_artifacts(self):
        dates = date_range("2026-01-01", 120)
        product = {"business_id": "10", "product_id": "1", "product_name": "Test"}

        with TemporaryDirectory() as artifacts:
            with (
                patch.object(forecast_model, "artifact_root", return_value=Path(artifacts)),
                patch.object(
                    forecast_model.RandomForestRegressor,
                    "fit",
                    side_effect=RuntimeError("test model failure"),
                ),
            ):
                with self.assertRaisesRegex(RuntimeError, "test model failure"):
                    forecast_model.train_product(
                        product,
                        sales_for(dates, dates[:30]),
                        verified_coverage_dates=dates,
                        as_of_date=dates[-1],
                    )

            self.assertEqual(list(Path(artifacts).iterdir()), [])

    def test_forecast_does_not_return_predictions_without_coverage(self):
        dates = date_range("2026-01-01", 90)
        result = forecast_model.forecast_product(
            "10",
            {"product_id": "1"},
            sales_for(dates, dates[:12]),
            7,
            as_of_date=dates[-1],
        )

        self.assertEqual(result["status"], "incomplete_data_coverage")
        self.assertEqual(result["forecast"], [])

    def test_missing_model_is_distinct_from_training_readiness(self):
        dates = date_range("2026-01-01", 56)
        with TemporaryDirectory() as artifacts:
            with patch.object(forecast_model, "artifact_root", return_value=Path(artifacts)):
                result = forecast_model.forecast_product(
                    "10",
                    {"product_id": "missing"},
                    sales_for(dates, dates[:8]),
                    7,
                    verified_coverage_dates=dates,
                )

        self.assertEqual(result["status"], "model_not_trained")
        self.assertEqual(result["forecast"], [])

    def test_verified_legacy_model_artifact_remains_forecastable(self):
        dates = date_range("2026-01-01", 56)
        product = {"product_id": "1"}
        legacy_metadata = {
            "model_version": forecast_model.LEGACY_MODEL_VERSION,
            "training_run_id": "legacy-run",
            "business_id": "10",
            "product_id": "1",
            "coverage_status": "verified",
            "algorithm": "moving_average_7_day",
            "training_data_through": dates[-8],
        }

        with TemporaryDirectory() as artifacts:
            with patch.object(forecast_model, "artifact_root", return_value=Path(artifacts)):
                forecast_model.save_metadata("10", "1", legacy_metadata)
                result = forecast_model.forecast_product(
                    "10",
                    product,
                    sales_for(dates, dates[:12]),
                    7,
                    as_of_date=dates[-1],
                    verified_coverage_dates=dates,
                )

        self.assertEqual(result["status"], "ready")
        self.assertEqual(len(result["forecast"]), 7)


if __name__ == "__main__":
    unittest.main()
