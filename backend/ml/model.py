"""Machine learning pipeline for personalized student memory decay analysis.

Combines:
1. A log-half-life Gradient Boosting regressor that predicts personalized memory
   half-life `h` (in days) for Ebbinghaus/Half-Life Regression: R(t) = 2^(-t / h).
2. A benchmark suite (Gradient Boosting, Random Forest, Ridge Regression) on
   direct retention probability prediction to report MAE, RMSE, R^2, and feature
   importances.
3. A Spaced-Repetition Scheduler that computes optimal review intervals to keep
   retention above a chosen threshold (e.g., 80%).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .dataset import FEATURE_COLUMNS, generate_synthetic_dataset

HALF_LIFE_FEATURES = [
    "difficulty",
    "study_duration_min",
    "prior_reviews",
    "focus_score",
    "sleep_hours",
    "spaced_practice",
]

QUIZ_FEATURE_COLUMNS = [
    "latest_quiz_score",
    "avg_quiz_score",
    "historical_quiz_performance",
    "num_correct_answers",
    "num_incorrect_answers",
    "num_previous_assessments",
    "performance_trend",
    "days_since_last_successful_recall",
    "assessment_difficulty",
]

QUIZ_ENHANCED_FEATURE_COLUMNS = FEATURE_COLUMNS + QUIZ_FEATURE_COLUMNS

MIN_QUIZ_OBS_FOR_EVAL = 10

FEATURE_LABELS = {
    "difficulty": "Topic Difficulty",
    "study_duration_min": "Study Duration (min)",
    "prior_reviews": "Prior Reviews",
    "focus_score": "Focus Score",
    "sleep_hours": "Sleep Hours",
    "spaced_practice": "Spaced Practice",
    "days_since_study": "Days Since Study",
    "latest_quiz_score": "Latest Quiz Score",
    "avg_quiz_score": "Average Quiz Score",
    "historical_quiz_performance": "Historical Quiz Performance",
    "num_correct_answers": "Prior Correct Answers",
    "num_incorrect_answers": "Prior Incorrect Answers",
    "num_previous_assessments": "Previous Assessments",
    "performance_trend": "Quiz Performance Trend",
    "days_since_last_successful_recall": "Days Since Successful Recall",
    "assessment_difficulty": "Assessment Difficulty",
}

STANDARD_EBBINGHAUS_HALF_LIFE = 2.8


class MemoryDecayModel:
    """Trains and serves personalized student forgetting curve predictions."""

    def __init__(self, n_synthetic: int = 1800, seed: int = 42) -> None:
        self.n_synthetic = n_synthetic
        self.seed = seed
        self.half_life_model: GradientBoostingRegressor | None = None
        self.retention_model: GradientBoostingRegressor | None = None
        self.baseline_retention_model: GradientBoostingRegressor | None = None
        self.quiz_enhanced_model: GradientBoostingRegressor | None = None
        self.quiz_model_adopted: bool = False
        self.metrics_summary: dict[str, Any] = {}
        self.extra_records: list[dict[str, float]] = []
        self.quiz_observations: list[dict[str, Any]] = []
        self.train()

    def _evaluate_quiz_enhanced_model(self) -> dict[str, Any]:
        """Evaluate quiz-aware candidate strictly on chronological real quiz observations.

        Never generates synthetic quiz scores and avoids train/test leakage by using
        time-ordered splits and strictly causal pre-quiz historical features.
        """
        obs_list = list(self.quiz_observations)
        n_obs = len(obs_list)
        base_result: dict[str, Any] = {
            "status": "collecting_data",
            "adopted": False,
            "active_model": "baseline",
            "real_observations": n_obs,
            "min_required_observations": MIN_QUIZ_OBS_FOR_EVAL,
            "tracked_features": [
                {"feature": col, "label": FEATURE_LABELS.get(col, col)}
                for col in QUIZ_FEATURE_COLUMNS
            ],
            "baseline_eval": None,
            "candidate_eval": None,
            "reason": (
                f"Collecting real quiz observations ({n_obs}/{MIN_QUIZ_OBS_FOR_EVAL} "
                "minimum required before out-of-sample evaluation)."
            ),
        }

        if n_obs < MIN_QUIZ_OBS_FOR_EVAL or self.baseline_retention_model is None:
            self.quiz_enhanced_model = None
            self.quiz_model_adopted = False
            return base_result

        df_obs = pd.DataFrame(obs_list)
        required_cols = set(QUIZ_ENHANCED_FEATURE_COLUMNS + ["observed_retention"])
        if not required_cols.issubset(df_obs.columns):
            self.quiz_enhanced_model = None
            self.quiz_model_adopted = False
            base_result["reason"] = "Quiz observation records are missing required ML columns."
            return base_result

        if "timestamp" in df_obs.columns:
            df_obs = df_obs.sort_values("timestamp", kind="mergesort").reset_index(drop=True)

        # Chronological 80/20 split (never shuffle temporally correlated quiz features)
        split_idx = max(8, int(math.floor(len(df_obs) * 0.8)))
        if split_idx >= len(df_obs) - 1:
            split_idx = len(df_obs) - 2

        train_df = df_obs.iloc[:split_idx]
        test_df = df_obs.iloc[split_idx:]
        y_test = test_df["observed_retention"].astype(float).to_numpy()

        # Evaluate preserved baseline model on the exact same held-out test slice
        base_preds = np.clip(
            self.baseline_retention_model.predict(test_df[FEATURE_COLUMNS]),
            0.0,
            1.0,
        )
        base_mae = float(mean_absolute_error(y_test, base_preds))
        base_rmse = float(np.sqrt(mean_squared_error(y_test, base_preds)))
        base_r2 = float(r2_score(y_test, base_preds)) if np.var(y_test) > 1e-8 else 0.0

        # Train candidate model exclusively on training slice with causal quiz features
        candidate = GradientBoostingRegressor(
            n_estimators=100,
            learning_rate=0.06,
            max_depth=3,
            random_state=self.seed,
        )
        candidate.fit(
            train_df[QUIZ_ENHANCED_FEATURE_COLUMNS],
            train_df["observed_retention"].astype(float),
        )
        cand_preds = np.clip(
            candidate.predict(test_df[QUIZ_ENHANCED_FEATURE_COLUMNS]),
            0.0,
            1.0,
        )
        cand_mae = float(mean_absolute_error(y_test, cand_preds))
        cand_rmse = float(np.sqrt(mean_squared_error(y_test, cand_preds)))
        cand_r2 = float(r2_score(y_test, cand_preds)) if np.var(y_test) > 1e-8 else 0.0

        better_generalization = (
            cand_rmse < base_rmse and cand_mae <= base_mae and cand_r2 > base_r2
        )

        if better_generalization:
            # Refit on all real observations only after passing out-of-sample gate
            deployed = GradientBoostingRegressor(
                n_estimators=100,
                learning_rate=0.06,
                max_depth=3,
                random_state=self.seed,
            )
            deployed.fit(
                df_obs[QUIZ_ENHANCED_FEATURE_COLUMNS],
                df_obs["observed_retention"].astype(float),
            )
            self.quiz_enhanced_model = deployed
            self.quiz_model_adopted = True
            status = "adopted"
            active_model = "quiz_enhanced"
            reason = (
                "Quiz-enhanced model outperformed baseline on chronological held-out "
                "real observations (lower MAE/RMSE and higher R²)."
            )
        else:
            self.quiz_enhanced_model = None
            self.quiz_model_adopted = False
            status = "baseline_retained"
            active_model = "baseline"
            reason = (
                "Baseline model retained: quiz-enhanced candidate did not yet beat "
                "baseline generalization across MAE, RMSE, and R² on held-out real quizzes."
            )

        return {
            **base_result,
            "status": status,
            "adopted": self.quiz_model_adopted,
            "active_model": active_model,
            "train_observations": int(len(train_df)),
            "test_observations": int(len(test_df)),
            "baseline_eval": {
                "mae": round(base_mae, 4),
                "rmse": round(base_rmse, 4),
                "r2": round(base_r2, 4),
            },
            "candidate_eval": {
                "mae": round(cand_mae, 4),
                "rmse": round(cand_rmse, 4),
                "r2": round(cand_r2, 4),
            },
            "reason": reason,
        }

    def train(
        self,
        extra_records: list[dict[str, float]] | None = None,
        quiz_observations: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Train half-life and retention benchmark models and store evaluation metrics."""
        if extra_records is not None:
            self.extra_records = extra_records
        if quiz_observations is not None:
            self.quiz_observations = quiz_observations

        df = generate_synthetic_dataset(n_samples=self.n_synthetic, seed=self.seed)

        if self.extra_records:
            extra_df = pd.DataFrame(self.extra_records)
            # Ensure required columns exist before concatenating
            required = set(FEATURE_COLUMNS + ["half_life_days", "observed_retention"])
            if required.issubset(extra_df.columns):
                df = pd.concat([df, extra_df[list(required)]], ignore_index=True)

        # 1) Train log-half-life predictor
        X_hl = df[HALF_LIFE_FEATURES]
        y_hl_log = np.log(df["half_life_days"].clip(lower=0.25))

        X_hl_train, X_hl_test, y_hl_train, y_hl_test = train_test_split(
            X_hl, y_hl_log, test_size=0.2, random_state=self.seed
        )

        self.half_life_model = GradientBoostingRegressor(
            n_estimators=160,
            learning_rate=0.06,
            max_depth=4,
            random_state=self.seed,
        )
        self.half_life_model.fit(X_hl_train, y_hl_train)

        pred_hl_test = np.exp(self.half_life_model.predict(X_hl_test))
        true_hl_test = np.exp(y_hl_test)
        hl_mae = float(mean_absolute_error(true_hl_test, pred_hl_test))
        hl_rmse = float(np.sqrt(mean_squared_error(true_hl_test, pred_hl_test)))
        hl_r2 = float(r2_score(true_hl_test, pred_hl_test))

        # 2) Train & benchmark direct retention predictors
        X_ret = df[FEATURE_COLUMNS]
        y_ret = df["observed_retention"]
        X_ret_train, X_ret_test, y_ret_train, y_ret_test = train_test_split(
            X_ret, y_ret, test_size=0.2, random_state=self.seed
        )

        candidates = {
            "Gradient Boosting": GradientBoostingRegressor(
                n_estimators=180, learning_rate=0.06, max_depth=4, random_state=self.seed
            ),
            "Random Forest": RandomForestRegressor(
                n_estimators=120, max_depth=10, random_state=self.seed, n_jobs=-1
            ),
            "Ridge Regression": Pipeline(
                [("scaler", StandardScaler()), ("ridge", Ridge(alpha=1.0))]
            ),
        }

        benchmarks = []
        best_model = None
        best_r2 = -math.inf

        for name, estimator in candidates.items():
            estimator.fit(X_ret_train, y_ret_train)
            preds = np.clip(estimator.predict(X_ret_test), 0.0, 1.0)
            mae = float(mean_absolute_error(y_ret_test, preds))
            rmse = float(np.sqrt(mean_squared_error(y_ret_test, preds)))
            r2 = float(r2_score(y_ret_test, preds))
            benchmarks.append(
                {
                    "model": name,
                    "mae": round(mae, 4),
                    "rmse": round(rmse, 4),
                    "r2": round(r2, 4),
                }
            )
            if name == "Gradient Boosting":
                best_model = estimator
                best_r2 = r2

        self.retention_model = best_model
        self.baseline_retention_model = best_model

        # Feature importances from the Gradient Boosting retention model
        importances = []
        if hasattr(self.retention_model, "feature_importances_"):
            raw_imp = self.retention_model.feature_importances_
            for col, val in zip(FEATURE_COLUMNS, raw_imp):
                importances.append(
                    {
                        "feature": col,
                        "label": FEATURE_LABELS.get(col, col),
                        "importance": round(float(val), 4),
                    }
                )
            importances.sort(key=lambda item: item["importance"], reverse=True)

        quiz_ml_integration = self._evaluate_quiz_enhanced_model()

        self.metrics_summary = {
            "dataset_size": int(len(df)),
            "synthetic_samples": int(self.n_synthetic),
            "live_feedback_samples": int(len(self.extra_records)),
            "half_life_metrics": {
                "mae_days": round(hl_mae, 3),
                "rmse_days": round(hl_rmse, 3),
                "r2": round(hl_r2, 4),
            },
            "retention_benchmarks": benchmarks,
            "best_retention_r2": round(best_r2, 4),
            "feature_importances": importances,
            "quiz_ml_integration": quiz_ml_integration,
            "last_trained_at": datetime.now(timezone.utc).isoformat(),
        }
        return self.metrics_summary

    def predict_half_life(self, features: dict[str, float]) -> float:
        """Predict personalized memory half-life (in days)."""
        if self.half_life_model is None:
            self.train()

        row = pd.DataFrame(
            [{col: float(features[col]) for col in HALF_LIFE_FEATURES}],
            columns=HALF_LIFE_FEATURES,
        )
        log_hl = float(self.half_life_model.predict(row)[0])
        return round(float(np.clip(math.exp(log_hl), 0.5, 90.0)), 2)

    @staticmethod
    def retention_at_day(days: float, half_life: float) -> float:
        """Compute retention probability R(t) = 2^(-t / h)."""
        if half_life <= 0:
            return 0.0
        return float(np.clip(math.pow(2.0, -max(0.0, days) / half_life), 0.0, 1.0))

    @staticmethod
    def days_to_threshold(half_life: float, threshold: float) -> float:
        """Solve 2^(-t / h) = threshold for t."""
        clamped = min(max(threshold, 0.05), 0.99)
        return round(float(-half_life * math.log2(clamped)), 2)

    def analyze_memory_decay(
        self,
        *,
        difficulty: float,
        study_duration_min: float,
        prior_reviews: float,
        focus_score: float,
        sleep_hours: float,
        spaced_practice: bool,
        days_since_study: float = 0.0,
        retention_threshold: float = 0.80,
        horizon_days: int = 30,
        reference_date: datetime | None = None,
        quiz_features: dict[str, float] | None = None,
    ) -> dict[str, Any]:
        """Generate full ML forgetting curve, status, and spaced-repetition plan."""
        feature_dict = {
            "difficulty": float(difficulty),
            "study_duration_min": float(study_duration_min),
            "prior_reviews": float(prior_reviews),
            "focus_score": float(focus_score),
            "sleep_hours": float(sleep_hours),
            "spaced_practice": 1.0 if spaced_practice else 0.0,
        }

        half_life = self.predict_half_life(feature_dict)
        current_retention = self.retention_at_day(days_since_study, half_life)
        threshold_day = self.days_to_threshold(half_life, retention_threshold)
        days_remaining = round(threshold_day - days_since_study, 2)

        now = reference_date or datetime.now(timezone.utc)
        next_review_dt = now + timedelta(days=max(0.0, days_remaining))

        # Determine cognitive risk status
        if current_retention < retention_threshold - 0.12 or days_remaining <= 0:
            status = "Critical Decay"
        elif current_retention < retention_threshold + 0.06 or days_remaining <= 1.5:
            status = "Review Soon"
        else:
            status = "Optimal"

        # Generate 0..horizon_days curve points (personalized ML vs unpersonalized Ebbinghaus)
        curve_points = []
        for day in range(0, horizon_days + 1):
            ml_ret = self.retention_at_day(day, half_life)
            std_ret = self.retention_at_day(day, STANDARD_EBBINGHAUS_HALF_LIFE)
            curve_points.append(
                {
                    "day": day,
                    "ml_retention": round(ml_ret * 100, 1),
                    "standard_retention": round(std_ret * 100, 1),
                }
            )

        # Simulate a 4-step spaced repetition schedule assuming spaced reviews at threshold
        schedule = []
        cumulative_day = 0.0
        sim_reviews = float(prior_reviews)
        for cycle in range(1, 5):
            sim_features = {
                **feature_dict,
                "prior_reviews": sim_reviews,
                "spaced_practice": 1.0 if (spaced_practice or cycle > 1) else 0.0,
            }
            cycle_hl = self.predict_half_life(sim_features)
            interval_days = self.days_to_threshold(cycle_hl, retention_threshold)
            cumulative_day = round(cumulative_day + interval_days, 1)
            review_date = now + timedelta(days=max(0.0, cumulative_day - days_since_study))
            schedule.append(
                {
                    "review_number": cycle,
                    "interval_days": round(interval_days, 1),
                    "cumulative_days": cumulative_day,
                    "predicted_half_life_days": cycle_hl,
                    "target_retention_pct": round(retention_threshold * 100, 0),
                    "recommended_date": review_date.date().isoformat(),
                }
            )
            sim_reviews += 1.0

        # Also estimate direct ML point prediction at days_since_study for comparison
        direct_row = pd.DataFrame(
            [
                {
                    **feature_dict,
                    "days_since_study": float(days_since_study),
                }
            ],
            columns=FEATURE_COLUMNS,
        )
        baseline_direct_ret = (
            float(np.clip(self.retention_model.predict(direct_row)[0], 0.0, 1.0))
            if self.retention_model is not None
            else current_retention
        )
        direct_ret = baseline_direct_ret
        active_retention_source = "baseline"
        if (
            self.quiz_model_adopted
            and self.quiz_enhanced_model is not None
            and quiz_features is not None
            and set(QUIZ_FEATURE_COLUMNS).issubset(quiz_features.keys())
        ):
            enhanced_row = pd.DataFrame(
                [
                    {
                        **feature_dict,
                        "days_since_study": float(days_since_study),
                        **{col: float(quiz_features[col]) for col in QUIZ_FEATURE_COLUMNS},
                    }
                ],
                columns=QUIZ_ENHANCED_FEATURE_COLUMNS,
            )
            direct_ret = float(
                np.clip(self.quiz_enhanced_model.predict(enhanced_row)[0], 0.0, 1.0)
            )
            active_retention_source = "quiz_enhanced"

        return {
            "predicted_half_life_days": half_life,
            "current_retention_pct": round(current_retention * 100, 1),
            "direct_ml_retention_pct": round(direct_ret * 100, 1),
            "baseline_ml_retention_pct": round(baseline_direct_ret * 100, 1),
            "active_retention_model": active_retention_source,
            "retention_threshold_pct": round(retention_threshold * 100, 0),
            "threshold_day": threshold_day,
            "days_until_review": days_remaining,
            "recommended_review_date": next_review_dt.date().isoformat(),
            "status": status,
            "curve_points": curve_points,
            "spaced_schedule": schedule,
        }
