import React, { useState } from "react";
import { BarChart3, Cpu, Database, FlaskConical, RefreshCw, ShieldCheck } from "lucide-react";

export default function ModelInsights({ metrics, onRetrain }) {
  const [retraining, setRetraining] = useState(false);

  if (!metrics) {
    return <div className="panel empty-box">Loading ML pipeline metrics...</div>;
  }

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      await onRetrain();
    } finally {
      setRetraining(false);
    }
  };

  const maxImp = Math.max(
    ...(metrics.feature_importances || []).map((f) => f.importance),
    0.01
  );
  const quizMl = metrics.quiz_ml_integration;

  return (
    <div className="insights-wrap">
      <div className="panel between-row">
        <div className="panel-title-row">
          <Cpu size={20} className="icon-indigo" />
          <div>
            <h3>Machine Learning Pipeline &amp; Validation Metrics</h3>
            <p className="muted-sm">
              Trained on {metrics.dataset_size} total observations (
              {metrics.synthetic_samples} synthetic cognitive records +{" "}
              {metrics.live_feedback_samples} live student recall logs)
            </p>
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={handleRetrain}
          disabled={retraining}
        >
          <RefreshCw size={15} className={retraining ? "spin" : ""} />
          {retraining ? "Retraining..." : "Retrain Pipeline"}
        </button>
      </div>

      {/* Half-Life Predictor Metrics */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-icon indigo">
            <Database size={20} />
          </div>
          <div>
            <span className="kpi-label">Training + Test Samples</span>
            <strong className="kpi-value">{metrics.dataset_size}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon emerald">
            <BarChart3 size={20} />
          </div>
          <div>
            <span className="kpi-label">Half-Life Regressor R²</span>
            <strong className="kpi-value">
              {metrics.half_life_metrics?.r2}
            </strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon violet">
            <Cpu size={20} />
          </div>
          <div>
            <span className="kpi-label">Half-Life MAE</span>
            <strong className="kpi-value">
              {metrics.half_life_metrics?.mae_days} days
            </strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-icon amber">
            <BarChart3 size={20} />
          </div>
          <div>
            <span className="kpi-label">Retention Model R²</span>
            <strong className="kpi-value">{metrics.best_retention_r2}</strong>
          </div>
        </div>
      </div>

      <div className="split-layout equal">
        {/* Benchmark Comparison Table */}
        <div className="panel">
          <div className="panel-header">
            <h3>Model Benchmark Comparison (80/20 Held-Out Test)</h3>
            <p className="muted-sm">
              Direct recall probability prediction across scikit-learn
              regressors
            </p>
          </div>
          <table className="metrics-table">
            <thead>
              <tr>
                <th>Algorithm</th>
                <th>MAE ↓</th>
                <th>RMSE ↓</th>
                <th>R² Score ↑</th>
              </tr>
            </thead>
            <tbody>
              {(metrics.retention_benchmarks || []).map((row) => (
                <tr
                  key={row.model}
                  className={
                    row.model === "Gradient Boosting" ? "active-row" : ""
                  }
                >
                  <td>
                    <strong>{row.model}</strong>
                    {row.model === "Gradient Boosting" && (
                      <span className="tag-selected">Active</span>
                    )}
                  </td>
                  <td>{row.mae}</td>
                  <td>{row.rmse}</td>
                  <td>
                    <strong>{row.r2}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Feature Importances */}
        <div className="panel">
          <div className="panel-header">
            <h3>Learned Feature Importances</h3>
            <p className="muted-sm">
              Relative influence of each study &amp; cognitive variable on
              memory retention
            </p>
          </div>
          <div className="importance-list">
            {(metrics.feature_importances || []).map((item) => (
              <div key={item.feature} className="importance-row">
                <div className="importance-meta">
                  <span>{item.label}</span>
                  <strong>{(item.importance * 100).toFixed(1)}%</strong>
                </div>
                <div className="importance-bar-bg">
                  <div
                    className="importance-bar-fill"
                    style={{
                      width: `${Math.max(4, (item.importance / maxImp) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quiz-Enhanced ML Integration & Gated Adoption */}
      {quizMl && (
        <div className="panel">
          <div className="panel-header between" style={{ flexWrap: "wrap" }}>
            <div className="panel-title-row">
              <FlaskConical size={18} className="icon-indigo" />
              <div>
                <h3>Quiz-Enhanced Retention Pipeline &amp; Adoption Gate</h3>
                <p className="muted-sm">{quizMl.reason}</p>
              </div>
            </div>
            <span
              className={`status-badge ${
                quizMl.adopted
                  ? "badge-success"
                  : quizMl.status === "collecting_data"
                  ? "badge-warning"
                  : "badge-danger"
              }`}
            >
              {quizMl.adopted
                ? "Quiz-Enhanced Active"
                : quizMl.status === "collecting_data"
                ? `Collecting Data (${quizMl.real_observations}/${quizMl.min_required_observations})`
                : "Baseline Retained"}
            </span>
          </div>

          <div className="split-layout equal">
            <div>
              <h4 style={{ margin: "0 0 8px", fontSize: "0.92rem" }}>
                Chronological Out-of-Sample Evaluation (Real Quizzes Only)
              </h4>
              {quizMl.baseline_eval && quizMl.candidate_eval ? (
                <table className="metrics-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>MAE ↓</th>
                      <th>RMSE ↓</th>
                      <th>R² ↑</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className={!quizMl.adopted ? "active-row" : ""}>
                      <td>
                        <strong>Preserved Baseline</strong>
                        {!quizMl.adopted && (
                          <span className="tag-selected">Active</span>
                        )}
                      </td>
                      <td>{quizMl.baseline_eval.mae}</td>
                      <td>{quizMl.baseline_eval.rmse}</td>
                      <td>
                        <strong>{quizMl.baseline_eval.r2}</strong>
                      </td>
                    </tr>
                    <tr className={quizMl.adopted ? "active-row" : ""}>
                      <td>
                        <strong>Quiz-Enhanced Candidate</strong>
                        {quizMl.adopted && (
                          <span className="tag-selected">Adopted</span>
                        )}
                      </td>
                      <td>{quizMl.candidate_eval.mae}</td>
                      <td>{quizMl.candidate_eval.rmse}</td>
                      <td>
                        <strong>{quizMl.candidate_eval.r2}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div className="quiz-availability-note">
                  <ShieldCheck size={16} className="icon-indigo" />
                  <span>
                    Evaluating strictly on real completed quizzes (
                    <strong>{quizMl.real_observations}</strong> recorded,{" "}
                    <strong>{quizMl.min_required_observations}</strong> minimum
                    required for chronological train/test comparison). No
                    synthetic quiz labels are used.
                  </span>
                </div>
              )}
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px", fontSize: "0.92rem" }}>
                Tracked Causal Quiz ML Features ({quizMl.tracked_features?.length || 0})
              </h4>
              <div className="quiz-feature-chips">
                {(quizMl.tracked_features || []).map((feat) => (
                  <span key={feat.feature} className="diff-chip">
                    {feat.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Methodology Explanation */}
      <div className="panel methodology-card">
        <h3>Mathematical &amp; ML Methodology</h3>
        <p>
          MemoPulse combines classical cognitive psychology with supervised
          machine learning using <strong>Half-Life Regression (HLR)</strong>:
        </p>
        <div className="math-box">
          <code>R(t) = 2^(-t / h_ML(x))</code>
        </div>
        <p className="muted-sm">
          Instead of assuming a fixed forgetting constant for every student and
          topic, a <code>GradientBoostingRegressor</code> predicts each
          topic&apos;s personalized log-half-life <code>log(h)</code> from
          difficulty, study duration, prior spaced repetitions, focus score,
          sleep hours, and spacing strategy. The optimal review date is solved
          analytically as <code>t* = -h · log2(threshold)</code>, and every live
          recall test you submit appends a new empirical observation for
          retraining.
        </p>
      </div>
    </div>
  );
}
