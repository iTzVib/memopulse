"""Synthetic student memory decay dataset generator.

Generates realistic spaced-repetition and study session records grounded in
Ebbinghaus exponential decay and Half-Life Regression (HLR):
    R(t) = 2^(-t / h)
where h (memory half-life in days) depends on cognitive, behavioral, and topic features.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

SUBJECTS = [
    "Data Structures & Algorithms",
    "Operating Systems",
    "Linear Algebra",
    "Machine Learning",
    "Database Systems",
    "Computer Networks",
]

FEATURE_COLUMNS = [
    "difficulty",
    "study_duration_min",
    "prior_reviews",
    "focus_score",
    "sleep_hours",
    "spaced_practice",
    "days_since_study",
]


def compute_true_half_life(
    difficulty: np.ndarray,
    study_duration_min: np.ndarray,
    prior_reviews: np.ndarray,
    focus_score: np.ndarray,
    sleep_hours: np.ndarray,
    spaced_practice: np.ndarray,
) -> np.ndarray:
    """Compute latent cognitive memory half-life (in days) from study features."""
    # Base half-life starts around 2.5 days, scaled by cognitive and practice factors
    difficulty_factor = 1.45 - 0.18 * difficulty
    duration_factor = 0.65 + 0.45 * np.log1p(study_duration_min / 20.0)
    review_factor = 1.0 + 0.58 * np.power(prior_reviews, 0.85)
    focus_factor = 0.72 + 0.11 * focus_score
    sleep_factor = 0.75 + 0.06 * np.clip(sleep_hours, 4.0, 9.5)
    spacing_factor = np.where(spaced_practice > 0.5, 1.38, 0.82)

    half_life = (
        2.2
        * difficulty_factor
        * duration_factor
        * review_factor
        * focus_factor
        * sleep_factor
        * spacing_factor
    )
    return np.clip(half_life, 0.5, 60.0)


def generate_synthetic_dataset(n_samples: int = 1800, seed: int = 42) -> pd.DataFrame:
    """Generate a synthetic dataset of student recall observations."""
    rng = np.random.default_rng(seed)

    difficulty = rng.integers(1, 6, size=n_samples).astype(float)
    study_duration_min = rng.integers(15, 121, size=n_samples).astype(float)
    prior_reviews = rng.integers(0, 9, size=n_samples).astype(float)
    focus_score = rng.integers(1, 6, size=n_samples).astype(float)
    sleep_hours = np.round(rng.normal(7.0, 1.15, size=n_samples).clip(4.0, 9.5), 1)
    spaced_practice = rng.binomial(1, 0.62, size=n_samples).astype(float)
    days_since_study = np.round(rng.uniform(0.25, 30.0, size=n_samples), 2)

    true_half_life = compute_true_half_life(
        difficulty=difficulty,
        study_duration_min=study_duration_min,
        prior_reviews=prior_reviews,
        focus_score=focus_score,
        sleep_hours=sleep_hours,
        spaced_practice=spaced_practice,
    )

    # Add individual learner variance to half-life
    learner_noise = rng.normal(1.0, 0.08, size=n_samples).clip(0.75, 1.25)
    noisy_half_life = np.clip(true_half_life * learner_noise, 0.4, 65.0)

    # Ebbinghaus / Half-Life Regression retention probability: R(t) = 2^(-t / h)
    base_retention = np.power(2.0, -days_since_study / noisy_half_life)
    recall_noise = rng.normal(0.0, 0.035, size=n_samples)
    observed_retention = np.clip(base_retention + recall_noise, 0.02, 0.995)

    subjects = rng.choice(SUBJECTS, size=n_samples)

    df = pd.DataFrame(
        {
            "subject": subjects,
            "difficulty": difficulty,
            "study_duration_min": study_duration_min,
            "prior_reviews": prior_reviews,
            "focus_score": focus_score,
            "sleep_hours": sleep_hours,
            "spaced_practice": spaced_practice,
            "days_since_study": days_since_study,
            "half_life_days": np.round(noisy_half_life, 3),
            "observed_retention": np.round(observed_retention, 4),
        }
    )
    return df
