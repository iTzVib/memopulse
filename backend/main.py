"""FastAPI backend for the Student Memory Decay Analyzer."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import threading
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from auth import (
    extract_bearer_token,
    get_current_user,
    get_optional_user,
    login_user,
    logout_session,
    register_user,
)
from database import init_db
from gemini_service import (
    GeminiGenerationError,
    explain_topic,
    explain_wrong_answer,
    generate_quiz_questions,
    get_gemini_api_key,
)
from ml import MemoryDecayModel, SUBJECTS
from quiz_service import (
    build_quiz_history_summary,
    build_topic_quiz_performance,
    compute_causal_quiz_features,
    get_quiz_attempt_detail,
    score_and_persist_quiz,
)
from storage import (
    append_feedback_record,
    create_topic_record,
    delete_topic_record,
    get_topic,
    load_feedback_records,
    load_quiz_attempts,
    load_quiz_ml_observations,
    load_topics,
    new_topic_id,
    record_topic_review,
    seed_starter_topics_for_user,
)

app = FastAPI(
    title="MemoPulse ML — Student Memory Decay Analyzer",
    version="2.0.0",
    description="Machine learning API for personalized student forgetting curves, SQL multi-user accounts, and Gemini-powered active recall quizzes.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://memo-pulse-two.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize SQLite schema & demo data on startup
init_db()

# Shared baseline model (read-only for users with no personal observations yet)
_baseline_model = MemoryDecayModel()
_user_models: dict[str, MemoryDecayModel] = {}
_model_lock = threading.Lock()


def get_model_for_user(user_id: str) -> MemoryDecayModel:
    with _model_lock:
        cached = _user_models.get(user_id)
        if cached is not None:
            return cached

    feedback = load_feedback_records(user_id)
    quiz_obs = load_quiz_ml_observations(user_id)
    if not feedback and not quiz_obs:
        return _baseline_model

    user_model = MemoryDecayModel()
    user_model.train(extra_records=feedback, quiz_observations=quiz_obs)
    with _model_lock:
        _user_models[user_id] = user_model
    return user_model


def get_writable_model_for_user(user_id: str) -> MemoryDecayModel:
    with _model_lock:
        existing = _user_models.get(user_id)
        if existing is not None:
            return existing
        user_model = MemoryDecayModel()
        _user_models[user_id] = user_model
        return user_model


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    email: str = Field(..., min_length=5, max_length=120)
    full_name: str = Field(..., min_length=2, max_length=80)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


class PredictRequest(BaseModel):
    subject: str = Field(default="Machine Learning")
    topic_name: str = Field(default="Simulated Topic")
    difficulty: int = Field(default=3, ge=1, le=5)
    study_duration_min: int = Field(default=45, ge=5, le=240)
    prior_reviews: int = Field(default=1, ge=0, le=30)
    focus_score: int = Field(default=4, ge=1, le=5)
    sleep_hours: float = Field(default=7.0, ge=3.0, le=12.0)
    spaced_practice: bool = Field(default=True)
    days_since_study: float = Field(default=2.0, ge=0.0, le=60.0)
    retention_threshold: float = Field(default=0.80, ge=0.50, le=0.95)


class CreateTopicRequest(BaseModel):
    subject: str = Field(..., min_length=2, max_length=80)
    topic_name: str = Field(..., min_length=2, max_length=120)
    difficulty: int = Field(default=3, ge=1, le=5)
    study_duration_min: int = Field(default=45, ge=5, le=240)
    prior_reviews: int = Field(default=0, ge=0, le=30)
    focus_score: int = Field(default=4, ge=1, le=5)
    sleep_hours: float = Field(default=7.0, ge=3.0, le=12.0)
    spaced_practice: bool = Field(default=True)
    retention_threshold: float = Field(default=0.80, ge=0.50, le=0.95)
    days_ago: float = Field(default=0.0, ge=0.0, le=45.0)


class ReviewLogRequest(BaseModel):
    recall_score: float = Field(..., ge=0.05, le=1.0)
    study_duration_min: int = Field(default=25, ge=5, le=180)
    focus_score: int = Field(default=4, ge=1, le=5)
    sleep_hours: float = Field(default=7.2, ge=3.0, le=12.0)


class QuizAnswerItem(BaseModel):
    question_id: str = Field(..., min_length=1, max_length=80)
    selected_option_key: str | None = Field(default=None, max_length=64)


class QuizSubmitRequest(BaseModel):
    subject: str = Field(..., min_length=2, max_length=80)
    topic_id: str = Field(default="subject-level", min_length=1, max_length=120)
    topic_name: str = Field(default="Subject-Level Quiz (All Topics)", min_length=1, max_length=140)
    study_topic_id: str | None = Field(default=None, max_length=80)
    difficulty: str = Field(..., pattern="^(Easy|Medium|Hard)$")
    time_taken_sec: int = Field(default=1, ge=1, le=14400)
    responses: list[QuizAnswerItem] = Field(..., min_length=1, max_length=50)
    client_submission_id: str | None = Field(default=None, max_length=80)


class ExplainAnswerRequest(BaseModel):
    subject: str = Field(..., min_length=2, max_length=80)
    topic_name: str = Field(..., min_length=1, max_length=160)
    question: str = Field(..., min_length=3, max_length=2000)
    options: list[str] | None = Field(default=None)
    selected_answer: str | None = Field(default=None, max_length=500)
    correct_answer: str = Field(..., min_length=1, max_length=500)
    is_unanswered: bool = Field(default=False)
    follow_up_question: str | None = Field(default=None, max_length=500)


class ExplainTopicRequest(BaseModel):
    subject: str = Field(..., min_length=2, max_length=80)
    topic_name: str = Field(..., min_length=2, max_length=160)
    focus_question: str | None = Field(default=None, max_length=500)


def _enrich_topic(
    topic: dict[str, Any],
    *,
    model_service: MemoryDecayModel,
    quiz_attempts: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    last_dt = datetime.fromisoformat(topic["last_studied_at"])
    if last_dt.tzinfo is None:
        last_dt = last_dt.replace(tzinfo=timezone.utc)
    days_since = max(0.0, (now - last_dt).total_seconds() / 86400.0)

    quiz_features = None
    if quiz_attempts is not None and model_service.quiz_model_adopted:
        diff_label = (
            "Easy"
            if topic["difficulty"] <= 2
            else ("Hard" if topic["difficulty"] >= 4 else "Medium")
        )
        quiz_features = compute_causal_quiz_features(
            quiz_attempts,
            subject=topic["subject"],
            topic_id=topic["id"],
            difficulty=diff_label,
            reference_dt=now,
            fallback_last_studied_dt=last_dt,
        )

    analysis = model_service.analyze_memory_decay(
        difficulty=topic["difficulty"],
        study_duration_min=topic["study_duration_min"],
        prior_reviews=topic["prior_reviews"],
        focus_score=topic["focus_score"],
        sleep_hours=topic["sleep_hours"],
        spaced_practice=bool(topic["spaced_practice"]),
        days_since_study=round(days_since, 2),
        retention_threshold=float(topic.get("retention_threshold", 0.80)),
        reference_date=now,
        quiz_features=quiz_features,
    )

    return {
        **topic,
        "days_since_study": round(days_since, 2),
        "needs_urgent_revision_50": analysis["current_retention_pct"] <= 50.0,
        "analysis": analysis,
    }


# ---------------------------------------------------------------------------
# Health & Authentication Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "database": "sqlite",
        "gemini_configured": bool(get_gemini_api_key()),
        "model_ready": _baseline_model.half_life_model is not None,
        "dataset_size": _baseline_model.metrics_summary.get("dataset_size", 0),
    }


@app.post("/api/auth/register", status_code=201)
def auth_register(payload: RegisterRequest) -> dict[str, Any]:
    return register_user(
        username=payload.username,
        email=payload.email,
        full_name=payload.full_name,
        password=payload.password,
    )


@app.post("/api/auth/login")
def auth_login(payload: LoginRequest) -> dict[str, Any]:
    return login_user(identifier=payload.identifier, password=payload.password)


@app.post("/api/auth/logout")
def auth_logout(authorization: str | None = Header(default=None)) -> dict[str, str]:
    token = extract_bearer_token(authorization)
    logout_session(token)
    return {"message": "Signed out"}


@app.get("/api/auth/me")
def auth_me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": current_user}


# ---------------------------------------------------------------------------
# Subjects, ML Metrics, and Decay Simulator
# ---------------------------------------------------------------------------


@app.get("/api/subjects")
def list_subjects(
    current_user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, list[str]]:
    merged = list(SUBJECTS)
    if current_user is not None:
        for t in load_topics(current_user["id"]):
            subj = t.get("subject", "").strip()
            if subj and subj not in merged:
                merged.append(subj)
    return {"subjects": merged}


@app.get("/api/model/metrics")
def get_model_metrics(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return get_model_for_user(current_user["id"]).metrics_summary


@app.post("/api/model/retrain")
def retrain_model(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    feedback = load_feedback_records(user_id)
    quiz_obs = load_quiz_ml_observations(user_id)
    user_model = get_writable_model_for_user(user_id)
    summary = user_model.train(extra_records=feedback, quiz_observations=quiz_obs)
    return {"message": "Model retrained successfully", "metrics": summary}


@app.post("/api/predict")
def predict_decay(
    payload: PredictRequest,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    model_service = (
        get_model_for_user(current_user["id"]) if current_user else _baseline_model
    )
    analysis = model_service.analyze_memory_decay(
        difficulty=payload.difficulty,
        study_duration_min=payload.study_duration_min,
        prior_reviews=payload.prior_reviews,
        focus_score=payload.focus_score,
        sleep_hours=payload.sleep_hours,
        spaced_practice=payload.spaced_practice,
        days_since_study=payload.days_since_study,
        retention_threshold=payload.retention_threshold,
    )
    return {
        "input": payload.model_dump(),
        "analysis": analysis,
    }


# ---------------------------------------------------------------------------
# User-Scoped Study Topics Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/topics")
def get_topics(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    user_model = get_model_for_user(user_id)
    topics = load_topics(user_id)
    attempts = load_quiz_attempts(user_id)
    enriched = [
        _enrich_topic(t, model_service=user_model, quiz_attempts=attempts)
        for t in topics
    ]
    enriched.sort(key=lambda item: item["analysis"]["current_retention_pct"])

    total = len(enriched)
    avg_retention = (
        round(sum(t["analysis"]["current_retention_pct"] for t in enriched) / total, 1)
        if total
        else 0.0
    )
    avg_half_life = (
        round(
            sum(t["analysis"]["predicted_half_life_days"] for t in enriched) / total, 2
        )
        if total
        else 0.0
    )
    due_count = sum(
        1
        for t in enriched
        if t["analysis"]["status"] in ("Critical Decay", "Review Soon")
    )
    urgent_50_count = sum(
        1 for t in enriched if t["analysis"]["current_retention_pct"] <= 50.0
    )

    return {
        "summary": {
            "total_topics": total,
            "avg_retention_pct": avg_retention,
            "avg_half_life_days": avg_half_life,
            "topics_needing_review": due_count,
            "topics_at_or_below_50_pct": urgent_50_count,
        },
        "topics": enriched,
    }


@app.post("/api/topics", status_code=201)
def create_topic(
    payload: CreateTopicRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    user_model = get_model_for_user(user_id)
    last_dt = datetime.now(timezone.utc) - timedelta(days=payload.days_ago)

    new_topic = {
        "id": new_topic_id(),
        "subject": payload.subject.strip(),
        "topic_name": payload.topic_name.strip(),
        "difficulty": payload.difficulty,
        "study_duration_min": payload.study_duration_min,
        "prior_reviews": payload.prior_reviews,
        "focus_score": payload.focus_score,
        "sleep_hours": payload.sleep_hours,
        "spaced_practice": payload.spaced_practice,
        "retention_threshold": payload.retention_threshold,
        "last_studied_at": last_dt.isoformat(),
        "review_history": [],
    }
    created = create_topic_record(user_id, new_topic)
    return {"topic": _enrich_topic(created, model_service=user_model)}


@app.post("/api/topics/seed-demo")
def seed_demo_topics(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    count = seed_starter_topics_for_user(current_user["id"])
    return {"seeded": count}


@app.post("/api/topics/{topic_id}/review")
def log_topic_review(
    topic_id: str,
    payload: ReviewLogRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    topic = get_topic(user_id, topic_id)
    if topic is None:
        raise HTTPException(status_code=404, detail="Topic not found")

    now = datetime.now(timezone.utc)
    last_dt = datetime.fromisoformat(topic["last_studied_at"])
    if last_dt.tzinfo is None:
        last_dt = last_dt.replace(tzinfo=timezone.utc)
    elapsed_days = max(0.2, (now - last_dt).total_seconds() / 86400.0)

    clamped_recall = min(max(payload.recall_score, 0.08), 0.98)
    inferred_hl = min(max(-elapsed_days / math.log2(clamped_recall), 0.5), 60.0)

    feedback_row = {
        "difficulty": float(topic["difficulty"]),
        "study_duration_min": float(topic["study_duration_min"]),
        "prior_reviews": float(topic["prior_reviews"]),
        "focus_score": float(topic["focus_score"]),
        "sleep_hours": float(topic["sleep_hours"]),
        "spaced_practice": 1.0 if topic["spaced_practice"] else 0.0,
        "days_since_study": round(elapsed_days, 2),
        "half_life_days": round(inferred_hl, 3),
        "observed_retention": round(clamped_recall, 4),
        "source": "manual",
    }
    all_feedback = append_feedback_record(user_id, feedback_row)

    review_entry = {
        "reviewed_at": now.isoformat(),
        "elapsed_days": round(elapsed_days, 2),
        "recall_score": round(clamped_recall, 2),
        "study_duration_min": payload.study_duration_min,
        "focus_score": payload.focus_score,
        "source": "manual",
    }
    new_prior_reviews = int(topic["prior_reviews"]) + (
        1 if clamped_recall >= 0.55 else 0
    )
    updated_topic = record_topic_review(
        user_id,
        topic_id,
        review_entry=review_entry,
        prior_reviews=new_prior_reviews,
        study_duration_min=payload.study_duration_min,
        focus_score=payload.focus_score,
        sleep_hours=payload.sleep_hours,
        spaced_practice=elapsed_days >= 0.75,
        last_studied_at=now.isoformat(),
    )

    quiz_obs = load_quiz_ml_observations(user_id)
    user_model = get_writable_model_for_user(user_id)
    user_model.train(extra_records=all_feedback, quiz_observations=quiz_obs)

    return {
        "message": "Review logged and ML model updated with live recall observation",
        "topic": _enrich_topic(updated_topic, model_service=user_model),
        "metrics": user_model.metrics_summary,
    }


@app.delete("/api/topics/{topic_id}")
def delete_topic(
    topic_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    deleted = delete_topic_record(current_user["id"], topic_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Topic not found")
    return {"message": "Topic deleted"}


# ---------------------------------------------------------------------------
# Quiz & Gemini Dynamic Question Generation Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/quiz/questions")
def get_quiz_questions(
    subject: str = Query(..., min_length=2),
    topic_id: str | None = Query(default=None),
    topic_name: str | None = Query(default=None),
    custom_topic: str | None = Query(default=None),
    difficulty: str = Query(default="Medium"),
    count: int = Query(default=5, ge=1, le=20),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    topics = load_topics(user_id)
    tracked_topic = (
        next((t for t in topics if t["id"] == topic_id), None)
        if topic_id and topic_id not in ("subject-level", "all")
        else None
    )

    try:
        return generate_quiz_questions(
            user_id=user_id,
            subject=subject,
            difficulty=difficulty,
            count=count,
            topic_id=topic_id,
            topic_name=topic_name,
            tracked_topic=tracked_topic,
            custom_topic=custom_topic,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiGenerationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/quiz/submit")
def submit_quiz(
    payload: QuizSubmitRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    user_id = current_user["id"]
    user_model = get_writable_model_for_user(user_id)
    try:
        return score_and_persist_quiz(
            user_id=user_id,
            subject=payload.subject,
            topic_id=payload.topic_id,
            topic_name=payload.topic_name,
            study_topic_id=payload.study_topic_id,
            difficulty=payload.difficulty,
            time_taken_sec=payload.time_taken_sec,
            responses_input=[r.model_dump() for r in payload.responses],
            client_submission_id=payload.client_submission_id,
            model_service=user_model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/quiz/history")
def get_quiz_history(
    subject: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return build_quiz_history_summary(
        user_id=current_user["id"],
        subject=subject,
        limit=limit,
    )


@app.get("/api/quiz/history/{attempt_id}")
def get_quiz_attempt_by_id(
    attempt_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    attempt = get_quiz_attempt_detail(
        user_id=current_user["id"],
        attempt_id=attempt_id,
    )
    if attempt is None:
        raise HTTPException(status_code=404, detail="Quiz assessment not found.")
    return {"attempt": attempt}


@app.get("/api/quiz/performance/topics")
def get_quiz_topic_performance(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return build_topic_quiz_performance(user_id=current_user["id"])


# ---------------------------------------------------------------------------
# AI Explainer Endpoints (Wrong Answers & Any Topic)
# ---------------------------------------------------------------------------


@app.post("/api/explain/answer")
def api_explain_answer(
    payload: ExplainAnswerRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return explain_wrong_answer(
            subject=payload.subject.strip(),
            topic_name=payload.topic_name.strip(),
            question=payload.question.strip(),
            options=payload.options,
            selected_answer=payload.selected_answer,
            correct_answer=payload.correct_answer.strip(),
            is_unanswered=payload.is_unanswered,
            follow_up_question=payload.follow_up_question,
        )
    except GeminiGenerationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/explain/topic")
def api_explain_topic(
    payload: ExplainTopicRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        return explain_topic(
            subject=payload.subject.strip(),
            topic_name=payload.topic_name.strip(),
            focus_question=payload.focus_question,
        )
    except GeminiGenerationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
