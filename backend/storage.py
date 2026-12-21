"""SQL-backed persistence for per-user study topics, recall feedback, quiz attempts, and generated questions."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any
import uuid

import database
from database import default_starter_topics, get_connection, init_db


def ensure_storage() -> None:
    init_db()


def _row_to_topic(row: Any, reviews: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "subject": row["subject"],
        "topic_name": row["topic_name"],
        "difficulty": int(row["difficulty"]),
        "study_duration_min": int(row["study_duration_min"]),
        "prior_reviews": int(row["prior_reviews"]),
        "focus_score": int(row["focus_score"]),
        "sleep_hours": float(row["sleep_hours"]),
        "spaced_practice": bool(row["spaced_practice"]),
        "retention_threshold": float(row["retention_threshold"]),
        "last_studied_at": row["last_studied_at"],
        "review_history": reviews,
    }


def load_topics(user_id: str) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        topic_rows = conn.execute(
            "SELECT * FROM study_topics WHERE user_id = ? ORDER BY created_at ASC",
            (user_id,),
        ).fetchall()
        review_rows = conn.execute(
            "SELECT * FROM topic_reviews WHERE user_id = ? ORDER BY id ASC",
            (user_id,),
        ).fetchall()

    reviews_by_topic: dict[str, list[dict[str, Any]]] = {}
    for r in review_rows:
        item: dict[str, Any] = {
            "reviewed_at": r["reviewed_at"],
            "elapsed_days": float(r["elapsed_days"]),
            "recall_score": float(r["recall_score"]),
            "study_duration_min": int(r["study_duration_min"]),
            "focus_score": int(r["focus_score"]),
        }
        if r["source"] and r["source"] != "manual":
            item["source"] = r["source"]
        if r["attempt_id"]:
            item["attempt_id"] = r["attempt_id"]
        if r["quiz_difficulty"]:
            item["quiz_difficulty"] = r["quiz_difficulty"]
        reviews_by_topic.setdefault(r["topic_id"], []).append(item)

    return [_row_to_topic(row, reviews_by_topic.get(row["id"], [])) for row in topic_rows]


def get_topic(user_id: str, topic_id: str) -> dict[str, Any] | None:
    ensure_storage()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM study_topics WHERE id = ? AND user_id = ?",
            (topic_id, user_id),
        ).fetchone()
        if row is None:
            return None
        review_rows = conn.execute(
            "SELECT * FROM topic_reviews WHERE topic_id = ? AND user_id = ? ORDER BY id ASC",
            (topic_id, user_id),
        ).fetchall()

    reviews: list[dict[str, Any]] = []
    for r in review_rows:
        item: dict[str, Any] = {
            "reviewed_at": r["reviewed_at"],
            "elapsed_days": float(r["elapsed_days"]),
            "recall_score": float(r["recall_score"]),
            "study_duration_min": int(r["study_duration_min"]),
            "focus_score": int(r["focus_score"]),
        }
        if r["source"] and r["source"] != "manual":
            item["source"] = r["source"]
        if r["attempt_id"]:
            item["attempt_id"] = r["attempt_id"]
        if r["quiz_difficulty"]:
            item["quiz_difficulty"] = r["quiz_difficulty"]
        reviews.append(item)
    return _row_to_topic(row, reviews)


def create_topic_record(user_id: str, topic: dict[str, Any]) -> dict[str, Any]:
    ensure_storage()
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO study_topics (
                id, user_id, subject, topic_name, difficulty, study_duration_min,
                prior_reviews, focus_score, sleep_hours, spaced_practice,
                retention_threshold, last_studied_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                topic["id"],
                user_id,
                topic["subject"],
                topic["topic_name"],
                int(topic["difficulty"]),
                int(topic["study_duration_min"]),
                int(topic["prior_reviews"]),
                int(topic["focus_score"]),
                float(topic["sleep_hours"]),
                1 if topic.get("spaced_practice", True) else 0,
                float(topic.get("retention_threshold", 0.80)),
                topic["last_studied_at"],
                now_iso,
            ),
        )
    return {**topic, "user_id": user_id}


def record_topic_review(
    user_id: str,
    topic_id: str,
    *,
    review_entry: dict[str, Any],
    prior_reviews: int,
    study_duration_min: int,
    focus_score: int,
    sleep_hours: float,
    spaced_practice: bool,
    last_studied_at: str,
) -> dict[str, Any] | None:
    ensure_storage()
    with get_connection() as conn:
        cur = conn.execute(
            """
            UPDATE study_topics
            SET prior_reviews = ?,
                study_duration_min = ?,
                focus_score = ?,
                sleep_hours = ?,
                spaced_practice = ?,
                last_studied_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                int(prior_reviews),
                int(study_duration_min),
                int(focus_score),
                float(sleep_hours),
                1 if spaced_practice else 0,
                last_studied_at,
                topic_id,
                user_id,
            ),
        )
        if cur.rowcount == 0:
            return None
        conn.execute(
            """
            INSERT INTO topic_reviews (
                topic_id, user_id, reviewed_at, elapsed_days, recall_score,
                study_duration_min, focus_score, source, attempt_id, quiz_difficulty
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                topic_id,
                user_id,
                review_entry["reviewed_at"],
                float(review_entry["elapsed_days"]),
                float(review_entry["recall_score"]),
                int(review_entry["study_duration_min"]),
                int(review_entry["focus_score"]),
                review_entry.get("source", "manual"),
                review_entry.get("attempt_id"),
                review_entry.get("quiz_difficulty"),
            ),
        )
    return get_topic(user_id, topic_id)


def delete_topic_record(user_id: str, topic_id: str) -> bool:
    ensure_storage()
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM study_topics WHERE id = ? AND user_id = ?",
            (topic_id, user_id),
        )
        return cur.rowcount > 0


def seed_starter_topics_for_user(user_id: str) -> int:
    ensure_storage()
    existing = load_topics(user_id)
    if existing:
        return 0
    starter = default_starter_topics(user_id)
    with get_connection() as conn:
        for topic in starter:
            database._insert_topic_with_reviews(conn, user_id, topic)
    return len(starter)


def load_feedback_records(user_id: str) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM feedback_logs WHERE user_id = ? ORDER BY id ASC",
            (user_id,),
        ).fetchall()
    records: list[dict[str, Any]] = []
    for r in rows:
        item: dict[str, Any] = {
            "difficulty": float(r["difficulty"]),
            "study_duration_min": float(r["study_duration_min"]),
            "prior_reviews": float(r["prior_reviews"]),
            "focus_score": float(r["focus_score"]),
            "sleep_hours": float(r["sleep_hours"]),
            "spaced_practice": float(r["spaced_practice"]),
            "days_since_study": float(r["days_since_study"]),
            "half_life_days": float(r["half_life_days"]),
            "observed_retention": float(r["observed_retention"]),
        }
        if r["source"]:
            item["source"] = r["source"]
        if r["attempt_id"]:
            item["attempt_id"] = r["attempt_id"]
        records.append(item)
    return records


def append_feedback_record(
    user_id: str,
    record: dict[str, Any],
) -> list[dict[str, Any]]:
    ensure_storage()
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO feedback_logs (
                user_id, difficulty, study_duration_min, prior_reviews,
                focus_score, sleep_hours, spaced_practice, days_since_study,
                half_life_days, observed_retention, source, attempt_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                float(record["difficulty"]),
                float(record["study_duration_min"]),
                float(record["prior_reviews"]),
                float(record["focus_score"]),
                float(record["sleep_hours"]),
                float(record["spaced_practice"]),
                float(record["days_since_study"]),
                float(record["half_life_days"]),
                float(record["observed_retention"]),
                record.get("source"),
                record.get("attempt_id"),
                now_iso,
            ),
        )
    return load_feedback_records(user_id)


def _row_to_attempt(row: Any) -> dict[str, Any]:
    return {
        "attempt_id": row["attempt_id"],
        "student_id": row["student_id"],
        "user_id": row["user_id"],
        "subject": row["subject"],
        "subject_id": row["subject_id"],
        "topic_id": row["topic_id"],
        "topic_name": row["topic_name"],
        "study_topic_id": row["study_topic_id"],
        "difficulty": row["difficulty"],
        "total_questions": int(row["total_questions"]),
        "correct_answers": int(row["correct_answers"]),
        "incorrect_answers": int(row["incorrect_answers"]),
        "unanswered_questions": int(row["unanswered_questions"]),
        "score_percentage": float(row["score_percentage"]),
        "time_taken_sec": int(row["time_taken_sec"]),
        "topic_performance": json.loads(row["topic_performance_json"]),
        "responses": json.loads(row["responses_json"]),
        "quiz_ml_features": json.loads(row["quiz_ml_features_json"]),
        "timestamp": row["timestamp"],
        "client_submission_id": row["client_submission_id"],
    }


def load_quiz_attempts(user_id: str) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM quiz_attempts WHERE user_id = ? ORDER BY timestamp ASC",
            (user_id,),
        ).fetchall()
    return [_row_to_attempt(r) for r in rows]


def get_quiz_attempt(user_id: str, attempt_id: str) -> dict[str, Any] | None:
    ensure_storage()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM quiz_attempts WHERE attempt_id = ? AND user_id = ?",
            (attempt_id, user_id),
        ).fetchone()
    return _row_to_attempt(row) if row is not None else None


def append_quiz_attempt(
    user_id: str,
    attempt: dict[str, Any],
) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO quiz_attempts (
                attempt_id, user_id, student_id, subject, subject_id,
                topic_id, topic_name, study_topic_id, difficulty,
                total_questions, correct_answers, incorrect_answers,
                unanswered_questions, score_percentage, time_taken_sec,
                topic_performance_json, responses_json, quiz_ml_features_json,
                timestamp, client_submission_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                attempt["attempt_id"],
                user_id,
                attempt["student_id"],
                attempt["subject"],
                attempt["subject_id"],
                attempt["topic_id"],
                attempt["topic_name"],
                attempt.get("study_topic_id"),
                attempt["difficulty"],
                int(attempt["total_questions"]),
                int(attempt["correct_answers"]),
                int(attempt["incorrect_answers"]),
                int(attempt["unanswered_questions"]),
                float(attempt["score_percentage"]),
                int(attempt["time_taken_sec"]),
                json.dumps(attempt["topic_performance"]),
                json.dumps(attempt["responses"]),
                json.dumps(attempt["quiz_ml_features"]),
                attempt["timestamp"],
                attempt.get("client_submission_id"),
            ),
        )
    return load_quiz_attempts(user_id)


def find_quiz_attempt_by_client_id(
    user_id: str,
    client_submission_id: str | None,
) -> dict[str, Any] | None:
    if not client_submission_id:
        return None
    ensure_storage()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM quiz_attempts WHERE user_id = ? AND client_submission_id = ?",
            (user_id, client_submission_id),
        ).fetchone()
    return _row_to_attempt(row) if row is not None else None


def load_quiz_ml_observations(user_id: str) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT payload_json FROM quiz_ml_observations WHERE user_id = ? ORDER BY id ASC",
            (user_id,),
        ).fetchall()
    return [json.loads(r["payload_json"]) for r in rows]


def append_quiz_ml_observation(
    user_id: str,
    obs: dict[str, Any],
) -> list[dict[str, Any]]:
    ensure_storage()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO quiz_ml_observations (
                attempt_id, user_id, student_id, subject, topic_id,
                study_topic_id, timestamp, observed_retention, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                obs["attempt_id"],
                user_id,
                obs["student_id"],
                obs["subject"],
                obs["topic_id"],
                obs.get("study_topic_id"),
                obs["timestamp"],
                float(obs["observed_retention"]),
                json.dumps(obs),
            ),
        )
    return load_quiz_ml_observations(user_id)


def save_generated_questions(
    user_id: str,
    questions: list[dict[str, Any]],
) -> None:
    ensure_storage()
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        for q in questions:
            conn.execute(
                """
                INSERT INTO generated_questions (
                    question_id, user_id, subject, subject_id, topic_id,
                    topic_name, difficulty, question, options_json,
                    correct_index, explanation, source, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    q["id"],
                    user_id,
                    q["subject"],
                    q["subject_id"],
                    q["topic_id"],
                    q["topic"],
                    q["difficulty"],
                    q["question"],
                    json.dumps(q["options"]),
                    int(q["correct_index"]),
                    q["explanation"],
                    q.get("source", "gemini"),
                    now_iso,
                ),
            )


def get_generated_question(
    user_id: str,
    question_id: str,
) -> dict[str, Any] | None:
    ensure_storage()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT * FROM generated_questions
            WHERE question_id = ? AND user_id = ?
            """,
            (question_id, user_id),
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["question_id"],
        "subject": row["subject"],
        "subject_id": row["subject_id"],
        "topic_id": row["topic_id"],
        "topic": row["topic_name"],
        "difficulty": row["difficulty"],
        "question": row["question"],
        "options": json.loads(row["options_json"]),
        "correct_index": int(row["correct_index"]),
        "explanation": row["explanation"],
        "source": row["source"],
    }


def new_topic_id() -> str:
    return f"topic-{uuid.uuid4().hex[:8]}"


def new_attempt_id() -> str:
    return f"quiz-{uuid.uuid4().hex[:10]}"
