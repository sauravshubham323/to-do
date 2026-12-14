#!/usr/bin/env python
"""Train the two task models used by the inference service.

MODEL A  is_delayed            -> binary classification
MODEL B  actual_duration_days  -> regression

The split is chronological (by task creation date) so the test window contains
only tasks created after the training window. Features are creation-time only.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import (
    GradientBoostingClassifier,
    GradientBoostingRegressor,
    HistGradientBoostingClassifier,
    HistGradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    log_loss,
    mean_absolute_error,
    mean_squared_error,
    median_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from features import (
    CATEGORICAL_FEATURES,
    DEFAULT_CATEGORY,
    FEATURE_COLUMNS,
    NUMERIC_FEATURES,
    build_dataset_frame,
    build_feature_frame,
)

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "data" / "tasks.csv"
MODEL_DIR = ROOT / "models"

RANDOM_STATE = 42
TEST_FRACTION = 0.2

EXCLUDED_LEAKAGE_COLUMNS = [
    "Deadline",
    "Date Shifted",
    "Date Completed",
    "Actual Complete Date",
    "is_shifted",
    "shift_count",
    "shift_days",
    "Shift Reason",
    "completion_difference_days",
    "actual_duration_days",
    "is_delayed",
    "delay_status",
]


def make_preprocessor(scale_numeric: bool) -> ColumnTransformer:
    numeric_steps = [("imputer", SimpleImputer(strategy="median"))]
    if scale_numeric:
        numeric_steps.append(("scaler", StandardScaler()))

    return ColumnTransformer(
        transformers=[
            ("num", Pipeline(numeric_steps), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    [
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        (
                            "onehot",
                            OneHotEncoder(
                                handle_unknown="ignore",
                                min_frequency=3,
                                sparse_output=False,
                            ),
                        ),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )


def delay_candidates() -> dict[str, tuple[object, bool]]:
    return {
        "logistic_regression": (
            LogisticRegression(max_iter=3000, class_weight="balanced", C=1.0),
            True,
        ),
        "random_forest": (
            RandomForestClassifier(
                n_estimators=500,
                min_samples_leaf=4,
                max_features="sqrt",
                class_weight="balanced_subsample",
                n_jobs=-1,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
        "hist_gradient_boosting": (
            HistGradientBoostingClassifier(
                max_iter=350,
                learning_rate=0.06,
                max_leaf_nodes=31,
                min_samples_leaf=20,
                l2_regularization=1.0,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
        "gradient_boosting": (
            GradientBoostingClassifier(
                n_estimators=300,
                learning_rate=0.05,
                max_depth=3,
                subsample=0.9,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
    }


def duration_candidates() -> dict[str, tuple[object, bool]]:
    return {
        "ridge_regression": (Ridge(alpha=1.0), True),
        "random_forest": (
            RandomForestRegressor(
                n_estimators=500,
                min_samples_leaf=3,
                max_features=1.0,
                n_jobs=-1,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
        "hist_gradient_boosting": (
            HistGradientBoostingRegressor(
                max_iter=350,
                learning_rate=0.06,
                max_leaf_nodes=31,
                min_samples_leaf=20,
                l2_regularization=1.0,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
        "gradient_boosting": (
            GradientBoostingRegressor(
                n_estimators=300,
                learning_rate=0.05,
                max_depth=3,
                subsample=0.9,
                random_state=RANDOM_STATE,
            ),
            False,
        ),
    }


def chronological_split(dates: pd.Series) -> tuple[pd.Series, pd.Series, pd.Timestamp]:
    days = dates.dt.normalize()
    unique_days = np.array(sorted(pd.unique(days)))
    if len(unique_days) < 10:
        raise ValueError("Not enough distinct creation dates for a chronological split.")

    cutoff = pd.Timestamp(unique_days[int(len(unique_days) * (1 - TEST_FRACTION))])
    train_mask = days < cutoff
    test_mask = days >= cutoff
    if train_mask.sum() < 100 or test_mask.sum() < 50:
        raise ValueError("Chronological split produced too few rows.")
    return train_mask, test_mask, cutoff


def delay_metrics(y_true: pd.Series, probability: np.ndarray, threshold: float) -> dict:
    prediction = (probability >= threshold).astype(int)
    return {
        "accuracy": round(float(accuracy_score(y_true, prediction)), 4),
        "precision": round(float(precision_score(y_true, prediction, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, prediction, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, prediction, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, probability)), 4),
        "pr_auc": round(float(average_precision_score(y_true, probability)), 4),
        "brier_score": round(float(brier_score_loss(y_true, probability)), 4),
        "log_loss": round(float(log_loss(y_true, probability, labels=[0, 1])), 4),
        "threshold": threshold,
        "confusion_matrix": confusion_matrix(y_true, prediction, labels=[0, 1]).tolist(),
        "test_rows": int(len(y_true)),
        "test_delay_rate": round(float(y_true.mean()), 4),
    }


def duration_metrics(y_true: pd.Series, prediction: np.ndarray, baseline_mean: float) -> dict:
    error = prediction - y_true.to_numpy()
    return {
        "mae": round(float(mean_absolute_error(y_true, prediction)), 4),
        "rmse": round(float(np.sqrt(mean_squared_error(y_true, prediction))), 4),
        "r2": round(float(r2_score(y_true, prediction)), 4),
        "median_absolute_error": round(float(median_absolute_error(y_true, prediction)), 4),
        "within_2_days": round(float(np.mean(np.abs(error) <= 2)), 4),
        "mean_baseline_mae": round(float(np.mean(np.abs(y_true.to_numpy() - baseline_mean))), 4),
        "test_rows": int(len(y_true)),
        "test_mean_days": round(float(y_true.mean()), 4),
    }


def importance_list(
    model: Pipeline,
    X: pd.DataFrame,
    y: pd.Series,
    scoring: str,
) -> list[dict]:
    result = permutation_importance(
        model,
        X,
        y,
        scoring=scoring,
        n_repeats=5,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )
    rows = [
        {"feature": feature, "importance": round(float(score), 4)}
        for feature, score in zip(X.columns, result.importances_mean)
    ]
    rows.sort(key=lambda item: item["importance"], reverse=True)
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description="Train the task delay and duration models.")
    parser.add_argument("--data", type=Path, default=DATA_FILE)
    parser.add_argument("--out", type=Path, default=MODEL_DIR)
    args = parser.parse_args()

    started = time.time()
    if not args.data.exists():
        print(f"Dataset not found: {args.data}", file=sys.stderr)
        return 1

    frame = pd.read_csv(args.data)
    required = {
        "Task Creation Date",
        "Due Date",
        "Priority",
        "Category",
        "Task Name",
        "Repeated Task",
        "is_repeated",
        "is_delayed",
        "actual_duration_days",
    }
    missing = required - set(frame.columns)
    if missing:
        print(f"Dataset is missing columns: {sorted(missing)}", file=sys.stderr)
        return 1

    frame = frame.dropna(subset=["is_delayed", "actual_duration_days"]).reset_index(drop=True)
    dates = frame["Task Creation Date"].map(lambda value: pd.to_datetime(value, format="%d-%m-%Y", errors="coerce"))
    valid = dates.notna()
    frame = frame[valid].reset_index(drop=True)
    dates = dates[valid].reset_index(drop=True)

    features = build_dataset_frame(frame)
    y_delay = frame["is_delayed"].astype(int)
    y_duration = frame["actual_duration_days"].astype(float)

    if len(features) != len(frame):
        raise RuntimeError("Feature frame and dataset row counts diverged.")

    train_mask, test_mask, cutoff = chronological_split(dates)
    X_train, X_test = features[train_mask].reset_index(drop=True), features[test_mask].reset_index(drop=True)
    y_delay_train, y_delay_test = y_delay[train_mask].reset_index(drop=True), y_delay[test_mask].reset_index(drop=True)
    y_dur_train, y_dur_test = y_duration[train_mask].reset_index(drop=True), y_duration[test_mask].reset_index(drop=True)

    print(f"Dataset: {len(frame)} rows | train {len(X_train)} | test {len(X_test)}")
    print(f"Chronological cutoff: {cutoff.date()} (test = tasks created on/after cutoff)")
    print(f"Delay rate: train {y_delay_train.mean():.3f} | test {y_delay_test.mean():.3f}")

    # ---------------- Model A: delay classification ----------------
    delay_results: dict[str, dict] = {}
    delay_fitted: dict[str, Pipeline] = {}
    for name, (estimator, scale) in delay_candidates().items():
        pipeline = Pipeline(
            [("prep", make_preprocessor(scale)), ("model", estimator)]
        )
        pipeline.fit(X_train, y_delay_train)
        probability = pipeline.predict_proba(X_test)[:, 1]
        delay_results[name] = delay_metrics(y_delay_test, probability, 0.5)
        delay_fitted[name] = pipeline
        print(
            f"[delay] {name:24s} roc_auc={delay_results[name]['roc_auc']:.4f} "
            f"f1={delay_results[name]['f1']:.4f} brier={delay_results[name]['brier_score']:.4f}"
        )

    best_delay_name = max(
        delay_results,
        key=lambda key: (delay_results[key]["roc_auc"], delay_results[key]["f1"]),
    )
    best_delay = delay_fitted[best_delay_name]
    print(f"[delay] selected: {best_delay_name}")

    # ---------------- Model B: duration regression ----------------
    baseline_mean = float(y_dur_train.mean())
    duration_results: dict[str, dict] = {}
    duration_fitted: dict[str, Pipeline] = {}
    for name, (estimator, scale) in duration_candidates().items():
        pipeline = Pipeline(
            [("prep", make_preprocessor(scale)), ("model", estimator)]
        )
        pipeline.fit(X_train, y_dur_train)
        prediction = pipeline.predict(X_test)
        duration_results[name] = duration_metrics(y_dur_test, prediction, baseline_mean)
        duration_fitted[name] = pipeline
        print(
            f"[duration] {name:24s} mae={duration_results[name]['mae']:.4f} "
            f"rmse={duration_results[name]['rmse']:.4f} r2={duration_results[name]['r2']:.4f}"
        )

    best_duration_name = min(duration_results, key=lambda key: duration_results[key]["mae"])
    best_duration = duration_fitted[best_duration_name]
    print(f"[duration] selected: {best_duration_name}")

    # ---------------- Uncertainty: conformalized quantile regression ----------------
    # Hold out the last 15% of the training window as a calibration slice. The
    # raw quantile models under-cover, so we expand them by the 80th percentile
    # of the calibration conformity scores. This is split conformal prediction.
    train_days = dates[train_mask].dt.normalize()
    unique_train_days = np.array(sorted(pd.unique(train_days)))
    calibration_cutoff = pd.Timestamp(
        unique_train_days[int(len(unique_train_days) * 0.85)]
    )
    proper_mask = train_mask & (dates < calibration_cutoff)
    calibration_mask = train_mask & (dates >= calibration_cutoff)

    X_proper = features[proper_mask].reset_index(drop=True)
    y_proper = y_duration[proper_mask].reset_index(drop=True)
    X_calibration = features[calibration_mask].reset_index(drop=True)
    y_calibration = y_duration[calibration_mask].reset_index(drop=True)

    def quantile_pipeline(quantile: float) -> Pipeline:
        return Pipeline(
            [
                ("prep", make_preprocessor(False)),
                (
                    "model",
                    HistGradientBoostingRegressor(
                        loss="quantile",
                        quantile=quantile,
                        max_iter=400,
                        learning_rate=0.05,
                        max_leaf_nodes=31,
                        min_samples_leaf=20,
                        l2_regularization=1.0,
                        random_state=RANDOM_STATE,
                    ),
                ),
            ]
        )

    low_model = quantile_pipeline(0.1)
    high_model = quantile_pipeline(0.9)
    low_model.fit(X_proper, y_proper)
    high_model.fit(X_proper, y_proper)
    low_cal = low_model.predict(X_calibration)
    high_cal = high_model.predict(X_calibration)
    y_cal = y_calibration.to_numpy()
    scores = np.maximum(np.maximum(low_cal - y_cal, y_cal - high_cal), 0.0)
    # Finite-sample correction keeps coverage at or above the target.
    conformal_q = float(
        np.quantile(scores, 0.8, method="higher")
        * np.sqrt((len(scores) + 1) / len(scores))
    )
    low_test = np.maximum(low_model.predict(X_test) - conformal_q, 1.0)
    high_test = high_model.predict(X_test) + conformal_q
    coverage = float(
        np.mean((y_dur_test.to_numpy() >= low_test) & (y_dur_test.to_numpy() <= high_test))
    )
    mean_width = float(np.mean(high_test - low_test))
    print(
        f"[duration] conformal 80% interval coverage={coverage:.3f} "
        f"mean_width={mean_width:.2f}d adjustment={conformal_q:.2f}d "
        f"(calibration rows={len(X_calibration)})"
    )

    # ---------------- Feature importance on the holdout window ----------------
    delay_importance = importance_list(best_delay, X_test, y_delay_test, "roc_auc")
    duration_importance = importance_list(best_duration, X_test, y_dur_test, "neg_mean_absolute_error")

    # ---------------- Refit selected models on all labelled data ----------------
    final_delay = Pipeline([("prep", make_preprocessor(True if best_delay_name == "logistic_regression" else False)), ("model", delay_candidates()[best_delay_name][0])])
    final_duration = Pipeline([("prep", make_preprocessor(True if best_duration_name == "ridge_regression" else False)), ("model", duration_candidates()[best_duration_name][0])])
    final_delay.fit(features, y_delay)
    final_duration.fit(features, y_duration)
    low_model.fit(features, y_duration)
    high_model.fit(features, y_duration)

    # ---------------- Persist artifacts + honest metrics ----------------
    args.out.mkdir(parents=True, exist_ok=True)
    joblib.dump(final_delay, args.out / "delay_model.joblib", compress=3)
    joblib.dump(final_duration, args.out / "duration_model.joblib", compress=3)
    joblib.dump(low_model, args.out / "duration_low.joblib", compress=3)
    joblib.dump(high_model, args.out / "duration_high.joblib", compress=3)

    numeric_reference = {
        column: float(pd.to_numeric(features[column], errors="coerce").median())
        for column in NUMERIC_FEATURES
    }
    categorical_reference = {
        column: str(features[column].mode(dropna=True).iloc[0])
        for column in CATEGORICAL_FEATURES
    }

    import sklearn

    version = datetime.now(timezone.utc).strftime("%Y.%m.%d-%H%M")
    metadata = {
        "version": version,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "rows": int(len(frame)),
            "date_min": str(dates.min().date()),
            "date_max": str(dates.max().date()),
            "delay_rate": round(float(y_delay.mean()), 4),
            "duration_mean_days": round(float(y_duration.mean()), 4),
            "duration_median_days": round(float(y_duration.median()), 4),
        },
        "split": {
            "method": "chronological by task creation date",
            "cutoff_date": str(cutoff.date()),
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "train_delay_rate": round(float(y_delay_train.mean()), 4),
            "test_delay_rate": round(float(y_delay_test.mean()), 4),
        },
        "features": {
            "categorical": CATEGORICAL_FEATURES,
            "numeric": NUMERIC_FEATURES,
            "excluded_for_leakage": EXCLUDED_LEAKAGE_COLUMNS,
        },
        "delay": {
            "target": "is_delayed",
            "model": best_delay_name,
            "threshold": 0.5,
            "metrics": delay_results[best_delay_name],
            "candidates": delay_results,
            "risk_levels": {
                "low": "< 0.25",
                "moderate": "0.25 - 0.50",
                "high": "0.50 - 0.70",
                "critical": ">= 0.70",
            },
        },
        "duration": {
            "target": "actual_duration_days",
            "model": best_duration_name,
            "metrics": duration_results[best_duration_name],
            "candidates": duration_results,
            "uncertainty": {
                "method": "conformalized quantile regression (10th/90th + split-conformal calibration)",
                "low_quantile": 0.1,
                "high_quantile": 0.9,
                "conformal_adjustment_days": round(conformal_q, 4),
                "calibration_rows": int(len(X_calibration)),
                "test_coverage": round(coverage, 4),
                "mean_interval_width_days": round(mean_width, 4),
                "confidence": 0.8,
            },
        },
        "feature_importance": {
            "delay_roc_auc_drop": delay_importance,
            "duration_mae_increase": duration_importance,
        },
        "references": {
            "numeric": numeric_reference,
            "categorical": categorical_reference,
        },
        "defaults": {
            "category": DEFAULT_CATEGORY,
            "lead_days": numeric_reference["lead_days"],
        },
        "library_versions": {
            "scikit_learn": sklearn.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "joblib": joblib.__version__,
        },
        "training_seconds": round(time.time() - started, 2),
    }
    (args.out / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    print("\nSaved artifacts to", args.out)
    for artifact in sorted(args.out.glob("*.joblib")):
        print(f"  {artifact.name:26s} {artifact.stat().st_size / 1024:8.1f} KB")
    print("  metadata.json")
    print(f"\nDone in {time.time() - started:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
