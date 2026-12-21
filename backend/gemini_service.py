"""Gemini API integration for dynamic topic-based MCQ quiz generation and AI explainers."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import random
import re
from typing import Any
import uuid

from dotenv import load_dotenv
import httpx

from storage import save_generated_questions

VALID_DIFFICULTIES = ("Easy", "Medium", "Hard")
DIFFICULTY_NUMERIC = {"Easy": 1.0, "Medium": 3.0, "Hard": 5.0}


def slugify_subject(subject: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", subject.lower()).strip("-")


def make_option_key(question_id: str, option_index: int) -> str:
    """Deterministic opaque key for an answer option so correct_index is never leaked."""
    digest = hashlib.sha256(f"{question_id}:{option_index}".encode("utf-8")).hexdigest()
    return f"opt_{digest[:10]}"

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(ENV_PATH)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
    "gemma-4-26b-a4b-it",
]

MCQ_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "questions": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "question": {"type": "STRING"},
                    "options": {
                        "type": "ARRAY",
                        "items": {"type": "STRING"},
                    },
                    "correct_index": {"type": "INTEGER"},
                    "explanation": {"type": "STRING"},
                    "topic_name": {"type": "STRING"},
                },
                "required": [
                    "question",
                    "options",
                    "correct_index",
                    "explanation",
                    "topic_name",
                ],
            },
        }
    },
    "required": ["questions"],
}


class GeminiGenerationError(RuntimeError):
    """Raised when Gemini API cannot generate a valid response."""

    def __init__(self, message: str, *, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def get_gemini_api_key() -> str:
    load_dotenv(ENV_PATH, override=False)
    return (os.environ.get("GEMINI_API_KEY") or "").strip()


def _extract_json_payload(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, list):
            return {"questions": parsed}
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if match:
            parsed = json.loads(match.group(0))
            if isinstance(parsed, dict):
                return parsed
    raise ValueError("Gemini response did not contain valid JSON.")


def _validate_questions(
    raw_questions: list[dict[str, Any]],
    *,
    fallback_topic_name: str,
) -> list[dict[str, Any]]:
    validated: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()

    for q in raw_questions:
        if not isinstance(q, dict):
            continue
        prompt = str(q.get("question") or "").strip()
        options = q.get("options")
        correct_idx = q.get("correct_index")
        explanation = str(q.get("explanation") or "").strip()
        q_topic = str(q.get("topic_name") or fallback_topic_name).strip() or fallback_topic_name

        if not prompt or prompt.lower() in seen_prompts:
            continue
        if not isinstance(options, list) or len(options) != 4:
            continue
        clean_options = [str(o).strip() for o in options]
        if any(not o for o in clean_options) or len(set(clean_options)) < 4:
            continue
        if not isinstance(correct_idx, int) or correct_idx < 0 or correct_idx > 3:
            continue
        if not explanation:
            explanation = f"The correct answer is '{clean_options[correct_idx]}'."

        seen_prompts.add(prompt.lower())
        validated.append(
            {
                "question": prompt,
                "options": clean_options,
                "correct_index": correct_idx,
                "explanation": explanation,
                "topic_name": q_topic,
            }
        )

    return validated


def _call_gemini_json(
    api_key: str,
    model_name: str,
    prompt_text: str,
    *,
    response_schema: dict[str, Any] | None = None,
    temperature: float = 0.5,
) -> dict[str, Any]:
    url = f"{GEMINI_API_BASE}/{model_name}:generateContent"
    use_schema = bool(response_schema) and not model_name.startswith("gemma-")

    generation_config: dict[str, Any] = {
        "temperature": temperature,
    }
    if use_schema:
        generation_config["responseMimeType"] = "application/json"
        generation_config["responseSchema"] = response_schema

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt_text}]}],
        "generationConfig": generation_config,
    }

    try:
        with httpx.Client(timeout=40.0) as client:
            resp = client.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                },
                json=payload,
            )
    except httpx.TimeoutException as exc:
        raise GeminiGenerationError(
            f"Gemini API timed out while generating content ({model_name}). Please try again.",
            status_code=504,
        ) from exc
    except httpx.RequestError as exc:
        raise GeminiGenerationError(
            "Unable to reach Gemini API. Check your internet connection and try again.",
            status_code=503,
        ) from exc

    if resp.status_code == 429:
        raise GeminiGenerationError(
            "Gemini API rate limit reached. Please wait a moment and try again.",
            status_code=429,
        )
    if resp.status_code in (401, 403):
        raise GeminiGenerationError(
            "Gemini API authentication failed. Please check GEMINI_API_KEY on the backend.",
            status_code=502,
        )
    if resp.status_code >= 400:
        detail = resp.text[:300]
        try:
            err_json = resp.json()
            detail = err_json.get("error", {}).get("message", detail)
        except Exception:
            pass
        raise GeminiGenerationError(
            f"{model_name} HTTP {resp.status_code}: {detail}",
            status_code=503 if resp.status_code == 503 else 502,
        )

    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        raise GeminiGenerationError(f"{model_name} returned no candidates.")

    parts = candidates[0].get("content", {}).get("parts") or []
    text = "".join(str(p.get("text", "")) for p in parts).strip()
    if not text:
        raise GeminiGenerationError(f"{model_name} returned empty text.")

    return _extract_json_payload(text)


def _call_gemini_model(
    api_key: str,
    model_name: str,
    prompt_text: str,
) -> list[dict[str, Any]]:
    parsed = _call_gemini_json(
        api_key,
        model_name,
        prompt_text,
        response_schema=MCQ_RESPONSE_SCHEMA,
        temperature=0.7,
    )
    raw_questions = parsed.get("questions")
    if not isinstance(raw_questions, list):
        raise GeminiGenerationError(f"{model_name} JSON missing 'questions' array.")
    return raw_questions


def generate_quiz_questions(
    *,
    user_id: str,
    subject: str,
    difficulty: str,
    count: int,
    topic_id: str | None = None,
    topic_name: str | None = None,
    tracked_topic: dict[str, Any] | None = None,
    custom_topic: str | None = None,
) -> dict[str, Any]:
    """Generate fresh MCQs via Gemini API for the requested topic and persist answer keys in SQL."""
    if difficulty not in VALID_DIFFICULTIES:
        raise ValueError(f"Invalid difficulty: {difficulty}")
    if count < 1 or count > 20:
        raise ValueError("Question count must be between 1 and 20.")

    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiGenerationError(
            "GEMINI_API_KEY is not configured on the backend."
        )

    clean_subject = subject.strip()
    subject_id = slugify_subject(clean_subject)

    if custom_topic and custom_topic.strip():
        resolved_topic_name = custom_topic.strip()
        effective_topic_id = f"custom-{slugify_subject(resolved_topic_name) or 'topic'}"
        scope_instruction = (
            f"Focus strictly on the specific topic '{resolved_topic_name}' within '{clean_subject}'."
        )
    elif tracked_topic is not None:
        effective_topic_id = tracked_topic["id"]
        resolved_topic_name = tracked_topic["topic_name"]
        scope_instruction = (
            f"Focus strictly on the study topic '{resolved_topic_name}' within '{clean_subject}'."
        )
    elif topic_id and topic_id not in ("subject-level", "all"):
        effective_topic_id = topic_id
        resolved_topic_name = (topic_name or topic_id).strip()
        scope_instruction = (
            f"Focus strictly on the topic '{resolved_topic_name}' within '{clean_subject}'."
        )
    else:
        effective_topic_id = "subject-level"
        resolved_topic_name = "Subject-Level Quiz (All Topics)"
        scope_instruction = (
            f"Cover a balanced mix of core university-level subtopics across '{clean_subject}'. "
            "Set each question's 'topic_name' to its specific subtopic name."
        )

    difficulty_guidance = {
        "Easy": "foundational concepts, core definitions, and straightforward applications",
        "Medium": "conceptual understanding, mechanism analysis, trade-offs, and problem solving",
        "Hard": "deep edge cases, multi-step reasoning, subtle pitfalls, and advanced analysis",
    }[difficulty]

    prompt = (
        f"You are an expert university professor creating an active-recall quiz.\n"
        f"Subject: {clean_subject}\n"
        f"Scope: {scope_instruction}\n"
        f"Difficulty: {difficulty} ({difficulty_guidance})\n"
        f"Number of questions: {count}\n\n"
        "Requirements:\n"
        f"- Generate exactly {count} distinct multiple-choice questions.\n"
        "- Each question must have exactly 4 plausible, distinct answer options (no 'All of the above' or 'None of the above').\n"
        "- 'correct_index' must be the 0-based integer index (0, 1, 2, or 3) of the single correct option in 'options'.\n"
        "- 'explanation' must concisely explain why the correct option is right.\n"
        f"- 'topic_name' should name the topic tested (e.g., '{resolved_topic_name}').\n"
        "- Return ONLY valid JSON matching the schema: {\"questions\": [...]}.\n"
    )

    errors: list[str] = []
    validated: list[dict[str, Any]] = []
    model_used = GEMINI_MODELS[0]

    for model_name in GEMINI_MODELS:
        try:
            raw = _call_gemini_model(api_key, model_name, prompt)
            candidate_qs = _validate_questions(
                raw,
                fallback_topic_name=(
                    resolved_topic_name
                    if effective_topic_id != "subject-level"
                    else clean_subject
                ),
            )
            if len(candidate_qs) >= min(count, 1):
                validated = candidate_qs[:count]
                model_used = model_name
                break
            errors.append(f"{model_name}: returned insufficient valid questions ({len(candidate_qs)})")
        except Exception as exc:
            errors.append(str(exc))

    if not validated:
        raise GeminiGenerationError(
            "Unable to generate questions via Gemini API right now. "
            + (" | ".join(errors[-2:]) if errors else "")
        )

    db_records: list[dict[str, Any]] = []
    serialized_questions: list[dict[str, Any]] = []

    for idx, item in enumerate(validated, start=1):
        qid = f"gem-{uuid.uuid4().hex[:12]}"
        q_topic_name = item["topic_name"]
        q_topic_id = (
            effective_topic_id
            if effective_topic_id != "subject-level"
            else (slugify_subject(q_topic_name) or "general")
        )

        # Shuffle options on the backend before persisting/returning
        perm = [0, 1, 2, 3]
        random.shuffle(perm)
        shuffled_options = [item["options"][p] for p in perm]
        new_correct_index = perm.index(item["correct_index"])

        db_records.append(
            {
                "id": qid,
                "subject": clean_subject,
                "subject_id": subject_id,
                "topic_id": q_topic_id,
                "topic": q_topic_name,
                "difficulty": difficulty,
                "question": item["question"],
                "options": shuffled_options,
                "correct_index": new_correct_index,
                "explanation": item["explanation"],
                "source": "gemini",
            }
        )

        serialized_questions.append(
            {
                "number": idx,
                "question_id": qid,
                "subject": clean_subject,
                "subject_id": subject_id,
                "topic_id": q_topic_id,
                "topic_name": q_topic_name,
                "difficulty": difficulty,
                "question": item["question"],
                "source": "gemini",
                "options": [
                    {
                        "option_key": make_option_key(qid, opt_idx),
                        "text": opt_text,
                    }
                    for opt_idx, opt_text in enumerate(shuffled_options)
                ],
            }
        )

    save_generated_questions(user_id, db_records)

    return {
        "subject": clean_subject,
        "subject_id": subject_id,
        "topic_id": effective_topic_id,
        "topic_name": resolved_topic_name,
        "difficulty": difficulty,
        "requested_count": count,
        "returned_count": len(serialized_questions),
        "exact_match_count": len(serialized_questions),
        "source": "gemini",
        "model_used": model_used,
        "questions": serialized_questions,
    }


ANSWER_EXPLAINER_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "why_incorrect": {"type": "STRING"},
        "why_correct": {"type": "STRING"},
        "key_takeaway": {"type": "STRING"},
    },
    "required": ["why_incorrect", "why_correct", "key_takeaway"],
}

TOPIC_EXPLAINER_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING"},
        "key_concepts": {"type": "ARRAY", "items": {"type": "STRING"}},
        "worked_example": {"type": "STRING"},
        "common_pitfall": {"type": "STRING"},
        "recall_tip": {"type": "STRING"},
    },
    "required": [
        "summary",
        "key_concepts",
        "worked_example",
        "common_pitfall",
        "recall_tip",
    ],
}


def explain_wrong_answer(
    *,
    subject: str,
    topic_name: str,
    question: str,
    options: list[str] | None,
    selected_answer: str | None,
    correct_answer: str,
    is_unanswered: bool = False,
    follow_up_question: str | None = None,
) -> dict[str, Any]:
    """Use Gemini to explain why a student's answer was incorrect and clarify the concept."""
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiGenerationError("GEMINI_API_KEY is not configured on the backend.")

    options_block = (
        "\n".join(f"  - {opt}" for opt in options)
        if options
        else "  (Original options not stored)"
    )
    student_line = (
        "Student left the question unanswered."
        if is_unanswered or not selected_answer
        else f"Student selected: {selected_answer}"
    )
    followup_line = (
        f"\nStudent's specific follow-up question: {follow_up_question.strip()}"
        if follow_up_question and follow_up_question.strip()
        else ""
    )

    prompt = (
        "You are an encouraging, crystal-clear university tutor helping a student learn from a quiz.\n"
        f"Subject: {subject}\n"
        f"Topic: {topic_name}\n"
        f"Question: {question}\n"
        f"Options:\n{options_block}\n"
        f"{student_line}\n"
        f"Correct answer: {correct_answer}{followup_line}\n\n"
        "Respond with ONLY valid JSON matching:\n"
        "{\n"
        '  "why_incorrect": "Explain specifically why the student\'s choice is wrong (or why this question is easy to miss if unanswered).",\n'
        '  "why_correct": "Clear, intuitive explanation of why the correct answer is right.",\n'
        '  "key_takeaway": "A concise 1-2 sentence rule or memory hook to remember this concept."\n'
        "}\n"
    )

    errors: list[str] = []
    for model_name in GEMINI_MODELS:
        try:
            parsed = _call_gemini_json(
                api_key,
                model_name,
                prompt,
                response_schema=ANSWER_EXPLAINER_SCHEMA,
                temperature=0.4,
            )
            why_incorrect = str(parsed.get("why_incorrect") or "").strip()
            why_correct = str(parsed.get("why_correct") or "").strip()
            key_takeaway = str(parsed.get("key_takeaway") or "").strip()
            if why_incorrect and why_correct and key_takeaway:
                return {
                    "why_incorrect": why_incorrect,
                    "why_correct": why_correct,
                    "key_takeaway": key_takeaway,
                    "model_used": model_name,
                }
            errors.append(f"{model_name}: incomplete explanation fields")
        except Exception as exc:
            errors.append(str(exc))

    raise GeminiGenerationError(
        "Unable to generate answer explanation via Gemini API right now. "
        + (" | ".join(errors[-2:]) if errors else "")
    )


def explain_topic(
    *,
    subject: str,
    topic_name: str,
    focus_question: str | None = None,
) -> dict[str, Any]:
    """Use Gemini to explain any study topic clearly for revision."""
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiGenerationError("GEMINI_API_KEY is not configured on the backend.")

    focus_line = (
        f"\nStudent's specific question / confusion: {focus_question.strip()}"
        if focus_question and focus_question.strip()
        else ""
    )

    prompt = (
        "You are an expert university tutor helping a student revise a topic they are forgetting.\n"
        f"Subject: {subject}\n"
        f"Topic: {topic_name}{focus_line}\n\n"
        "Respond with ONLY valid JSON matching:\n"
        "{\n"
        '  "summary": "2-3 sentence intuitive overview of the topic.",\n'
        '  "key_concepts": ["3 to 5 crisp, high-yield bullet points"],\n'
        '  "worked_example": "A concrete mini example, trace, or real-world analogy.",\n'
        '  "common_pitfall": "The #1 mistake students make on this topic and how to avoid it.",\n'
        '  "recall_tip": "A quick active-recall self-test question or memory cue."\n'
        "}\n"
    )

    errors: list[str] = []
    for model_name in GEMINI_MODELS:
        try:
            parsed = _call_gemini_json(
                api_key,
                model_name,
                prompt,
                response_schema=TOPIC_EXPLAINER_SCHEMA,
                temperature=0.45,
            )
            summary = str(parsed.get("summary") or "").strip()
            raw_concepts = parsed.get("key_concepts")
            concepts = (
                [str(c).strip() for c in raw_concepts if str(c).strip()]
                if isinstance(raw_concepts, list)
                else []
            )
            worked_example = str(parsed.get("worked_example") or "").strip()
            common_pitfall = str(parsed.get("common_pitfall") or "").strip()
            recall_tip = str(parsed.get("recall_tip") or "").strip()
            if summary and concepts and worked_example:
                return {
                    "subject": subject,
                    "topic_name": topic_name,
                    "summary": summary,
                    "key_concepts": concepts[:6],
                    "worked_example": worked_example,
                    "common_pitfall": common_pitfall or "Watch edge cases and definitions carefully.",
                    "recall_tip": recall_tip or f"Try explaining {topic_name} in your own words without notes.",
                    "model_used": model_name,
                }
            errors.append(f"{model_name}: incomplete topic explanation")
        except Exception as exc:
            errors.append(str(exc))

    raise GeminiGenerationError(
        "Unable to generate topic explanation via Gemini API right now. "
        + (" | ".join(errors[-2:]) if errors else "")
    )
