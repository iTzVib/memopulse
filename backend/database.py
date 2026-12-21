"""SQLite SQL database schema and connection management."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
from pathlib import Path
import secrets
import sqlite3
from typing import Any, Iterator

DATA_DIR = Path(__file__).resolve().parent / "data"
DB_PATH = DATA_DIR / "memopulse.db"

DEMO_USER_ID = "user-demo-student"
PBKDF2_ITERATIONS = 120_000


def hash_password(password: str, salt: bytes | None = None) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with a random salt."""
    actual_salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        actual_salt,
        PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${actual_salt.hex()}${digest.hex()}"


def default_starter_topics(user_id: str) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    return [
        {
            "id": f"topic-dsa-trees-{user_id[-6:]}",
            "subject": "Data Structures & Algorithms",
            "topic_name": "Red-Black Trees & Rotations",
            "difficulty": 5,
            "study_duration_min": 55,
            "prior_reviews": 1,
            "focus_score": 4,
            "sleep_hours": 6.5,
            "spaced_practice": True,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=3, hours=4)).isoformat(),
            "review_history": [],
        },
        {
            "id": f"topic-os-deadlocks-{user_id[-6:]}",
            "subject": "Operating Systems",
            "topic_name": "Banker's Algorithm & Deadlocks",
            "difficulty": 3,
            "study_duration_min": 45,
            "prior_reviews": 3,
            "focus_score": 5,
            "sleep_hours": 7.8,
            "spaced_practice": True,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=2)).isoformat(),
            "review_history": [],
        },
        {
            "id": f"topic-ml-backprop-{user_id[-6:]}",
            "subject": "Machine Learning",
            "topic_name": "Backpropagation & Gradient Flow",
            "difficulty": 4,
            "study_duration_min": 65,
            "prior_reviews": 2,
            "focus_score": 4,
            "sleep_hours": 7.0,
            "spaced_practice": True,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=4, hours=12)).isoformat(),
            "review_history": [],
        },
        {
            "id": f"topic-linalg-eigen-{user_id[-6:]}",
            "subject": "Linear Algebra",
            "topic_name": "Eigenvalues & SVD Decomposition",
            "difficulty": 4,
            "study_duration_min": 35,
            "prior_reviews": 0,
            "focus_score": 3,
            "sleep_hours": 5.5,
            "spaced_practice": False,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=3, hours=18)).isoformat(),
            "review_history": [],
        },
        {
            "id": f"topic-dbms-norm-{user_id[-6:]}",
            "subject": "Database Systems",
            "topic_name": "BCNF & Conflict Serializability",
            "difficulty": 3,
            "study_duration_min": 50,
            "prior_reviews": 4,
            "focus_score": 5,
            "sleep_hours": 8.0,
            "spaced_practice": True,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=1)).isoformat(),
            "review_history": [],
        },
        {
            "id": f"topic-cn-tcp-{user_id[-6:]}",
            "subject": "Computer Networks",
            "topic_name": "TCP Congestion Control (AIMD)",
            "difficulty": 3,
            "study_duration_min": 40,
            "prior_reviews": 2,
            "focus_score": 4,
            "sleep_hours": 7.2,
            "spaced_practice": True,
            "retention_threshold": 0.80,
            "last_studied_at": (now - timedelta(days=2, hours=14)).isoformat(),
            "review_history": [],
        },
    ]


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys = ON;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_topics (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    difficulty INTEGER NOT NULL,
    study_duration_min INTEGER NOT NULL,
    prior_reviews INTEGER NOT NULL,
    focus_score INTEGER NOT NULL,
    sleep_hours REAL NOT NULL,
    spaced_practice INTEGER NOT NULL,
    retention_threshold REAL NOT NULL,
    last_studied_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS topic_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id TEXT NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reviewed_at TEXT NOT NULL,
    elapsed_days REAL NOT NULL,
    recall_score REAL NOT NULL,
    study_duration_min INTEGER NOT NULL,
    focus_score INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    attempt_id TEXT,
    quiz_difficulty TEXT
);

CREATE TABLE IF NOT EXISTS feedback_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    difficulty REAL NOT NULL,
    study_duration_min REAL NOT NULL,
    prior_reviews REAL NOT NULL,
    focus_score REAL NOT NULL,
    sleep_hours REAL NOT NULL,
    spaced_practice REAL NOT NULL,
    days_since_study REAL NOT NULL,
    half_life_days REAL NOT NULL,
    observed_retention REAL NOT NULL,
    source TEXT,
    attempt_id TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
    attempt_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    study_topic_id TEXT,
    difficulty TEXT NOT NULL,
    total_questions INTEGER NOT NULL,
    correct_answers INTEGER NOT NULL,
    incorrect_answers INTEGER NOT NULL,
    unanswered_questions INTEGER NOT NULL,
    score_percentage REAL NOT NULL,
    time_taken_sec INTEGER NOT NULL,
    topic_performance_json TEXT NOT NULL,
    responses_json TEXT NOT NULL,
    quiz_ml_features_json TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    client_submission_id TEXT,
    UNIQUE(user_id, client_submission_id)
);

CREATE TABLE IF NOT EXISTS quiz_ml_observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id TEXT NOT NULL REFERENCES quiz_attempts(attempt_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    study_topic_id TEXT,
    timestamp TEXT NOT NULL,
    observed_retention REAL NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS generated_questions (
    question_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    question TEXT NOT NULL,
    options_json TEXT NOT NULL,
    correct_index INTEGER NOT NULL,
    explanation TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'gemini',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_topics_user ON study_topics(user_id);
CREATE INDEX IF NOT EXISTS idx_reviews_topic ON topic_reviews(topic_id);
CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON quiz_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_quiz_obs_user ON quiz_ml_observations(user_id);
CREATE INDEX IF NOT EXISTS idx_gen_questions_user ON generated_questions(user_id);
"""


def _insert_topic_with_reviews(
    conn: sqlite3.Connection,
    user_id: str,
    topic: dict[str, Any],
) -> None:
    now_iso = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT OR IGNORE INTO study_topics (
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
    for rev in topic.get("review_history", []):
        conn.execute(
            """
            INSERT INTO topic_reviews (
                topic_id, user_id, reviewed_at, elapsed_days, recall_score,
                study_duration_min, focus_score, source, attempt_id, quiz_difficulty
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                topic["id"],
                user_id,
                rev["reviewed_at"],
                float(rev["elapsed_days"]),
                float(rev["recall_score"]),
                int(rev["study_duration_min"]),
                int(rev["focus_score"]),
                rev.get("source", "manual"),
                rev.get("attempt_id"),
                rev.get("quiz_difficulty"),
            ),
        )


def init_db(*, seed_demo: bool = True) -> None:
    """Create all SQL tables and optionally seed the demo student account."""
    with get_connection() as conn:
        conn.executescript(SCHEMA_SQL)
        if seed_demo:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
            if row["cnt"] == 0:
                conn.execute(
                    """
                    INSERT INTO users (id, username, email, full_name, password_hash, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        DEMO_USER_ID,
                        "demo",
                        "demo@memopulse.edu",
                        "Demo Student",
                        hash_password("demo1234"),
                        datetime.now(timezone.utc).isoformat(),
                    ),
                )
                for topic in default_starter_topics(DEMO_USER_ID):
                    _insert_topic_with_reviews(conn, DEMO_USER_ID, topic)
