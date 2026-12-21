import React, { useEffect, useState } from "react";
import { BookmarkPlus, Sliders, Sparkles } from "lucide-react";
import { api } from "../api";
import DecayCurveChart from "./DecayCurveChart";
import SpacedScheduleCard from "./SpacedScheduleCard";

export default function SimulatorView({ subjects, onSaveAsTopic }) {
  const [params, setParams] = useState({
    subject: subjects[0] || "Machine Learning",
    topic_name: "Transformer Attention Mechanism",
    difficulty: 4,
    study_duration_min: 50,
    prior_reviews: 2,
    focus_score: 4,
    sleep_hours: 7.5,
    spaced_practice: true,
    days_since_study: 3,
    retention_threshold: 0.8,
  });

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.predictDecay(params);
        if (!cancelled) setResult(res.analysis);
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [params]);

  const handleSave = async () => {
    await onSaveAsTopic({
      subject: params.subject,
      topic_name: params.topic_name || "Simulated Topic",
      difficulty: params.difficulty,
      study_duration_min: params.study_duration_min,
      prior_reviews: params.prior_reviews,
      focus_score: params.focus_score,
      sleep_hours: params.sleep_hours,
      spaced_practice: params.spaced_practice,
      retention_threshold: params.retention_threshold,
      days_ago: params.days_since_study,
    });
    setSavedMsg("Saved to Study Tracker!");
    setTimeout(() => setSavedMsg(""), 3000);
  };

  return (
    <div className="split-layout simulator-grid">
      {/* Left: ML Parameters Control Panel */}
      <div className="panel">
        <div className="panel-header between">
          <div className="panel-title-row">
            <Sliders size={18} className="icon-indigo" />
            <div>
              <h3>Cognitive & Study Inputs</h3>
              <p className="muted-sm">
                Adjust parameters to run live ML predictions
              </p>
            </div>
          </div>
          {loading && <span className="pill-live">Predicting...</span>}
        </div>

        <div className="form-grid">
          <label>
            Subject
            <select
              value={params.subject}
              onChange={(e) =>
                setParams({ ...params, subject: e.target.value })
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
              value={params.topic_name}
              onChange={(e) =>
                setParams({ ...params, topic_name: e.target.value })
              }
            />
          </label>

          <label>
            Topic Difficulty (1 Easy – 5 Hard):{" "}
            <strong>{params.difficulty} / 5</strong>
            <input
              type="range"
              min="1"
              max="5"
              value={params.difficulty}
              onChange={(e) =>
                setParams({ ...params, difficulty: Number(e.target.value) })
              }
            />
          </label>

          <label>
            Study Session Duration:{" "}
            <strong>{params.study_duration_min} min</strong>
            <input
              type="range"
              min="15"
              max="150"
              step="5"
              value={params.study_duration_min}
              onChange={(e) =>
                setParams({
                  ...params,
                  study_duration_min: Number(e.target.value),
                })
              }
            />
          </label>

          <label>
            Prior Spaced Reviews: <strong>{params.prior_reviews}</strong>
            <input
              type="range"
              min="0"
              max="10"
              value={params.prior_reviews}
              onChange={(e) =>
                setParams({ ...params, prior_reviews: Number(e.target.value) })
              }
            />
          </label>

          <label>
            Focus & Attention Quality:{" "}
            <strong>{params.focus_score} / 5</strong>
            <input
              type="range"
              min="1"
              max="5"
              value={params.focus_score}
              onChange={(e) =>
                setParams({ ...params, focus_score: Number(e.target.value) })
              }
            />
          </label>

          <label>
            Sleep Duration: <strong>{params.sleep_hours} hrs</strong>
            <input
              type="range"
              min="4"
              max="9.5"
              step="0.5"
              value={params.sleep_hours}
              onChange={(e) =>
                setParams({ ...params, sleep_hours: Number(e.target.value) })
              }
            />
          </label>

          <label>
            Days Elapsed Since Study:{" "}
            <strong>{params.days_since_study} days</strong>
            <input
              type="range"
              min="0"
              max="25"
              step="0.5"
              value={params.days_since_study}
              onChange={(e) =>
                setParams({
                  ...params,
                  days_since_study: Number(e.target.value),
                })
              }
            />
          </label>

          <label>
            Target Retention Threshold:{" "}
            <strong>{Math.round(params.retention_threshold * 100)}%</strong>
            <input
              type="range"
              min="0.6"
              max="0.95"
              step="0.05"
              value={params.retention_threshold}
              onChange={(e) =>
                setParams({
                  ...params,
                  retention_threshold: Number(e.target.value),
                })
              }
            />
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={params.spaced_practice}
              onChange={(e) =>
                setParams({ ...params, spaced_practice: e.target.checked })
              }
            />
            <span>Spaced practice enabled (vs. cramming)</span>
          </label>

          <button className="btn btn-primary full-w" onClick={handleSave}>
            <BookmarkPlus size={16} /> Save Scenario to Study Tracker
          </button>
          {savedMsg && <div className="inline-success">{savedMsg}</div>}
        </div>
      </div>

      {/* Right: Live Prediction Outputs */}
      <div className="analytics-col">
        {result && (
          <>
            <div className="kpi-grid four-up">
              <div className="kpi-card compact">
                <span className="kpi-label">Predicted Half-Life</span>
                <strong className="kpi-value">
                  {result.predicted_half_life_days}d
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">
                  Recall @ Day {params.days_since_study}
                </span>
                <strong className="kpi-value">
                  {result.current_retention_pct}%
                </strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Optimal Review Day</span>
                <strong className="kpi-value">Day {result.threshold_day}</strong>
              </div>
              <div className="kpi-card compact">
                <span className="kpi-label">Cognitive Status</span>
                <strong className="kpi-value sm-text">{result.status}</strong>
              </div>
            </div>

            <DecayCurveChart
              curvePoints={result.curve_points}
              thresholdPct={result.retention_threshold_pct}
              thresholdDay={result.threshold_day}
              daysSinceStudy={params.days_since_study}
              title={`Simulated Decay: ${params.topic_name || "Topic"}`}
              subtitle={`Direct ML Regressor Estimate at Day ${params.days_since_study}: ${result.direct_ml_retention_pct}% | Half-Life Curve: ${result.current_retention_pct}%`}
            />

            <SpacedScheduleCard schedule={result.spaced_schedule} />

            <div className="panel formula-callout">
              <Sparkles size={17} className="icon-indigo" />
              <span>
                <strong>How this works:</strong> Our Gradient Boosting regressor
                estimates your personal memory half-life{" "}
                <code>h = {result.predicted_half_life_days} days</code> from
                study &amp; cognitive features, then models decay as{" "}
                <code>R(t) = 2^(-t / h)</code>.
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
