import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FlaskConical,
  HelpCircle,
  History,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";
import { api } from "../api";

const DIFFICULTIES = ["Easy", "Medium", "Hard"];
const QUESTION_COUNTS = [5, 10, 15];
const OPTION_LETTERS = ["A", "B", "C", "D"];

function formatDuration(totalSec) {
  const sec = Math.max(0, Math.round(totalSec || 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${String(rem).padStart(2, "0")}s`;
}

function formatClock(totalSec) {
  const sec = Math.max(0, Math.round(totalSec || 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function QuizLabView({
  subjects,
  topics,
  quizHistory,
  initialConfig,
  onQuizCompleted,
  onReturnToDashboard,
  onReviewWeakTopic,
  onExplainTopic,
}) {
  const [stage, setStage] = useState("config"); // "config" | "active" | "results" | "review"
  const [error, setError] = useState("");

  // Configuration state
  const [config, setConfig] = useState({
    subject:
      initialConfig?.subject ||
      subjects[0] ||
      "Data Structures & Algorithms",
    topicId: initialConfig?.topicId || "subject-level",
    topicName: initialConfig?.topicName || "",
    customTopic: "",
    difficulty: initialConfig?.difficulty || "Medium",
    count: initialConfig?.count || 5,
  });

  // Active quiz state
  const [quizSession, setQuizSession] = useState(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState({}); // { [question_id]: option_key }
  const [elapsedSec, setElapsedSec] = useState(0);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showUnansweredModal, setShowUnansweredModal] = useState(false);
  const clientSubmissionIdRef = useRef("");

  // Results & Past Review state
  const [submissionResult, setSubmissionResult] = useState(null);
  const [reviewedAttempt, setReviewedAttempt] = useState(null);
  const [loadingAttemptId, setLoadingAttemptId] = useState(null);
  const [reviewFilter, setReviewFilter] = useState("all");
  const [aiExplanations, setAiExplanations] = useState({});
  const [explainingId, setExplainingId] = useState(null);
  const [explainErrors, setExplainErrors] = useState({});

  useEffect(() => {
    if (initialConfig && stage === "config") {
      setConfig((prev) => ({
        ...prev,
        ...initialConfig,
      }));
    }
  }, [initialConfig, stage]);

  // Quiz timer
  useEffect(() => {
    if (stage !== "active") return undefined;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [stage]);

  const trackedForSubject = useMemo(
    () => topics.filter((t) => t.subject === config.subject),
    [topics, config.subject]
  );

  const availabilityInfo = useMemo(() => {
    if (config.topicId === "custom-topic") {
      const target = config.customTopic.trim();
      return {
        note: target
          ? `Gemini AI will generate ${config.count} fresh ${config.difficulty} MCQs on "${target}" (${config.subject}).`
          : `Enter any custom topic name below and Gemini AI will generate ${config.count} ${config.difficulty} MCQs on demand.`,
      };
    }

    if (config.topicId === "subject-level") {
      return {
        note: `Gemini AI will generate ${config.count} fresh ${config.difficulty} MCQs across core topics in ${config.subject}.`,
      };
    }

    const tracked = trackedForSubject.find((t) => t.id === config.topicId);
    const topicLabel =
      tracked?.topic_name || config.topicName || "the selected topic";

    return {
      note: tracked
        ? `Gemini AI will generate ${config.count} fresh ${config.difficulty} MCQs for "${topicLabel}" and update its recall curve.`
        : `Gemini AI will generate ${config.count} fresh ${config.difficulty} MCQs specifically for "${topicLabel}".`,
    };
  }, [config, trackedForSubject]);

  const startQuiz = async (overrideConfig = null) => {
    const activeCfg = overrideConfig || config;
    if (activeCfg.topicId === "custom-topic" && !activeCfg.customTopic?.trim()) {
      setError("Please enter a custom topic name for Gemini to generate questions.");
      return;
    }
    setError("");
    setStarting(true);
    try {
      const trackedTopic = trackedForSubject.find(
        (t) => t.id === activeCfg.topicId
      );
      const resolvedTopicName =
        trackedTopic?.topic_name || activeCfg.topicName || undefined;

      const res = await api.getQuizQuestions({
        subject: activeCfg.subject,
        topic_id:
          activeCfg.topicId === "custom-topic"
            ? undefined
            : activeCfg.topicId,
        topic_name:
          activeCfg.topicId === "custom-topic"
            ? undefined
            : resolvedTopicName,
        custom_topic:
          activeCfg.topicId === "custom-topic"
            ? activeCfg.customTopic.trim()
            : undefined,
        difficulty: activeCfg.difficulty,
        count: activeCfg.count,
      });
      if (!res.questions || !res.questions.length) {
        throw new Error("No questions available for the selected configuration.");
      }
      clientSubmissionIdRef.current = `sub-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 9)}`;
      setQuizSession({
        ...res,
        requestedStudyTopicId: trackedForSubject.some(
          (t) => t.id === activeCfg.topicId
        )
          ? activeCfg.topicId
          : null,
      });
      setAnswers({});
      setCurrentIdx(0);
      setElapsedSec(0);
      setSubmissionResult(null);
      setShowUnansweredModal(false);
      setReviewFilter("all");
      setStage("active");
    } catch (err) {
      setError(err.message || "Could not start quiz.");
    } finally {
      setStarting(false);
    }
  };

  const unansweredIndices = useMemo(() => {
    if (!quizSession?.questions) return [];
    return quizSession.questions
      .map((q, idx) => (!answers[q.question_id] ? idx : -1))
      .filter((idx) => idx !== -1);
  }, [quizSession, answers]);

  const answeredCount = quizSession
    ? quizSession.questions.length - unansweredIndices.length
    : 0;

  const handleSelectOption = (questionId, optionKey) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: optionKey,
    }));
  };

  const handleClearOption = (questionId) => {
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  const performSubmit = async () => {
    if (!quizSession || submitting) return;
    setSubmitting(true);
    setError("");
    setShowUnansweredModal(false);
    try {
      const payload = {
        subject: quizSession.subject,
        topic_id: quizSession.topic_id || "subject-level",
        topic_name: quizSession.topic_name || "Subject-Level Quiz (All Topics)",
        study_topic_id: quizSession.requestedStudyTopicId || null,
        difficulty: quizSession.difficulty,
        time_taken_sec: Math.max(1, elapsedSec),
        client_submission_id: clientSubmissionIdRef.current,
        responses: quizSession.questions.map((q) => ({
          question_id: q.question_id,
          selected_option_key: answers[q.question_id] || null,
        })),
      };
      const res = await api.submitQuiz(payload);
      setSubmissionResult(res);
      setStage("results");
      if (onQuizCompleted) {
        await onQuizCompleted();
      }
    } catch (err) {
      setError(err.message || "Failed to submit quiz.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestSubmit = () => {
    if (submitting) return;
    if (unansweredIndices.length > 0) {
      setShowUnansweredModal(true);
      return;
    }
    performSubmit();
  };

  const handleSubjectChange = (newSubject) => {
    setConfig((prev) => ({
      ...prev,
      subject: newSubject,
      topicId: "subject-level",
      topicName: "",
    }));
  };

  const currentQuestion = quizSession?.questions?.[currentIdx] || null;
  const isHistoricalReview = stage === "review";
  const attempt = isHistoricalReview
    ? reviewedAttempt
    : submissionResult?.attempt || null;
  const mlUpdate = isHistoricalReview
    ? null
    : submissionResult?.ml_update || null;

  const handleOpenPastAttempt = async (attemptId) => {
    if (!attemptId || loadingAttemptId) return;
    setError("");
    setLoadingAttemptId(attemptId);
    try {
      const res = await api.getQuizAttemptDetail(attemptId);
      setReviewedAttempt(res.attempt);
      setAiExplanations({});
      setExplainErrors({});
      setReviewFilter("all");
      setStage("review");
    } catch (err) {
      setError(err.message || "Could not load quiz assessment details.");
    } finally {
      setLoadingAttemptId(null);
    }
  };

  const handleExplainAnswer = async (resp) => {
    if (!attempt || !resp?.question_id || explainingId) return;
    const qid = resp.question_id;
    setExplainingId(qid);
    setExplainErrors((prev) => ({ ...prev, [qid]: "" }));
    try {
      const res = await api.explainAnswer({
        subject: attempt.subject,
        topic_name: resp.topic_name || attempt.topic_name,
        question: resp.question,
        options: Array.isArray(resp.options) ? resp.options : null,
        selected_answer: resp.selected_answer || null,
        correct_answer: resp.correct_answer,
        is_unanswered: Boolean(resp.is_unanswered),
      });
      setAiExplanations((prev) => ({ ...prev, [qid]: res }));
    } catch (err) {
      setExplainErrors((prev) => ({
        ...prev,
        [qid]: err.message || "Could not generate AI explanation.",
      }));
    } finally {
      setExplainingId(null);
    }
  };

  const filteredResponses = useMemo(() => {
    if (!attempt?.responses) return [];
    if (reviewFilter === "correct") {
      return attempt.responses.filter((r) => r.is_correct);
    }
    if (reviewFilter === "incorrect") {
      return attempt.responses.filter((r) => !r.is_correct && !r.is_unanswered);
    }
    if (reviewFilter === "unanswered") {
      return attempt.responses.filter((r) => r.is_unanswered);
    }
    return attempt.responses;
  }, [attempt, reviewFilter]);

  const handleWeakTopicsAction = () => {
    if (!attempt) return;
    const weakTopics = (attempt.topic_performance || []).filter(
      (tp) => tp.weak_recall
    );
    const targetWeak = weakTopics[0] || attempt.topic_performance?.[0];
    if (onReviewWeakTopic && targetWeak) {
      const handled = onReviewWeakTopic({
        subject: attempt.subject,
        studyTopicId: attempt.study_topic_id,
        topicId: targetWeak.topic_id,
        topicName: targetWeak.topic_name,
      });
      if (handled) return;
    }
    // Fallback: configure a focused quiz on the weakest topic right in Quiz Lab
    if (targetWeak) {
      const nextCfg = {
        subject: attempt.subject,
        topicId: targetWeak.topic_id,
        topicName: targetWeak.topic_name,
        customTopic: "",
        difficulty: attempt.difficulty,
        count: 5,
      };
      setConfig(nextCfg);
      setStage("config");
    }
  };

  return (
    <div className="quiz-lab-shell stage-transition" key={stage}>
      {error && (
        <div className="error-banner">
          <span>
            <AlertCircle size={16} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
            {error}
          </span>
          <button
            className="btn btn-sm btn-secondary"
            onClick={() => setError("")}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* STAGE 1: QUIZ CONFIGURATION */}
      {stage === "config" && (
        <div className="quiz-config-layout">
          <div className="panel quiz-paper-panel">
            <div className="panel-header between">
              <div className="panel-title-row">
                <div className="quiz-ink-badge">
                  <FlaskConical size={20} />
                </div>
                <div>
                  <h3>Quiz / Recall Lab</h3>
                  <p className="muted-sm">
                    Generate live topic-specific MCQs with Gemini AI and feed
                    verified scores into MemoPulse&apos;s retention pipeline
                  </p>
                </div>
              </div>
              <span className="pill-live">
                <Sparkles size={12} style={{ marginRight: 4, verticalAlign: "text-bottom" }} />
                Gemini AI Powered
              </span>
            </div>

            <div className="form-grid">
                <label>
                  Subject
                  <select
                    value={config.subject}
                    onChange={(e) => handleSubjectChange(e.target.value)}
                  >
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Topic Scope
                  <select
                    value={config.topicId}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        topicId: e.target.value,
                        topicName: "",
                      })
                    }
                  >
                    <option value="subject-level">
                      Subject-Level Quiz (All Topics in {config.subject})
                    </option>

                    <option value="custom-topic">
                      Custom Topic (Type any topic for Gemini)
                    </option>

                    {trackedForSubject.length > 0 && (
                      <optgroup label="Your Tracked Study Topics (Updates Recall Curve)">
                        {trackedForSubject.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.topic_name} ({t.analysis.current_retention_pct}% pred.)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                {config.topicId === "custom-topic" && (
                  <label>
                    Custom Topic for Gemini
                    <input
                      type="text"
                      placeholder="e.g., B+ Trees, Transformer Self-Attention, Two-Phase Locking"
                      value={config.customTopic}
                      onChange={(e) =>
                        setConfig({ ...config, customTopic: e.target.value })
                      }
                    />
                  </label>
                )}

                <div className="quiz-field-group">
                  <span className="quiz-field-label">Difficulty Level</span>
                  <div className="segmented-control">
                    {DIFFICULTIES.map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        className={`seg-btn ${
                          config.difficulty === diff ? "active" : ""
                        }`}
                        onClick={() =>
                          setConfig({ ...config, difficulty: diff })
                        }
                      >
                        {diff}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="quiz-field-group">
                  <span className="quiz-field-label">Number of Questions</span>
                  <div className="segmented-control">
                    {QUESTION_COUNTS.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        className={`seg-btn ${
                          config.count === cnt ? "active" : ""
                        }`}
                        onClick={() => setConfig({ ...config, count: cnt })}
                      >
                        {cnt} Questions
                      </button>
                    ))}
                  </div>
                </div>

                {availabilityInfo && (
                  <div className="quiz-availability-note">
                    <Sparkles size={15} className="icon-indigo" />
                    <span>{availabilityInfo.note}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-primary full-w quiz-start-btn"
                  onClick={() => startQuiz()}
                  disabled={starting}
                >
                  <Play size={16} />
                  {starting ? "Generating Questions with Gemini..." : "Generate & Start Quiz"}
                </button>
              </div>
          </div>

          {/* Right: Recent Quiz History */}
          <div className="panel">
            <div className="panel-header between">
              <div className="panel-title-row">
                <History size={18} className="icon-indigo" />
                <div>
                  <h3>Recent Recall Assessments</h3>
                  <p className="muted-sm">
                    Persisted quiz history &amp; verified recall scores
                  </p>
                </div>
              </div>
              {quizHistory?.summary?.total_quizzes > 0 && (
                <span className="subject-pill">
                  Avg {quizHistory.summary.average_score_pct}%
                </span>
              )}
            </div>

            {!quizHistory?.attempts?.length ? (
              <div className="empty-box">
                No completed quizzes yet. Configure a session on the left to
                benchmark your recall.
              </div>
            ) : (
              <div className="quiz-history-list">
                {quizHistory.attempts.slice(0, 8).map((item) => {
                  const scoreTone =
                    item.score_percentage >= 80
                      ? "badge-success"
                      : item.score_percentage >= 60
                      ? "badge-warning"
                      : "badge-danger";
                  const isOpening = loadingAttemptId === item.attempt_id;
                  return (
                    <button
                      key={item.attempt_id}
                      type="button"
                      className={`quiz-history-row clickable ${
                        isOpening ? "is-loading" : ""
                      }`}
                      disabled={Boolean(loadingAttemptId)}
                      onClick={() => handleOpenPastAttempt(item.attempt_id)}
                    >
                      <div className="quiz-history-main">
                        <div className="quiz-history-top">
                          <span className="subject-pill">{item.subject}</span>
                          <span className="diff-chip">{item.difficulty}</span>
                        </div>
                        <div className="quiz-history-topic">
                          {item.topic_name}
                        </div>
                        <div className="quiz-history-meta">
                          <span>
                            {item.correct_answers}/{item.total_questions} correct
                          </span>
                          <span>{formatDuration(item.time_taken_sec)}</span>
                          <span>
                            {new Date(item.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <div className="quiz-history-right">
                        <span className={`status-badge ${scoreTone}`}>
                          {item.score_percentage}%
                        </span>
                        <span className="view-results-hint">
                          {isOpening ? "Loading..." : "View Results"}
                          <ChevronRight size={14} />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STAGE 2: ACTIVE QUIZ ENGINE */}
      {stage === "active" && currentQuestion && (
        <div className="quiz-engine-wrap">
          <div className="panel quiz-paper-panel quiz-engine-header">
            <div className="between-row" style={{ flexWrap: "wrap" }}>
              <div>
                <div className="quiz-history-top">
                  <span className="subject-pill">{quizSession.subject}</span>
                  <span className="diff-chip">{quizSession.difficulty}</span>
                  {quizSession.source === "gemini" && (
                    <span className="pill-live">
                      <Sparkles size={11} style={{ marginRight: 4, verticalAlign: "text-bottom" }} />
                      Gemini AI
                    </span>
                  )}
                  <span className="muted-sm">{quizSession.topic_name}</span>
                </div>
                <h3 className="quiz-q-counter">
                  Question {currentIdx + 1} of {quizSession.questions.length}
                </h3>
              </div>

              <div className="quiz-timer-cluster">
                <div className="stat-chip">
                  <span>Elapsed</span>
                  <strong>
                    <Clock
                      size={13}
                      style={{ verticalAlign: "text-bottom", marginRight: 4 }}
                    />
                    {formatClock(elapsedSec)}
                  </strong>
                </div>
                <div className="stat-chip">
                  <span>Answered</span>
                  <strong>
                    {answeredCount} / {quizSession.questions.length}
                  </strong>
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="quiz-progress-track">
              <div
                className="quiz-progress-fill"
                style={{
                  width: `${
                    ((currentIdx + 1) / quizSession.questions.length) * 100
                  }%`,
                }}
              />
            </div>

            {/* Question Navigator Pills */}
            <div className="quiz-palette">
              {quizSession.questions.map((q, idx) => {
                const isAnswered = Boolean(answers[q.question_id]);
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.question_id}
                    type="button"
                    className={`palette-dot ${isCurrent ? "current" : ""} ${
                      isAnswered ? "answered" : ""
                    }`}
                    onClick={() => setCurrentIdx(idx)}
                    title={`Question ${idx + 1}${
                      isAnswered ? " (Answered)" : " (Unanswered)"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Single Question Card */}
          <div className="panel quiz-question-card">
            <div className="quiz-question-meta">
              <span className="subject-pill">{currentQuestion.topic_name}</span>
              <span className="diff-chip">{currentQuestion.difficulty}</span>
            </div>

            <h2 className="quiz-question-prompt">{currentQuestion.question}</h2>

            <div className="quiz-options-grid">
              {currentQuestion.options.map((opt, optIdx) => {
                const isSelected =
                  answers[currentQuestion.question_id] === opt.option_key;
                return (
                  <button
                    key={opt.option_key}
                    type="button"
                    className={`quiz-option-btn ${
                      isSelected ? "selected" : ""
                    }`}
                    onClick={() =>
                      handleSelectOption(
                        currentQuestion.question_id,
                        opt.option_key
                      )
                    }
                  >
                    <span className="option-letter">
                      {OPTION_LETTERS[optIdx]}
                    </span>
                    <span className="option-text">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {answers[currentQuestion.question_id] && (
              <div className="quiz-clear-row">
                <button
                  type="button"
                  className="btn-link-muted"
                  onClick={() => handleClearOption(currentQuestion.question_id)}
                >
                  Clear selection
                </button>
              </div>
            )}

            <div className="quiz-nav-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft size={16} /> Previous
              </button>

              <div className="quiz-nav-right">
                {currentIdx < quizSession.questions.length - 1 ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      setCurrentIdx((i) =>
                        Math.min(quizSession.questions.length - 1, i + 1)
                      )
                    }
                  >
                    Next <ChevronRight size={16} />
                  </button>
                ) : null}

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleRequestSubmit}
                  disabled={submitting}
                >
                  <Send size={15} />
                  {submitting ? "Scoring & Updating ML..." : "Submit Quiz"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* UNANSWERED CONFIRMATION MODAL */}
      {showUnansweredModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowUnansweredModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <HelpCircle size={18} className="icon-indigo" /> Unanswered
                Questions Detected
              </h3>
            </div>
            <p className="muted-sm">
              You have <strong>{unansweredIndices.length}</strong> unanswered{" "}
              {unansweredIndices.length === 1 ? "question" : "questions"}. Click
              any question number below to jump back and answer it before final
              submission:
            </p>
            <div className="unanswered-chips">
              {unansweredIndices.map((idx) => (
                <button
                  key={idx}
                  type="button"
                  className="unanswered-chip"
                  onClick={() => {
                    setCurrentIdx(idx);
                    setShowUnansweredModal(false);
                  }}
                >
                  Q{idx + 1}
                </button>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowUnansweredModal(false)}
              >
                Go Back &amp; Answer
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={performSubmit}
              >
                {submitting ? "Submitting..." : "Submit Anyway"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 3: QUIZ RESULTS & PAST ASSESSMENT REVIEW SCREEN */}
      {(stage === "results" || stage === "review") && attempt && (
        <div className="quiz-results-wrap">
          {isHistoricalReview && (
            <div className="review-top-bar">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setReviewedAttempt(null);
                  setStage("config");
                }}
              >
                <ArrowLeft size={15} /> Back to Quiz Lab
              </button>
              <span className="muted-sm">
                Completed on{" "}
                {new Date(attempt.timestamp).toLocaleString()}
              </span>
            </div>
          )}

          <div className="panel quiz-paper-panel quiz-results-hero">
            <div className="between-row" style={{ flexWrap: "wrap" }}>
              <div>
                <div className="quiz-history-top">
                  <span className="subject-pill">{attempt.subject}</span>
                  <span className="diff-chip">{attempt.difficulty}</span>
                  <span className="muted-sm">{attempt.topic_name}</span>
                </div>
                <h2 style={{ margin: "8px 0 4px" }}>
                  {isHistoricalReview
                    ? "Assessment Review"
                    : "Recall Assessment Complete"}
                </h2>
                <p className="muted-sm">
                  Attempt <code>{attempt.attempt_id}</code> ·{" "}
                  {attempt.correct_answers}/{attempt.total_questions} correct ·{" "}
                  {new Date(attempt.timestamp).toLocaleDateString()}
                </p>
              </div>

              <div className="quiz-score-callout">
                <span className="kpi-label">Final Score</span>
                <strong
                  className={`quiz-score-big ${
                    attempt.score_percentage >= 80
                      ? "score-good"
                      : attempt.score_percentage >= 60
                      ? "score-mid"
                      : "score-low"
                  }`}
                >
                  {attempt.score_percentage}%
                </strong>
                <span className="muted-sm" style={{ display: "block" }}>
                  {attempt.correct_answers} / {attempt.total_questions} pts
                </span>
              </div>
            </div>

            <div className="quiz-results-kpis">
              <div className="kpi-card compact">
                <span className="kpi-label">Total Questions</span>
                <strong className="kpi-value">{attempt.total_questions}</strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Correct</span>
                <strong className="kpi-value score-good">
                  {attempt.correct_answers}
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Incorrect</span>
                <strong className="kpi-value score-low">
                  {attempt.incorrect_answers}
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Unanswered</span>
                <strong className="kpi-value">
                  {attempt.unanswered_questions}
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Time Taken</span>
                <strong className="kpi-value sm-text">
                  {formatDuration(attempt.time_taken_sec)}
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Difficulty</span>
                <strong className="kpi-value sm-text">
                  {attempt.difficulty}
                </strong>
              </div>
            </div>

            {mlUpdate && (
              <div className="quiz-availability-note" style={{ marginTop: 14 }}>
                <Sparkles size={15} className="icon-indigo" />
                <span>
                  {mlUpdate.feedback_logged
                    ? `Recall observation logged for "${mlUpdate.linked_study_topic_name}" & forgetting curve updated.`
                    : `Real assessment observation saved (${mlUpdate.real_quiz_observations} real quiz observations tracked for ML evaluation).`}{" "}
                  Active retention predictor:{" "}
                  <code>{mlUpdate.active_retention_model || "baseline"}</code>.
                </span>
              </div>
            )}

            <div className="quiz-result-actions">
              {isHistoricalReview ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setReviewedAttempt(null);
                      setStage("config");
                    }}
                  >
                    <ArrowLeft size={15} /> Back to Quiz Lab
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleWeakTopicsAction}
                  >
                    <Target size={15} /> Review Weak Topics
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => startQuiz()}
                  >
                    <RotateCcw size={15} /> Retake Quiz
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleWeakTopicsAction}
                  >
                    <Target size={15} /> Review Weak Topics
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={onReturnToDashboard}
                  >
                    <ArrowLeft size={15} /> Return to Dashboard
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setStage("config")}
                  >
                    <BookOpen size={15} /> New Quiz Config
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Topic-wise Performance */}
          {attempt.topic_performance?.length > 0 && (
          <div className="panel">
            <div className="panel-header">
              <h3>Topic-Wise Performance</h3>
              <p className="muted-sm">
                Topics below 70% accuracy are flagged as weak recall for
                prioritized review
              </p>
            </div>
            <div className="topic-perf-grid">
              {attempt.topic_performance.map((tp) => (
                <div key={tp.topic_id} className="topic-perf-card">
                  <div className="between-row">
                    <strong>{tp.topic_name}</strong>
                    <span
                      className={`status-badge ${
                        tp.weak_recall ? "badge-danger" : "badge-success"
                      }`}
                    >
                      {tp.accuracy_pct}% ({tp.correct}/{tp.total})
                    </span>
                  </div>
                  <div className="retention-bar-bg" style={{ marginTop: 8 }}>
                    <div
                      className={`retention-bar-fill ${
                        tp.accuracy_pct < 60
                          ? "danger"
                          : tp.accuracy_pct < 75
                          ? "warning"
                          : "optimal"
                      }`}
                      style={{ width: `${tp.accuracy_pct}%` }}
                    />
                  </div>
                  <div className="quiz-history-meta" style={{ marginTop: 6 }}>
                    <span>Correct: {tp.correct}</span>
                    <span>Incorrect: {tp.incorrect}</span>
                    <span>Unanswered: {tp.unanswered}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Detailed Answer Review */}
          <div className="panel">
            <div className="panel-header between" style={{ flexWrap: "wrap" }}>
              <div>
                <h3>Detailed Answer Review</h3>
                <p className="muted-sm">
                  Compare your selection against the verified answer and
                  explanation
                </p>
              </div>
              <div className="segmented-control compact">
                {[
                  { id: "all", label: `All (${attempt.total_questions})` },
                  {
                    id: "incorrect",
                    label: `Incorrect (${attempt.incorrect_answers})`,
                  },
                  {
                    id: "unanswered",
                    label: `Unanswered (${attempt.unanswered_questions})`,
                  },
                  { id: "correct", label: `Correct (${attempt.correct_answers})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`seg-btn ${
                      reviewFilter === f.id ? "active" : ""
                    }`}
                    onClick={() => setReviewFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="answer-review-list">
              {filteredResponses.map((resp) => {
                const origNumber =
                  (attempt.responses?.findIndex(
                    (r) => r.question_id === resp.question_id
                  ) ?? 0) + 1;
                return (
                <div
                  key={resp.question_id}
                  className={`answer-review-card ${
                    resp.is_correct
                      ? "is-correct"
                      : resp.is_unanswered
                      ? "is-unanswered"
                      : "is-incorrect"
                  }`}
                >
                  <div className="between-row" style={{ flexWrap: "wrap" }}>
                    <div className="quiz-history-top">
                      <span className="subject-pill">{resp.topic_name}</span>
                      <span className="diff-chip">{resp.difficulty}</span>
                    </div>
                    <span
                      className={`status-badge ${
                        resp.is_correct
                          ? "badge-success"
                          : resp.is_unanswered
                          ? "badge-warning"
                          : "badge-danger"
                      }`}
                    >
                      {resp.is_correct ? (
                        <>
                          <CheckCircle2
                            size={12}
                            style={{ marginRight: 4, verticalAlign: "text-bottom" }}
                          />
                          Correct
                        </>
                      ) : resp.is_unanswered ? (
                        "Unanswered"
                      ) : (
                        <>
                          <XCircle
                            size={12}
                            style={{ marginRight: 4, verticalAlign: "text-bottom" }}
                          />
                          Incorrect
                        </>
                      )}
                    </span>
                  </div>

                  <h4>
                    Q{origNumber}. {resp.question}
                  </h4>

                  {resp.is_unanswered && (
                    <div className="review-unanswered-note">
                      <HelpCircle size={14} />
                      <span>
                        Unanswered — you did not select an option for this
                        question.
                      </span>
                    </div>
                  )}

                  {Array.isArray(resp.options) && resp.options.length > 0 ? (
                    <div className="review-options-list">
                      {resp.options.map((optText, optIdx) => {
                        const isCorrectOpt =
                          resp.correct_index !== null &&
                          resp.correct_index !== undefined
                            ? optIdx === resp.correct_index
                            : optText === resp.correct_answer;
                        const isSelectedOpt =
                          !resp.is_unanswered &&
                          (resp.selected_index !== null &&
                          resp.selected_index !== undefined
                            ? optIdx === resp.selected_index
                            : optText === resp.selected_answer);

                        let optClass = "is-neutral-opt";
                        if (isCorrectOpt) {
                          optClass = "is-correct-opt";
                        } else if (isSelectedOpt) {
                          optClass = "is-wrong-opt";
                        }

                        return (
                          <div
                            key={`${resp.question_id}-opt-${optIdx}`}
                            className={`review-option-item ${optClass}`}
                          >
                            <span className="review-opt-letter">
                              {OPTION_LETTERS[optIdx] || optIdx + 1}
                            </span>
                            <span className="review-opt-text">{optText}</span>
                            <span className="review-opt-tag">
                              {isCorrectOpt && isSelectedOpt && (
                                <>
                                  <CheckCircle2 size={13} /> Your Correct Answer
                                </>
                              )}
                              {isCorrectOpt && !isSelectedOpt && (
                                <>
                                  <CheckCircle2 size={13} /> Correct Answer
                                </>
                              )}
                              {!isCorrectOpt && isSelectedOpt && (
                                <>
                                  <XCircle size={13} /> Your Answer
                                </>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <p className="muted-sm" style={{ margin: "0 0 8px" }}>
                        Original multiple-choice options were not recorded for
                        this earlier assessment.
                      </p>
                      <div className="review-answers-grid">
                        <div className="review-ans-box">
                          <span className="label-xs">Your Answer</span>
                          <strong
                            className={
                              resp.is_correct
                                ? "score-good"
                                : resp.is_unanswered
                                ? "score-mid"
                                : "score-low"
                            }
                          >
                            {resp.selected_answer || "Unanswered"}
                          </strong>
                        </div>
                        <div className="review-ans-box">
                          <span className="label-xs">Correct Answer</span>
                          <strong className="score-good">
                            {resp.correct_answer || "Unavailable"}
                          </strong>
                        </div>
                      </div>
                    </>
                  )}

                  {resp.explanation && (
                    <p className="review-explanation">
                      <strong>Explanation:</strong> {resp.explanation}
                    </p>
                  )}

                  <div className="review-ai-actions">
                    {!aiExplanations[resp.question_id] && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={explainingId === resp.question_id}
                        onClick={() => handleExplainAnswer(resp)}
                      >
                        <Sparkles size={13} />
                        {explainingId === resp.question_id
                          ? "Generating AI Breakdown..."
                          : resp.is_correct
                          ? "Deep-Dive Explanation"
                          : "Explain Why I Got This Wrong"}
                      </button>
                    )}
                    {onExplainTopic && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() =>
                          onExplainTopic({
                            subject: attempt.subject,
                            topicName: resp.topic_name || attempt.topic_name,
                          })
                        }
                      >
                        <BookOpen size={13} /> Explain Topic
                      </button>
                    )}
                  </div>

                  {explainErrors[resp.question_id] && (
                    <div className="error-banner" style={{ marginTop: 10 }}>
                      <span>{explainErrors[resp.question_id]}</span>
                    </div>
                  )}

                  {aiExplanations[resp.question_id] && (
                    <div className="ai-answer-explainer">
                      <div className="between-row" style={{ marginBottom: 8 }}>
                        <span className="ai-explainer-title">
                          <Sparkles size={14} /> AI Tutor Breakdown
                        </span>
                        <span className="diff-chip">
                          {aiExplanations[resp.question_id].model_used}
                        </span>
                      </div>
                      <p>
                        <strong>
                          {resp.is_unanswered
                            ? "Why this is tricky:"
                            : resp.is_correct
                            ? "Key nuance:"
                            : "Why your answer missed:"}
                        </strong>{" "}
                        {aiExplanations[resp.question_id].why_incorrect}
                      </p>
                      <p>
                        <strong>Why the correct answer works:</strong>{" "}
                        {aiExplanations[resp.question_id].why_correct}
                      </p>
                      <p className="ai-takeaway-line">
                        <strong>Memory tip:</strong>{" "}
                        {aiExplanations[resp.question_id].key_takeaway}
                      </p>
                    </div>
                  )}
                </div>
                );
              })}
              {!attempt.responses?.length ? (
                <div className="empty-box">
                  Detailed question-by-question records were not stored for this
                  earlier assessment.
                </div>
              ) : (
                !filteredResponses.length && (
                  <div className="empty-box">
                    No questions match the selected filter.
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
