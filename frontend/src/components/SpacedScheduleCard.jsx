import React from "react";
import { Calendar, Repeat, TrendingUp } from "lucide-react";

export default function SpacedScheduleCard({ schedule = [] }) {
  if (!schedule.length) return null;

  return (
    <div className="panel">
      <div className="panel-header">
        <div className="panel-title-row">
          <Repeat size={18} className="icon-indigo" />
          <div>
            <h3>4-Cycle ML Spaced-Repetition Schedule</h3>
            <p className="muted-sm">
              Each timely review boosts predicted memory half-life and stretches
              the next interval.
            </p>
          </div>
        </div>
      </div>

      <div className="schedule-grid">
        {schedule.map((step) => (
          <div key={step.review_number} className="schedule-step">
            <div className="step-badge">Review #{step.review_number}</div>
            <div className="step-date">
              <Calendar size={14} />
              <span>{step.recommended_date}</span>
            </div>
            <div className="step-metrics">
              <div>
                <span className="label-xs">Interval</span>
                <strong>+{step.interval_days} days</strong>
              </div>
              <div>
                <span className="label-xs">Half-Life</span>
                <strong className="text-emerald">
                  <TrendingUp size={13} /> {step.predicted_half_life_days}d
                </strong>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
