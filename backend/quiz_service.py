"""Quiz scoring, history analytics, and causal ML feature extraction."""

from __future__ import annotations

from datetime import datetime, timezone
import math
from typing import Any

from gemini_service import (
    DIFFICULTY_NUMERIC,
    VALID_DIFFICULTIES,
    make_option_key,
    slugify_subject,
)
from ml import MemoryDecayModel
from storage import (
    append_feedback_record,
    append_quiz_attempt,
    append_quiz_ml_observation,
    find_quiz_attempt_by_client_id,
    get_generated_question,
    get_quiz_attempt,
    load_feedback_records,
    load_quiz_attempts,
    load_quiz_ml_observations,
    load_topics,
    new_attempt_id,
    record_topic_review,
)

WEAK_RECALL_THRESHOLD_PCT = 70.0


def _parse_iso(ts: str | None) -> datetime:
    if not ts:
        return datetime.now(timezone.utc)
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def compute_causal_quiz_features(
    prior_attempts: list[dict[str, Any]],
    *,
    subject: str,
    topic_id: str | None = None,
    difficulty: str = "Medium",
    reference_dt: datetime | None = None,
    fallback_last_studied_dt: datetime | None = None,
) -> dict[str, float]:
    """Compute leak-free causal quiz features strictly from attempts prior to reference_dt."""
    now = reference_dt or datetime.now(timezone.utc)

    strictly_prior = [
        a
        for a in prior_attempts
        if _parse_iso(a.get("timestamp")) < now
    ]
    strictly_prior.sort(key=lambda a: a.get("timestamp", ""))

    same_subject = [a for a in strictly_prior if a.get("subject") == subject]
    if topic_id and topic_id not in ("subject-level", "all"):
        topic_scoped = [
            a
            for a in same_subject
            if a.get("topic_id") == topic_id
            or any(
                tp.get("topic_id") == topic_id
                for tp in a.get("topic_performance", [])
            )
        ]
        relevant = topic_scoped if topic_scoped else same_subject
    else:
        relevant = same_subject

    num_prev = len(relevant)
    if num_prev > 0:
        scores = [float(a["score_percentage"]) for a in relevant]
        latest_score = scores[-1]
        avg_score = sum(scores) / len(scores)

        # Exponentially weighted historical performance
        alpha = 0.45
        ewma = scores[0]
        for s in scores[1:]:
            ewma = alpha * s + (1.0 - alpha) * ewma

        total_correct = sum(int(a.get("correct_answers", 0)) for a in relevant)
        total_incorrect = sum(int(a.get("incorrect_answers", 0)) for a in relevant)

        if len(scores) >= 2:
            prior_mean = sum(scores[:-1]) / len(scores[:-1])
            trend = scores[-1] - prior_mean
        else:
            trend = 0.0

        successful = [
            a for a in relevant if float(a.get("score_percentage", 0.0)) >= WEAK_RECALL_THRESHOLD_PCT
        ]
        if successful:
            last_success_dt = _parse_iso(successful[-1].get("timestamp"))
            days_since_success = max(0.0, (now - last_success_dt).total_seconds() / 86400.0)
        elif fallback_last_studied_dt is not None:
            days_since_success = max(0.0, (now - fallback_last_studied_dt).total_seconds() / 86400.0)
        else:
            first_dt = _parse_iso(relevant[0].get("timestamp"))
            days_since_success = max(0.0, (now - first_dt).total_seconds() / 86400.0)
    else:
        latest_score = 0.0
        avg_score = 0.0
        ewma = 0.0
        total_correct = 0
        total_incorrect = 0
        trend = 0.0
        days_since_success = (
            max(0.0, (now - fallback_last_studied_dt).total_seconds() / 86400.0)
            if fallback_last_studied_dt is not None
            else 0.0
        )

    return {
        "latest_quiz_score": round(latest_score, 2),
        "avg_quiz_score": round(avg_score, 2),
        "historical_quiz_performance": round(ewma, 2),
        "num_correct_answers": float(total_correct),
        "num_incorrect_answers": float(total_incorrect),
        "num_previous_assessments": float(num_prev),
        "performance_trend": round(trend, 2),
        "days_since_last_successful_recall": round(days_since_success, 3),
        "assessment_difficulty": float(DIFFICULTY_NUMERIC.get(difficulty, 3.0)),
    }


def _find_matching_tracked_topic(
    topics: list[dict[str, Any]],
    *,
    subject: str,
    study_topic_id: str | None,
    topic_id: str | None,
) -> dict[str, Any] | None:
    if study_topic_id:
        for t in topics:
            if t["id"] == study_topic_id:
                return t
    if topic_id and topic_id not in ("subject-level", "all"):
        for t in topics:
            if t["id"] == topic_id:
                return t
    return None


def score_and_persist_quiz(
    *,
    user_id: str,
    subject: str,
    topic_id: str,
    topic_name: str,
    study_topic_id: str | None,
    difficulty: str,
    time_taken_sec: int,
    responses_input: list[dict[str, Any]],
    client_submission_id: str | None,
    model_service: MemoryDecayModel,
) -> dict[str, Any]:
    """Validate answers on the backend, score the quiz, persist history in SQL, and update ML."""
    if difficulty not in VALID_DIFFICULTIES:
        raise ValueError(f"Invalid difficulty: {difficulty}")
    if not responses_input:
        raise ValueError("Quiz submission must include at least one question.")

    # Prevent accidental duplicate submissions via idempotency key
    existing = find_quiz_attempt_by_client_id(user_id, client_submission_id)
    if existing is not None:
        return {
            "duplicate": True,
            "attempt": existing,
            "ml_update": {
                "feedback_logged": existing.get("study_topic_id") is not None,
                "metrics": model_service.metrics_summary,
            },
        }

    now = datetime.now(timezone.utc)
    seen_qids: set[str] = set()
    graded_responses: list[dict[str, Any]] = []
    topic_buckets: dict[str, dict[str, Any]] = {}

    correct_count = 0
    incorrect_count = 0
    unanswered_count = 0

    for item in responses_input:
        qid = item["question_id"]
        if qid in seen_qids:
            raise ValueError(f"Duplicate question_id in submission: {qid}")
        seen_qids.add(qid)

        q_record = get_generated_question(user_id, qid)
        if q_record is None:
            raise ValueError(f"Unknown question_id: {qid}")

        option_map = {
            make_option_key(qid, idx): idx for idx in range(4)
        }
        selected_key = item.get("selected_option_key")

        correct_idx = int(q_record["correct_index"])
        correct_text = q_record["options"][correct_idx]

        if not selected_key:
            is_unanswered = True
            is_correct = False
            selected_answer = None
            unanswered_count += 1
        else:
            if selected_key not in option_map:
                raise ValueError(f"Invalid selected_option_key for question {qid}")
            chosen_idx = option_map[selected_key]
            selected_answer = q_record["options"][chosen_idx]
            is_unanswered = False
            is_correct = chosen_idx == correct_idx
            if is_correct:
                correct_count += 1
            else:
                incorrect_count += 1

        q_topic_id = q_record["topic_id"]
        q_topic_name = q_record["topic"]
        bucket = topic_buckets.setdefault(
            q_topic_id,
            {
                "topic_id": q_topic_id,
                "topic_name": q_topic_name,
                "total": 0,
                "correct": 0,
                "incorrect": 0,
                "unanswered": 0,
                "accuracy_pct": 0.0,
            },
        )
        bucket["total"] += 1
        if is_unanswered:
            bucket["unanswered"] += 1
        elif is_correct:
            bucket["correct"] += 1
        else:
            bucket["incorrect"] += 1

        graded_responses.append(
            {
                "question_id": qid,
                "topic_id": q_topic_id,
                "topic_name": q_topic_name,
                "difficulty": q_record["difficulty"],
                "question": q_record["question"],
                "options": list(q_record["options"]),
                "correct_index": correct_idx,
                "selected_index": None if is_unanswered else chosen_idx,
                "selected_option_key": selected_key or None,
                "selected_answer": selected_answer,
                "correct_answer": correct_text,
                "is_correct": is_correct,
                "is_unanswered": is_unanswered,
                "explanation": q_record["explanation"],
                "source": q_record.get("source", "gemini"),
            }
        )

    total_questions = len(graded_responses)
    score_pct = round((correct_count / total_questions) * 100.0, 1)

    topic_performance = []
    for b in topic_buckets.values():
        b["accuracy_pct"] = round((b["correct"] / b["total"]) * 100.0, 1)
        b["weak_recall"] = b["accuracy_pct"] < WEAK_RECALL_THRESHOLD_PCT
        topic_performance.append(b)
    topic_performance.sort(key=lambda x: x["accuracy_pct"])

    # Load user's prior attempts & tracked topics BEFORE persisting the new attempt
    prior_attempts = load_quiz_attempts(user_id)
    topics = load_topics(user_id)
    matched_topic = _find_matching_tracked_topic(
        topics,
        subject=subject,
        study_topic_id=study_topic_id,
        topic_id=topic_id,
    )

    fallback_dt = _parse_iso(matched_topic["last_studied_at"]) if matched_topic else None

    causal_quiz_features = compute_causal_quiz_features(
        prior_attempts,
        subject=subject,
        topic_id=topic_id,
        difficulty=difficulty,
        reference_dt=now,
        fallback_last_studied_dt=fallback_dt,
    )

    attempt_id = new_attempt_id()
    subject_id = slugify_subject(subject)

    if matched_topic is not None:
        last_dt = _parse_iso(matched_topic["last_studied_at"])
        elapsed_days = max(0.2, (now - last_dt).total_seconds() / 86400.0)
        base_features = {
            "difficulty": float(matched_topic["difficulty"]),
            "study_duration_min": float(matched_topic["study_duration_min"]),
            "prior_reviews": float(matched_topic["prior_reviews"]),
            "focus_score": float(matched_topic["focus_score"]),
            "sleep_hours": float(matched_topic["sleep_hours"]),
            "spaced_practice": 1.0 if matched_topic.get("spaced_practice", True) else 0.0,
            "days_since_study": round(elapsed_days, 2),
        }
    else:
        elapsed_days = max(0.2, causal_quiz_features["days_since_last_successful_recall"])
        base_features = {
            "difficulty": float(DIFFICULTY_NUMERIC.get(difficulty, 3.0)),
            "study_duration_min": max(5.0, round(time_taken_sec / 60.0, 1)),
            "prior_reviews": float(causal_quiz_features["num_previous_assessments"]),
            "focus_score": 4.0,
            "sleep_hours": 7.0,
            "spaced_practice": 1.0,
            "days_since_study": round(elapsed_days, 2),
        }

    observed_retention = round(score_pct / 100.0, 4)

    attempt_record = {
        "attempt_id": attempt_id,
        "student_id": user_id,
        "user_id": user_id,
        "subject": subject,
        "subject_id": subject_id,
        "topic_id": topic_id or "subject-level",
        "topic_name": topic_name,
        "study_topic_id": matched_topic["id"] if matched_topic else None,
        "difficulty": difficulty,
        "total_questions": total_questions,
        "correct_answers": correct_count,
        "incorrect_answers": incorrect_count,
        "unanswered_questions": unanswered_count,
        "score_percentage": score_pct,
        "time_taken_sec": max(1, int(time_taken_sec)),
        "topic_performance": topic_performance,
        "responses": graded_responses,
        "quiz_ml_features": causal_quiz_features,
        "timestamp": now.isoformat(),
        "client_submission_id": client_submission_id,
    }
    append_quiz_attempt(user_id, attempt_record)

    obs_record = {
        "attempt_id": attempt_id,
        "student_id": user_id,
        "subject": subject,
        "topic_id": attempt_record["topic_id"],
        "study_topic_id": attempt_record["study_topic_id"],
        "timestamp": now.isoformat(),
        "observed_retention": observed_retention,
        **base_features,
        **causal_quiz_features,
    }
    all_quiz_obs = append_quiz_ml_observation(user_id, obs_record)

    feedback_logged = False
    answered_count = total_questions - unanswered_count
    all_feedback = load_feedback_records(user_id)

    if matched_topic is not None and answered_count > 0:
        clamped_recall = min(max(observed_retention, 0.08), 0.98)
        inferred_hl = min(
            max(-base_features["days_since_study"] / math.log2(clamped_recall), 0.5),
            60.0,
        )
        feedback_row = {
            **base_features,
            "half_life_days": round(inferred_hl, 3),
            "observed_retention": round(clamped_recall, 4),
            "source": "quiz",
            "attempt_id": attempt_id,
        }
        all_feedback = append_feedback_record(user_id, feedback_row)
        feedback_logged = True

        review_entry = {
            "reviewed_at": now.isoformat(),
            "elapsed_days": base_features["days_since_study"],
            "recall_score": round(clamped_recall, 2),
            "study_duration_min": max(5, round(time_taken_sec / 60)),
            "focus_score": int(matched_topic["focus_score"]),
            "source": "quiz",
            "attempt_id": attempt_id,
            "quiz_difficulty": difficulty,
        }
        new_prior_reviews = int(matched_topic["prior_reviews"]) + (
            1 if clamped_recall >= 0.55 else 0
        )
        record_topic_review(
            user_id,
            matched_topic["id"],
            review_entry=review_entry,
            prior_reviews=new_prior_reviews,
            study_duration_min=int(matched_topic["study_duration_min"]),
            focus_score=int(matched_topic["focus_score"]),
            sleep_hours=float(matched_topic["sleep_hours"]),
            spaced_practice=base_features["days_since_study"] >= 0.75,
            last_studied_at=now.isoformat(),
        )

    updated_metrics = model_service.train(
        extra_records=all_feedback,
        quiz_observations=all_quiz_obs,
    )

    return {
        "duplicate": False,
        "attempt": attempt_record,
        "ml_update": {
            "feedback_logged": feedback_logged,
            "linked_study_topic_id": attempt_record["study_topic_id"],
            "linked_study_topic_name": matched_topic["topic_name"] if matched_topic else None,
            "real_quiz_observations": len(all_quiz_obs),
            "quiz_model_status": updated_metrics.get("quiz_ml_integration", {}).get("status"),
            "active_retention_model": updated_metrics.get("quiz_ml_integration", {}).get("active_model"),
            "metrics": updated_metrics,
        },
    }


def get_quiz_attempt_detail(
    *,
    user_id: str,
    attempt_id: str,
) -> dict[str, Any] | None:
    """Fetch a single stored quiz attempt for user_id, enriching legacy options from local DB only."""
    attempt = get_quiz_attempt(user_id, attempt_id)
    if attempt is None:
        return None

    enriched_responses: list[dict[str, Any]] = []
    for resp in attempt.get("responses") or []:
        item = dict(resp)
        if not item.get("options"):
            qid = item.get("question_id")
            q_record = get_generated_question(user_id, qid) if qid else None
            if q_record and q_record.get("options"):
                item["options"] = list(q_record["options"])
                item["correct_index"] = int(q_record["correct_index"])
                selected_ans = item.get("selected_answer")
                if selected_ans is not None and not item.get("is_unanswered"):
                    try:
                        item["selected_index"] = item["options"].index(selected_ans)
                    except ValueError:
                        item["selected_index"] = None
                else:
                    item["selected_index"] = None
            else:
                item["options"] = None
                item.setdefault("correct_index", None)
                item.setdefault("selected_index", None)
        else:
            # Ensure indices are present when options are stored
            opts = item["options"]
            if item.get("correct_index") is None and item.get("correct_answer") in opts:
                item["correct_index"] = opts.index(item["correct_answer"])
            if (
                item.get("selected_index") is None
                and not item.get("is_unanswered")
                and item.get("selected_answer") in opts
            ):
                item["selected_index"] = opts.index(item["selected_answer"])

        enriched_responses.append(item)

    attempt["responses"] = enriched_responses
    attempt["has_detailed_questions"] = len(enriched_responses) > 0
    attempt["has_full_options"] = bool(enriched_responses) and all(
        bool(r.get("options")) for r in enriched_responses
    )
    return attempt


def build_quiz_history_summary(
    *,
    user_id: str,
    subject: str | None = None,
    limit: int = 25,
) -> dict[str, Any]:
    """Compute real quiz statistics, trends, and recent attempts from stored SQL history."""
    attempts = load_quiz_attempts(user_id)
    if subject:
        attempts = [a for a in attempts if a.get("subject") == subject]

    chronological = sorted(attempts, key=lambda a: a.get("timestamp", ""))
    total = len(chronological)

    if total == 0:
        return {
            "student_id": user_id,
            "summary": {
                "total_quizzes": 0,
                "average_score_pct": None,
                "best_subject": None,
                "weakest_subject": None,
                "total_questions_answered": 0,
            },
            "subject_breakdown": [],
            "performance_trend": [],
            "attempts": [],
        }

    avg_score = round(sum(float(a["score_percentage"]) for a in chronological) / total, 1)
    total_answered = sum(
        int(a["total_questions"]) - int(a.get("unanswered_questions", 0))
        for a in chronological
    )

    by_subj: dict[str, list[float]] = {}
    for a in chronological:
        by_subj.setdefault(a["subject"], []).append(float(a["score_percentage"]))

    subject_breakdown = [
        {
            "subject": subj,
            "attempts": len(scores),
            "average_score_pct": round(sum(scores) / len(scores), 1),
            "latest_score_pct": round(scores[-1], 1),
        }
        for subj, scores in by_subj.items()
    ]
    subject_breakdown.sort(key=lambda item: item["average_score_pct"], reverse=True)

    best_subject = subject_breakdown[0]
    weakest_subject = (
        subject_breakdown[-1] if len(subject_breakdown) >= 2 else None
    )

    trend = [
        {
            "index": idx,
            "attempt_id": a["attempt_id"],
            "subject": a["subject"],
            "topic_name": a.get("topic_name", ""),
            "difficulty": a["difficulty"],
            "score_percentage": round(float(a["score_percentage"]), 1),
            "timestamp": a["timestamp"],
        }
        for idx, a in enumerate(chronological[-15:], start=1)
    ]

    newest_first = list(reversed(chronological))[:limit]

    return {
        "student_id": user_id,
        "summary": {
            "total_quizzes": total,
            "average_score_pct": avg_score,
            "best_subject": best_subject,
            "weakest_subject": weakest_subject,
            "total_questions_answered": total_answered,
        },
        "subject_breakdown": subject_breakdown,
        "performance_trend": trend,
        "attempts": newest_first,
    }


def build_topic_quiz_performance(
    *,
    user_id: str,
) -> dict[str, Any]:
    """Compute topic-wise quiz performance and map weak recall signals to tracked topics."""
    attempts = load_quiz_attempts(user_id)
    chronological = sorted(attempts, key=lambda a: a.get("timestamp", ""))
    topic_stats: dict[str, dict[str, Any]] = {}

    for attempt in chronological:
        subj = attempt["subject"]
        ts = attempt["timestamp"]
        for tp in attempt.get("topic_performance", []):
            key = f"{subj}::{tp['topic_id']}"
            entry = topic_stats.setdefault(
                key,
                {
                    "subject": subj,
                    "topic_id": tp["topic_id"],
                    "topic_name": tp["topic_name"],
                    "attempts": 0,
                    "total_questions": 0,
                    "correct_answers": 0,
                    "incorrect_answers": 0,
                    "unanswered_questions": 0,
                    "scores": [],
                    "last_assessed_at": ts,
                },
            )
            entry["attempts"] += 1
            entry["total_questions"] += int(tp["total"])
            entry["correct_answers"] += int(tp["correct"])
            entry["incorrect_answers"] += int(tp["incorrect"])
            entry["unanswered_questions"] += int(tp["unanswered"])
            entry["scores"].append(float(tp["accuracy_pct"]))
            entry["last_assessed_at"] = ts

    topics_list = []
    for entry in topic_stats.values():
        avg_acc = round(
            (entry["correct_answers"] / entry["total_questions"]) * 100.0, 1
        ) if entry["total_questions"] else 0.0
        latest_acc = round(entry["scores"][-1], 1) if entry["scores"] else 0.0
        topics_list.append(
            {
                "subject": entry["subject"],
                "topic_id": entry["topic_id"],
                "topic_name": entry["topic_name"],
                "attempts": entry["attempts"],
                "total_questions": entry["total_questions"],
                "correct_answers": entry["correct_answers"],
                "incorrect_answers": entry["incorrect_answers"],
                "unanswered_questions": entry["unanswered_questions"],
                "average_accuracy_pct": avg_acc,
                "latest_accuracy_pct": latest_acc,
                "weak_recall": avg_acc < WEAK_RECALL_THRESHOLD_PCT or latest_acc < WEAK_RECALL_THRESHOLD_PCT,
                "last_assessed_at": entry["last_assessed_at"],
            }
        )

    topics_list.sort(key=lambda t: t["average_accuracy_pct"])

    tracked_topics = load_topics(user_id)
    tracked_quiz_map: dict[str, dict[str, Any]] = {}

    for st in tracked_topics:
        st_id = st["id"]
        direct_attempts = [a for a in chronological if a.get("study_topic_id") == st_id]
        if direct_attempts:
            scores = [float(a["score_percentage"]) for a in direct_attempts]
            avg_s = round(sum(scores) / len(scores), 1)
            latest_s = round(scores[-1], 1)
            tracked_quiz_map[st_id] = {
                "study_topic_id": st_id,
                "attempts": len(direct_attempts),
                "average_score_pct": avg_s,
                "latest_score_pct": latest_s,
                "weak_recall": avg_s < WEAK_RECALL_THRESHOLD_PCT or latest_s < WEAK_RECALL_THRESHOLD_PCT,
                "last_assessed_at": direct_attempts[-1]["timestamp"],
            }

    return {
        "weak_recall_threshold_pct": WEAK_RECALL_THRESHOLD_PCT,
        "topics": topics_list,
        "tracked_topic_quiz_status": tracked_quiz_map,
    }
