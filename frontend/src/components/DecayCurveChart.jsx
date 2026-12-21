import React, { useState } from "react";

export default function DecayCurveChart({
  curvePoints = [],
  thresholdPct = 80,
  thresholdDay = null,
  daysSinceStudy = null,
  title = "Personalized Forgetting Curve",
  subtitle = "ML Half-Life Regression vs. Standard Ebbinghaus Baseline",
}) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!curvePoints.length) {
    return (
      <div className="chart-empty">No forgetting curve data available.</div>
    );
  }

  const width = 720;
  const height = 310;
  const pad = { top: 22, right: 24, bottom: 42, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxDay = curvePoints[curvePoints.length - 1].day || 30;
  const xScale = (day) => pad.left + (day / maxDay) * plotW;
  const yScale = (pct) => pad.top + ((100 - pct) / 100) * plotH;

  const buildPath = (key) =>
    curvePoints
      .map(
        (pt, idx) =>
          `${idx === 0 ? "M" : "L"} ${xScale(pt.day).toFixed(1)} ${yScale(
            pt[key]
          ).toFixed(1)}`
      )
      .join(" ");

  const mlLinePath = buildPath("ml_retention");
  const stdLinePath = buildPath("standard_retention");

  const mlAreaPath = `${mlLinePath} L ${xScale(maxDay).toFixed(1)} ${yScale(
    0
  ).toFixed(1)} L ${xScale(0).toFixed(1)} ${yScale(0).toFixed(1)} Z`;

  const thresholdY = yScale(thresholdPct);
  const activePoint =
    hoverIdx !== null && curvePoints[hoverIdx] ? curvePoints[hoverIdx] : null;

  const handleMouseMove = (e) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedDay = Math.round(
      Math.max(0, Math.min(maxDay, ((relX - pad.left) / plotW) * maxDay))
    );
    const idx = curvePoints.findIndex((p) => p.day === clampedDay);
    if (idx !== -1) setHoverIdx(idx);
  };

  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="muted-sm">{subtitle}</p>
        </div>
        <div className="chart-legend">
          <span className="legend-item">
            <span className="legend-dot ml" />
            ML Personalized
          </span>
          <span className="legend-item">
            <span className="legend-dot std" />
            Standard Ebbinghaus
          </span>
          <span className="legend-item">
            <span className="legend-dot thresh" />
            {thresholdPct}% Target
          </span>
        </div>
      </div>

      <div className="svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="decay-svg"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="mlFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid */}
          {[0, 20, 40, 60, 80, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                y1={yScale(tick)}
                x2={width - pad.right}
                y2={yScale(tick)}
                stroke="rgba(148, 163, 184, 0.16)"
                strokeWidth="1"
              />
              <text
                x={pad.left - 10}
                y={yScale(tick) + 4}
                textAnchor="end"
                className="axis-label"
              >
                {tick}%
              </text>
            </g>
          ))}

          {/* Vertical Day Ticks */}
          {[0, 5, 10, 15, 20, 25, 30]
            .filter((d) => d <= maxDay)
            .map((day) => (
              <g key={day}>
                <line
                  x1={xScale(day)}
                  y1={pad.top}
                  x2={xScale(day)}
                  y2={height - pad.bottom}
                  stroke="rgba(148, 163, 184, 0.1)"
                  strokeWidth="1"
                />
                <text
                  x={xScale(day)}
                  y={height - pad.bottom + 18}
                  textAnchor="middle"
                  className="axis-label"
                >
                  Day {day}
                </text>
              </g>
            ))}

          {/* Target Threshold Line */}
          <line
            x1={pad.left}
            y1={thresholdY}
            x2={width - pad.right}
            y2={thresholdY}
            stroke="#10b981"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />

          {/* ML Area & Curves */}
          <path d={mlAreaPath} fill="url(#mlFill)" />
          <path
            d={stdLinePath}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeDasharray="5 5"
          />
          <path
            d={mlLinePath}
            fill="none"
            stroke="#6366f1"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Optimal Review Day Marker */}
          {thresholdDay !== null &&
            thresholdDay >= 0 &&
            thresholdDay <= maxDay && (
              <g>
                <line
                  x1={xScale(thresholdDay)}
                  y1={thresholdY}
                  x2={xScale(thresholdDay)}
                  y2={height - pad.bottom}
                  stroke="#10b981"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={xScale(thresholdDay)}
                  cy={thresholdY}
                  r="5.5"
                  fill="#10b981"
                  stroke="#0f172a"
                  strokeWidth="2"
                />
                <text
                  x={Math.min(xScale(thresholdDay) + 8, width - 125)}
                  y={thresholdY - 10}
                  className="marker-label emerald"
                >
                  Review @ Day {thresholdDay}
                </text>
              </g>
            )}

          {/* Current Elapsed Day Marker */}
          {daysSinceStudy !== null &&
            daysSinceStudy >= 0 &&
            daysSinceStudy <= maxDay && (
              <g>
                <line
                  x1={xScale(daysSinceStudy)}
                  y1={pad.top}
                  x2={xScale(daysSinceStudy)}
                  y2={height - pad.bottom}
                  stroke="#f59e0b"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
                <text
                  x={Math.min(xScale(daysSinceStudy) + 6, width - 105)}
                  y={pad.top + 14}
                  className="marker-label amber"
                >
                  Today ({daysSinceStudy}d)
                </text>
              </g>
            )}

          {/* Hover Crosshair */}
          {activePoint && (
            <g>
              <line
                x1={xScale(activePoint.day)}
                y1={pad.top}
                x2={xScale(activePoint.day)}
                y2={height - pad.bottom}
                stroke="#cbd5e1"
                strokeWidth="1"
              />
              <circle
                cx={xScale(activePoint.day)}
                cy={yScale(activePoint.ml_retention)}
                r="5"
                fill="#6366f1"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <circle
                cx={xScale(activePoint.day)}
                cy={yScale(activePoint.standard_retention)}
                r="4"
                fill="#94a3b8"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>

        {activePoint && (
          <div className="chart-tooltip-bar">
            <span>
              <strong>Day {activePoint.day}</strong>
            </span>
            <span className="tt-ml">
              ML Predicted: <strong>{activePoint.ml_retention}%</strong>
            </span>
            <span className="tt-std">
              Std. Ebbinghaus:{" "}
              <strong>{activePoint.standard_retention}%</strong>
            </span>
            <span className="tt-diff">
              Delta:{" "}
              <strong>
                {activePoint.ml_retention - activePoint.standard_retention >= 0
                  ? "+"
                  : ""}
                {(
                  activePoint.ml_retention - activePoint.standard_retention
                ).toFixed(1)}
                %
              </strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
