import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Brain,
  Lightbulb,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../api";

export default function TopicExplainerModal({
  isOpen,
  initialSubject,
  initialTopicName,
  subjects = [],
  onClose,
}) {
  const [subject, setSubject] = useState(
    initialSubject || subjects[0] || "Machine Learning"
  );
  const [topicName, setTopicName] = useState(initialTopicName || "");
  const [focusQuestion, setFocusQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const runExplain = async (subj, top, focus = "") => {
    if (!top.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.explainTopic({
        subject: subj.trim() || "General Studies",
        topic_name: top.trim(),
        focus_question: focus.trim() || null,
      });
      setResult(res);
    } catch (err) {
      setError(err.message || "Could not generate topic explanation.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const nextSubject = initialSubject || subjects[0] || "Machine Learning";
    const nextTopic = initialTopicName || "";
    setSubject(nextSubject);
    setTopicName(nextTopic);
    setFocusQuestion("");
    setError("");
    setResult(null);
    if (nextTopic.trim()) {
      runExplain(nextSubject, nextTopic, "");
    }
  }, [isOpen, initialSubject, initialTopicName, subjects]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!topicName.trim()) {
      setError("Please enter a topic name to explain.");
      return;
    }
    runExplain(subject, topicName, focusQuestion);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="panel-title-row">
            <Sparkles size={19} className="icon-indigo" />
            <div>
              <h3>AI Topic Explainer</h3>
              <p className="muted-sm">
                Get a clear conceptual breakdown for any topic you want to revise
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close topic explainer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          <div className="two-col">
            <label>
              Subject
              <input
                type="text"
                list="explainer-subject-list"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Operating Systems"
                required
              />
              <datalist id="explainer-subject-list">
                {subjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>

            <label>
              Topic Name
              <input
                type="text"
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder="e.g., Red-Black Tree Rotations"
                required
              />
            </label>
          </div>

          <label>
            Specific Question or Confusion (Optional)
            <input
              type="text"
              value={focusQuestion}
              onChange={(e) => setFocusQuestion(e.target.value)}
              placeholder="e.g., When do we recolor vs rotate?"
            />
          </label>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading}
            >
              <Sparkles size={15} />
              {loading ? "Generating Explanation..." : "Explain with Gemini"}
            </button>
          </div>
        </form>

        {error && (
          <div className="error-banner" style={{ marginTop: 12 }}>
            <span>
              <AlertCircle
                size={15}
                style={{ verticalAlign: "text-bottom", marginRight: 6 }}
              />
              {error}
            </span>
          </div>
        )}

        {loading && !result && (
          <div className="empty-box" style={{ marginTop: 14 }}>
            Generating a tailored explanation for{" "}
            <strong>{topicName || "this topic"}</strong>...
          </div>
        )}

        {result && (
          <div className="explainer-result-card">
            <div className="between-row" style={{ marginBottom: 10 }}>
              <div className="quiz-history-top">
                <span className="subject-pill">{result.subject}</span>
                <strong>{result.topic_name}</strong>
              </div>
              <span className="diff-chip">{result.model_used}</span>
            </div>

            <div className="explainer-section">
              <div className="explainer-section-title">
                <BookOpen size={14} className="icon-indigo" />
                <span>Core Intuition</span>
              </div>
              <p>{result.summary}</p>
            </div>

            {result.key_concepts?.length > 0 && (
              <div className="explainer-section">
                <div className="explainer-section-title">
                  <Brain size={14} className="icon-indigo" />
                  <span>Key Concepts</span>
                </div>
                <ul className="explainer-bullets">
                  {result.key_concepts.map((kc, idx) => (
                    <li key={idx}>{kc}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="explainer-section">
              <div className="explainer-section-title">
                <Lightbulb size={14} className="icon-indigo" />
                <span>Worked Example / Analogy</span>
              </div>
              <p>{result.worked_example}</p>
            </div>

            <div className="two-col" style={{ marginTop: 10 }}>
              <div className="explainer-callout warning">
                <span className="label-xs">Common Pitfall</span>
                <p>{result.common_pitfall}</p>
              </div>
              <div className="explainer-callout indigo">
                <span className="label-xs">Active Recall Check</span>
                <p>{result.recall_tip}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
