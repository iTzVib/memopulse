import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  Clock,
  FlaskConical,
  Plus,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import DecayCurveChart from "./DecayCurveChart";
import SpacedScheduleCard from "./SpacedScheduleCard";

const STATUS_CLASS = {
  "Critical Decay": "badge-danger",
  "Review Soon": "badge-warning",
  Optimal: "badge-success",
};

function QuizTrendSparkline({ trend = [] }) {
  if (!trend.length) return null;
  const width = 460;
  const height = 148;
  const pad = { top: 14, right: 18, bottom: 26, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xPos = (i) =>
    trend.length === 1
      ? pad.left + plotW / 2
      : pad.left + (i / (trend.length - 1)) * plotW;
  const yPos = (pct) => pad.top + ((100 - Math.min(100, Math.max(0, pct))) / 100) * plotH;

  const linePath = trend
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${xPos(idx).toFixed(1)} ${yPos(
          pt.score_percentage
        ).toFixed(1)}`
    )
    .join(" ");

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="quiz-trend-svg">
        {[0, 50, 70, 100].map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              y1={yPos(tick)}
              x2={width - pad.right}
              y2={yPos(tick)}
              stroke={
                tick === 70
                  ? "rgba(245, 158, 11, 0.35)"
                  : "rgba(148, 163, 184, 0.14)"
              }
              strokeDasharray={tick === 70 ? "4 4" : undefined}
              strokeWidth="1"
            />
            <text
              x={pad.left - 6}
              y={yPos(tick) + 4}
              textAnchor="end"
              className="axis-label"
            >
              {tick}%
            </text>
          </g>
        ))}

        {trend.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#6366f1"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {trend.map((pt, idx) => (
          <g key={pt.attempt_id}>
            <circle
              cx={xPos(idx)}
              cy={yPos(pt.score_percentage)}
              r="4.5"
              fill={
                pt.score_percentage >= 80
                  ? "#10b981"
                  : pt.score_percentage >= 60
                  ? "#f59e0b"
                  : "#ef4444"
              }
              stroke="#0f172a"
              strokeWidth="1.5"
            >
              <title>{`${pt.subject} (${pt.difficulty}): ${pt.score_percentage}%`}</title>
            </circle>
            <text
              x={xPos(idx)}
              y={height - 6}
              textAnchor="middle"
              className="axis-label"
            >
              #{pt.index}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function TopicsDashboard({
  topics,
  summary,
  subjects,
  selectedTopicId,
  quizHistory,
  topicQuizPerformance,
  urgent50Topics = [],
  onSelectTopic,
  onCreateTopic,
  onSeedDemoTopics,
  onLogReview,
  onDeleteTopic,
  onOpenQuizLab,
  onExplainTopic,
}) {
  const [showAddModal, setShowAddModal] = useState(false);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [dismissed50Banner, setDismissed50Banner] = useState(false);

  const [newTopic, setNewTopic] = useState({
    subject: subjects[0] || "Data Structures & Algorithms",
    topic_name: "",
    difficulty: 3,
    study_duration_min: 45,
    prior_reviews: 0,
    focus_score: 4,
    sleep_hours: 7.0,
    spaced_practice: true,
    retention_threshold: 0.8,
    days_ago: 0,
  });

  const [reviewForm, setReviewForm] = useState({
    recall_score: 0.85,
    study_duration_min: 25,
    focus_score: 4,
    sleep_hours: 7.2,
  });

  const selectedTopic =
    topics.find((t) => t.id === selectedTopicId) || topics[0] || null;

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (!newTopic.topic_name.trim()) return;
    setBusy(true);
    try {
      await onCreateTopic(newTopic);
      setShowAddModal(false);
      setNewTopic({
        ...newTopic,
        topic_name: "",
        days_ago: 0,
      });
      notify("Study topic added & forgetting curve computed.");
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusy(true);
    try {
      await onLogReview(reviewTarget.id, reviewForm);
      setReviewTarget(null);
      notify(
        "Recall review logged! ML model retrained with your real recall data."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dashboard-wrap">
      {toast && <div className="toast-banner">{toast}</div>}

      {/* 50% Forgetting Curve Revision Notifier */}
      {urgent50Topics.length > 0 && !dismissed50Banner && (
        <div className="notifier-50-banner" role="alert">
          <div className="between-row" style={{ gap: 12, flexWrap: "wrap" }}>
            <div className="panel-title-row">
              <AlertTriangle size={18} className="notifier-50-icon" />
              <div>
                <strong>
                  Revision Alert: {urgent50Topics.length}{" "}
                  {urgent50Topics.length === 1 ? "topic has" : "topics have"}{" "}
                  hit ≤50% on your forgetting curve
                </strong>
                <p className="muted-sm" style={{ margin: "2px 0 0" }}>
                  Revise now to boost memory half-life before recall drops
                  further.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setDismissed50Banner(true)}
              aria-label="Dismiss 50% revision alert"
            >
              <X size={16} />
            </button>
          </div>
          <div className="notifier-50-chips">
            {urgent50Topics.map((ut) => (
              <div key={ut.id} className="notifier-50-chip">
                <div className="notifier-50-chip-info">
                  <strong>{ut.topic_name}</strong>
                  <span className="status-badge badge-danger">
                    {ut.analysis.current_retention_pct}%
                  </span>
                </div>
                <div className="notifier-50-chip-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => onSelectTopic(ut.id)}
                  >
                    Revise
                  </button>
                  {onExplainTopic && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() =>
                        onExplainTopic({
                          subject: ut.subject,
                          topicName: ut.topic_name,
                        })
                      }
                    >
                      <Sparkles size={12} /> Explain
                    </button>
                  )}
                  {onOpenQuizLab && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        onOpenQuizLab({
                          subject: ut.subject,
                          topicId: ut.id,
                          topicName: ut.topic_name,
                          difficulty: "Medium",
                          count: 5,
                        })
                      }
                    >
                      Quiz
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon indigo">
            <BookOpen size={20} />
          </div>
          <div>
            <span className="kpi-label">Tracked Topics</span>
            <strong className="kpi-value">{summary.total_topics}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon emerald">
            <Activity size={20} />
          </div>
          <div>
            <span className="kpi-label">Avg. Predicted Recall</span>
            <strong className="kpi-value">{summary.avg_retention_pct}%</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon violet">
            <Brain size={20} />
          </div>
          <div>
            <span className="kpi-label">Avg. Memory Half-Life</span>
            <strong className="kpi-value">
              {summary.avg_half_life_days} days
            </strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon amber">
            <AlertTriangle size={20} />
          </div>
          <div>
            <span className="kpi-label">Needs Review Soon</span>
            <strong className="kpi-value">
              {summary.topics_needing_review}
            </strong>
          </div>
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="split-layout">
        {/* Left: Tracked Topics List */}
        <div className="panel topics-list-panel">
          <div className="panel-header between">
            <div>
              <h3>Study Queue (Sorted by Decay Urgency)</h3>
              <p className="muted-sm">
                Select any topic to inspect its ML forgetting curve
              </p>
            </div>
            <div className="topic-actions" style={{ gap: 8 }}>
              {onExplainTopic && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    onExplainTopic({
                      subject: selectedTopic?.subject || subjects[0],
                      topicName: "",
                    })
                  }
                >
                  <Sparkles size={15} /> Explain Topic
                </button>
              )}
              <button
                className="btn btn-primary"
                onClick={() => setShowAddModal(true)}
              >
                <Plus size={16} /> Add Topic
              </button>
            </div>
          </div>

          <div className="topics-stack">
            {topics.map((topic) => {
              const a = topic.analysis;
              const isSelected = selectedTopic && selectedTopic.id === topic.id;
              const quizStat =
                topicQuizPerformance?.tracked_topic_quiz_status?.[topic.id];
              return (
                <div
                  key={topic.id}
                  className={`topic-card ${isSelected ? "selected" : ""}`}
                  onClick={() => onSelectTopic(topic.id)}
                >
                  <div className="topic-top">
                    <div>
                      <div className="topic-badge-row">
                        <span className="subject-pill">{topic.subject}</span>
                        {a.current_retention_pct <= 50 && (
                          <span className="weak-recall-pill">
                            ≤50% Revise Now
                          </span>
                        )}
                        {quizStat?.weak_recall && (
                          <span className="weak-recall-pill">
                            Weak Quiz Recall · {quizStat.latest_score_pct}%
                          </span>
                        )}
                      </div>
                      <h4>{topic.topic_name}</h4>
                    </div>
                    <span
                      className={`status-badge ${
                        STATUS_CLASS[a.status] || "badge-success"
                      }`}
                    >
                      {a.status}
                    </span>
                  </div>

                  <div className="retention-bar-row">
                    <div className="retention-bar-bg">
                      <div
                        className={`retention-bar-fill ${
                          a.current_retention_pct < 70
                            ? "danger"
                            : a.current_retention_pct < 82
                            ? "warning"
                            : "optimal"
                        }`}
                        style={{
                          width: `${Math.min(100, a.current_retention_pct)}%`,
                        }}
                      />
                    </div>
                    <span className="retention-pct">
                      {a.current_retention_pct}%
                    </span>
                  </div>

                  <div className="topic-meta-row">
                    <span>
                      <Brain size={13} /> Half-life:{" "}
                      <strong>{a.predicted_half_life_days}d</strong>
                    </span>
                    <span>
                      <Clock size={13} /> Review:{" "}
                      <strong>{a.recommended_review_date}</strong>
                    </span>
                    <span>Reviews: {topic.prior_reviews}</span>
                    {quizStat && (
                      <span>
                        Quiz Avg: <strong>{quizStat.average_score_pct}%</strong>
                      </span>
                    )}
                  </div>

                  <div
                    className="topic-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setReviewTarget(topic);
                        setReviewForm({
                          recall_score: Math.max(
                            0.5,
                            Math.min(0.95, a.current_retention_pct / 100)
                          ),
                          study_duration_min: 25,
                          focus_score: topic.focus_score,
                          sleep_hours: topic.sleep_hours,
                        });
                      }}
                    >
                      <CheckCircle2 size={14} /> Log Recall Test
                    </button>
                    {onExplainTopic && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() =>
                          onExplainTopic({
                            subject: topic.subject,
                            topicName: topic.topic_name,
                          })
                        }
                      >
                        <Sparkles size={13} /> Explain
                      </button>
                    )}
                    <button
                      className="btn-icon-danger"
                      title="Delete topic"
                      onClick={() => onDeleteTopic(topic.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
            {!topics.length && (
              <div className="empty-box">
                <p style={{ margin: "0 0 12px" }}>
                  No study topics tracked yet. Click <strong>Add Topic</strong>{" "}
                  to start analyzing your memory decay, or load sample topics to
                  explore.
                </p>
                {onSeedDemoTopics && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onSeedDemoTopics();
                        notify("Loaded sample study topics.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Sparkles size={14} /> Load Sample Topics
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Selected Topic Analytics */}
        <div className="analytics-col">
          {selectedTopic ? (
            <>
              <div className="panel highlight-bar">
                <div className="highlight-title">
                  <div>
                    <span className="subject-pill">{selectedTopic.subject}</span>
                    <h2>{selectedTopic.topic_name}</h2>
                  </div>
                  <div className="highlight-stats">
                    <div className="stat-chip">
                      <span>Predicted Half-Life</span>
                      <strong>
                        {selectedTopic.analysis.predicted_half_life_days} days
                      </strong>
                    </div>
                    <div className="stat-chip">
                      <span>Elapsed Time</span>
                      <strong>{selectedTopic.days_since_study} days</strong>
                    </div>
                    <div className="stat-chip">
                      <span>Next Review</span>
                      <strong>
                        {selectedTopic.analysis.recommended_review_date}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              <DecayCurveChart
                curvePoints={selectedTopic.analysis.curve_points}
                thresholdPct={selectedTopic.analysis.retention_threshold_pct}
                thresholdDay={selectedTopic.analysis.threshold_day}
                daysSinceStudy={selectedTopic.days_since_study}
                title={`Forgetting Curve: ${selectedTopic.topic_name}`}
                subtitle={`ML predicts ${selectedTopic.analysis.current_retention_pct}% current recall (Difficulty ${selectedTopic.difficulty}/5, Sleep ${selectedTopic.sleep_hours}h, Focus ${selectedTopic.focus_score}/5)`}
              />

              <SpacedScheduleCard
                schedule={selectedTopic.analysis.spaced_schedule}
              />
            </>
          ) : (
            <div className="panel empty-box">
              Select a topic on the left to view its ML decay forecast.
            </div>
          )}
        </div>
      </div>

      {/* Quiz & Recall Assessment Integration Section */}
      <div className="panel quiz-dashboard-section">
        <div className="panel-header between" style={{ flexWrap: "wrap" }}>
          <div className="panel-title-row">
            <FlaskConical size={19} className="icon-indigo" />
            <div>
              <h3>Quiz &amp; Recall Assessment Overview</h3>
              <p className="muted-sm">
                Verified MCQ assessment statistics and recall signals across
                subjects
              </p>
            </div>
          </div>
          {onOpenQuizLab && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenQuizLab()}
            >
              <FlaskConical size={14} /> Open Quiz / Recall Lab
            </button>
          )}
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-icon indigo">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <span className="kpi-label">Quizzes Completed</span>
              <strong className="kpi-value">
                {quizHistory?.summary?.total_quizzes ?? 0}
              </strong>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-icon emerald">
              <Activity size={20} />
            </div>
            <div>
              <span className="kpi-label">Average Quiz Score</span>
              <strong className="kpi-value">
                {quizHistory?.summary?.average_score_pct !== null &&
                quizHistory?.summary?.average_score_pct !== undefined
                  ? `${quizHistory.summary.average_score_pct}%`
                  : "—"}
              </strong>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-icon violet">
              <Award size={20} />
            </div>
            <div>
              <span className="kpi-label">Best-Performing Subject</span>
              <strong className="kpi-value sm-text">
                {quizHistory?.summary?.best_subject
                  ? `${quizHistory.summary.best_subject.subject}`
                  : "—"}
              </strong>
              {quizHistory?.summary?.best_subject && (
                <span className="kpi-label">
                  {quizHistory.summary.best_subject.average_score_pct}% avg
                </span>
              )}
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-icon amber">
              <TrendingDown size={20} />
            </div>
            <div>
              <span className="kpi-label">Weakest-Performing Subject</span>
              <strong className="kpi-value sm-text">
                {quizHistory?.summary?.weakest_subject
                  ? `${quizHistory.summary.weakest_subject.subject}`
                  : "—"}
              </strong>
              <span className="kpi-label">
                {quizHistory?.summary?.weakest_subject
                  ? `${quizHistory.summary.weakest_subject.average_score_pct}% avg`
                  : quizHistory?.summary?.total_quizzes
                  ? "Attempt ≥2 subjects to compare"
                  : "No attempts yet"}
              </span>
            </div>
          </div>
        </div>

        <div className="split-layout equal" style={{ marginTop: 16 }}>
          {/* Quiz Performance Trend */}
          <div className="quiz-subpanel">
            <div className="between-row" style={{ marginBottom: 10 }}>
              <div>
                <h4 style={{ margin: 0, fontSize: "0.95rem" }}>
                  Quiz Performance Trend
                </h4>
                <span className="muted-sm">
                  Chronological score trajectory across recent quizzes
                </span>
              </div>
              <TrendingUp size={16} className="icon-indigo" />
            </div>

            {!quizHistory?.performance_trend?.length ? (
              <div className="empty-box" style={{ padding: "22px 12px" }}>
                Complete your first quiz in <strong>Quiz / Recall Lab</strong> to
                track your performance trend.
              </div>
            ) : (
              <QuizTrendSparkline trend={quizHistory.performance_trend} />
            )}
          </div>

          {/* Recent Quiz Attempts */}
          <div className="quiz-subpanel">
            <div className="between-row" style={{ marginBottom: 10 }}>
              <div>
                <h4 style={{ margin: 0, fontSize: "0.95rem" }}>
                  Recent Quiz Attempts
                </h4>
                <span className="muted-sm">
                  Latest backend-verified recall assessments
                </span>
              </div>
            </div>

            {!quizHistory?.attempts?.length ? (
              <div className="empty-box" style={{ padding: "22px 12px" }}>
                No quiz attempts recorded yet.
              </div>
            ) : (
              <div className="quiz-history-list compact">
                {quizHistory.attempts.slice(0, 4).map((att) => (
                  <div key={att.attempt_id} className="quiz-history-row">
                    <div>
                      <div className="quiz-history-top">
                        <span className="subject-pill">{att.subject}</span>
                        <span className="diff-chip">{att.difficulty}</span>
                      </div>
                      <div className="quiz-history-topic">{att.topic_name}</div>
                      <div className="quiz-history-meta">
                        <span>
                          {att.correct_answers}/{att.total_questions} correct
                        </span>
                        <span>
                          {new Date(att.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`status-badge ${
                        att.score_percentage >= 80
                          ? "badge-success"
                          : att.score_percentage >= 60
                          ? "badge-warning"
                          : "badge-danger"
                      }`}
                    >
                      {att.score_percentage}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Weak Recall Indicators across Quiz Topics */}
        {topicQuizPerformance?.topics?.some((t) => t.weak_recall) && (
          <div className="weak-topics-callout">
            <div className="weak-topics-title">
              <AlertTriangle size={15} />
              <strong>Topics Suggesting Weak Recall (&lt; 70% Quiz Accuracy)</strong>
            </div>
            <div className="weak-topics-chips">
              {topicQuizPerformance.topics
                .filter((t) => t.weak_recall)
                .map((wt) => (
                  <div
                    key={`${wt.subject}-${wt.topic_id}`}
                    className="weak-topic-chip"
                  >
                    <span>
                      <strong>{wt.topic_name}</strong> ({wt.subject}) ·{" "}
                      {wt.average_accuracy_pct}% avg
                    </span>
                    {onOpenQuizLab && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() =>
                          onOpenQuizLab({
                            subject: wt.subject,
                            topicId: wt.topic_id,
                            topicName: wt.topic_name,
                            difficulty: "Medium",
                            count: 5,
                          })
                        }
                      >
                        Practice
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* Add Topic Modal */}
      {showAddModal && (
        <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <Sparkles size={18} className="icon-indigo" /> Add Study Topic
              </h3>
              <button
                className="btn-icon"
                onClick={() => setShowAddModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddSubmit} className="form-grid">
              <label>
                Subject
                <select
                  value={newTopic.subject}
                  onChange={(e) =>
                    setNewTopic({ ...newTopic, subject: e.target.value })
                  }
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Topic Name
                <input
                  type="text"
                  required
                  placeholder="e.g., Dynamic Programming & Memoization"
                  value={newTopic.topic_name}
                  onChange={(e) =>
                    setNewTopic({ ...newTopic, topic_name: e.target.value })
                  }
                />
              </label>

              <div className="two-col">
                <label>
                  Difficulty (1–5): <strong>{newTopic.difficulty}</strong>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={newTopic.difficulty}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        difficulty: Number(e.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  Study Duration:{" "}
                  <strong>{newTopic.study_duration_min} min</strong>
                  <input
                    type="range"
                    min="15"
                    max="150"
                    step="5"
                    value={newTopic.study_duration_min}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        study_duration_min: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>

              <div className="two-col">
                <label>
                  Prior Reviews: <strong>{newTopic.prior_reviews}</strong>
                  <input
                    type="range"
                    min="0"
                    max="10"
                    value={newTopic.prior_reviews}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        prior_reviews: Number(e.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  Focus Score (1–5): <strong>{newTopic.focus_score}</strong>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={newTopic.focus_score}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        focus_score: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>

              <div className="two-col">
                <label>
                  Sleep Hours: <strong>{newTopic.sleep_hours}h</strong>
                  <input
                    type="range"
                    min="4"
                    max="9.5"
                    step="0.5"
                    value={newTopic.sleep_hours}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        sleep_hours: Number(e.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  Studied Days Ago: <strong>{newTopic.days_ago}d</strong>
                  <input
                    type="range"
                    min="0"
                    max="14"
                    step="0.5"
                    value={newTopic.days_ago}
                    onChange={(e) =>
                      setNewTopic({
                        ...newTopic,
                        days_ago: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={newTopic.spaced_practice}
                  onChange={(e) =>
                    setNewTopic({
                      ...newTopic,
                      spaced_practice: e.target.checked,
                    })
                  }
                />
                <span>Spaced study session (instead of single cramming)</span>
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy ? "Computing..." : "Predict & Save Topic"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Recall Modal */}
      {reviewTarget && (
        <div className="modal-backdrop" onClick={() => setReviewTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Log Recall Test — {reviewTarget.topic_name}</h3>
              <button
                className="btn-icon"
                onClick={() => setReviewTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted-sm">
              Your actual recall score updates this topic's memory half-life and
              retrains the ML model with real student feedback.
            </p>
            <form onSubmit={handleReviewSubmit} className="form-grid">
              <label>
                How much did you recall?{" "}
                <strong>{Math.round(reviewForm.recall_score * 100)}%</strong>
                <input
                  type="range"
                  min="0.1"
                  max="0.98"
                  step="0.02"
                  value={reviewForm.recall_score}
                  onChange={(e) =>
                    setReviewForm({
                      ...reviewForm,
                      recall_score: Number(e.target.value),
                    })
                  }
                />
              </label>

              <div className="two-col">
                <label>
                  Review Duration:{" "}
                  <strong>{reviewForm.study_duration_min} min</strong>
                  <input
                    type="range"
                    min="10"
                    max="120"
                    step="5"
                    value={reviewForm.study_duration_min}
                    onChange={(e) =>
                      setReviewForm({
                        ...reviewForm,
                        study_duration_min: Number(e.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  Focus (1–5): <strong>{reviewForm.focus_score}</strong>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    value={reviewForm.focus_score}
                    onChange={(e) =>
                      setReviewForm({
                        ...reviewForm,
                        focus_score: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>

              <label>
                Recent Sleep Hours: <strong>{reviewForm.sleep_hours}h</strong>
                <input
                  type="range"
                  min="4"
                  max="9.5"
                  step="0.5"
                  value={reviewForm.sleep_hours}
                  onChange={(e) =>
                    setReviewForm({
                      ...reviewForm,
                      sleep_hours: Number(e.target.value),
                    })
                  }
                />
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setReviewTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy ? "Retraining ML..." : "Submit Recall & Update Curve"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
