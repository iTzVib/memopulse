import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  BookOpen,
  BrainCircuit,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Sliders,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { api, clearToken, getToken, setUnauthorizedHandler } from "./api";
import TopicsDashboard from "./components/TopicsDashboard";
import SimulatorView from "./components/SimulatorView";
import ModelInsights from "./components/ModelInsights";
import QuizLabView from "./components/QuizLabView";
import LoginPage from "./components/LoginPage";
import TopicExplainerModal from "./components/TopicExplainerModal";

const TABS = [
  { id: "dashboard", label: "Study Tracker", icon: LayoutDashboard },
  { id: "quiz", label: "Quiz / Recall Lab", icon: FlaskConical },
  { id: "simulator", label: "ML Decay Simulator", icon: Sliders },
  { id: "insights", label: "ML Model Insights", icon: BarChart3 },
];

const EMPTY_SUMMARY = {
  total_topics: 0,
  avg_retention_pct: 0,
  avg_half_life_days: 0,
  topics_needing_review: 0,
};

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeTab, setActiveTab] = useState("dashboard");
  const [topics, setTopics] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [subjects, setSubjects] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [quizHistory, setQuizHistory] = useState(null);
  const [topicQuizPerformance, setTopicQuizPerformance] = useState(null);
  const [quizInitialConfig, setQuizInitialConfig] = useState(null);
  const [selectedTopicId, setSelectedTopicId] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notifOpen, setNotifOpen] = useState(false);
  const [browserNotifStatus, setBrowserNotifStatus] = useState(() =>
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported"
  );
  const notifiedIdsRef = useRef(new Set());
  const [explainerModal, setExplainerModal] = useState({
    open: false,
    subject: "",
    topicName: "",
  });

  const urgent50Topics = useMemo(
    () =>
      topics.filter((t) => (t.analysis?.current_retention_pct ?? 100) <= 50.0),
    [topics]
  );

  const openTopicExplainer = useCallback(
    ({ subject = "", topicName = "" } = {}) => {
      setNotifOpen(false);
      setExplainerModal({
        open: true,
        subject: subject || subjects[0] || "Machine Learning",
        topicName: topicName || "",
      });
    },
    [subjects]
  );

  useEffect(() => {
    if (
      browserNotifStatus !== "granted" ||
      typeof window === "undefined" ||
      !("Notification" in window)
    ) {
      return;
    }
    urgent50Topics.forEach((t) => {
      if (!notifiedIdsRef.current.has(t.id)) {
        notifiedIdsRef.current.add(t.id);
        new window.Notification("MemoPulse: Time to Revise!", {
          body: `"${t.topic_name}" dropped to ${t.analysis.current_retention_pct}% on your forgetting curve.`,
        });
      }
    });
  }, [urgent50Topics, browserNotifStatus]);

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await window.Notification.requestPermission();
    setBrowserNotifStatus(perm);
  };

  const resetAppState = useCallback(() => {
    setTopics([]);
    setSummary(EMPTY_SUMMARY);
    setSubjects([]);
    setMetrics(null);
    setQuizHistory(null);
    setTopicQuizPerformance(null);
    setQuizInitialConfig(null);
    setSelectedTopicId(null);
    setActiveTab("dashboard");
    setError("");
    setNotifOpen(false);
    notifiedIdsRef.current = new Set();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearToken();
      setUser(null);
      resetAppState();
    });
    return () => setUnauthorizedHandler(null);
  }, [resetAppState]);

  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      const token = getToken();
      if (!token) {
        if (active) {
          setAuthChecking(false);
          setLoading(false);
        }
        return;
      }
      try {
        const res = await api.getMe();
        if (active) {
          setUser(res.user);
        }
      } catch {
        clearToken();
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) {
          setAuthChecking(false);
        }
      }
    };
    verifySession();
    return () => {
      active = false;
    };
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setError("");
    setLoading(true);
    try {
      const [topicsRes, subjectsRes, metricsRes, quizHistRes, quizTopicRes] =
        await Promise.all([
          api.getTopics(),
          api.getSubjects(),
          api.getModelMetrics(),
          api.getQuizHistory({ limit: 25 }),
          api.getQuizTopicPerformance(),
        ]);
      setTopics(topicsRes.topics);
      setSummary(topicsRes.summary);
      setSubjects(subjectsRes.subjects);
      setMetrics(metricsRes);
      setQuizHistory(quizHistRes);
      setTopicQuizPerformance(quizTopicRes);
      if (topicsRes.topics.length) {
        setSelectedTopicId((prev) =>
          prev && topicsRes.topics.some((t) => t.id === prev)
            ? prev
            : topicsRes.topics[0].id
        );
      } else {
        setSelectedTopicId(null);
      }
    } catch (err) {
      setError(
        err.message ||
          "Could not connect to FastAPI backend at http://127.0.0.1:8000"
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadAll();
    }
  }, [user, loadAll]);

  const handleAuthenticated = (authenticatedUser) => {
    resetAppState();
    setLoading(true);
    setUser(authenticatedUser);
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    resetAppState();
  };

  const handleCreateTopic = async (payload) => {
    const res = await api.createTopic(payload);
    await loadAll();
    if (res.topic?.id) setSelectedTopicId(res.topic.id);
  };

  const handleSeedDemoTopics = async () => {
    await api.seedDemoTopics();
    await loadAll();
  };

  const handleLogReview = async (topicId, payload) => {
    await api.logReview(topicId, payload);
    await loadAll();
  };

  const handleDeleteTopic = async (topicId) => {
    await api.deleteTopic(topicId);
    await loadAll();
  };

  const handleRetrain = async () => {
    const res = await api.retrainModel();
    setMetrics(res.metrics);
    await loadAll();
  };

  const handleOpenQuizLab = (presetConfig = null) => {
    if (presetConfig) {
      setQuizInitialConfig({ ...presetConfig, _ts: Date.now() });
    }
    setActiveTab("quiz");
  };

  const handleReviewWeakTopic = (weakInfo) => {
    if (weakInfo?.studyTopicId && topics.some((t) => t.id === weakInfo.studyTopicId)) {
      setSelectedTopicId(weakInfo.studyTopicId);
      setActiveTab("dashboard");
      return true;
    }
    return false;
  };

  if (authChecking) {
    return (
      <div className="auth-shell">
        <div className="panel empty-box">Checking student session...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="notif-anchor">
            <button
              type="button"
              className={`notif-bell-btn ${
                urgent50Topics.length > 0 ? "has-alerts" : ""
              }`}
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label="50% forgetting curve revision notifications"
              title="50% Forgetting Curve Revision Notifier"
            >
              <Bell size={16} />
              {urgent50Topics.length > 0 && (
                <span className="notif-badge">{urgent50Topics.length}</span>
              )}
            </button>

            {notifOpen && (
              <div className="notif-popover">
                <div className="between-row" style={{ marginBottom: 8 }}>
                  <strong style={{ fontSize: "0.88rem" }}>
                    50% Forgetting Curve Alerts
                  </strong>
                  {browserNotifStatus === "default" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={handleEnableBrowserAlerts}
                    >
                      Enable Browser Alerts
                    </button>
                  )}
                </div>

                {!urgent50Topics.length ? (
                  <p className="muted-sm" style={{ margin: "6px 0 0" }}>
                    All tracked topics are currently above 50% predicted
                    retention.
                  </p>
                ) : (
                  <div className="notif-list">
                    {urgent50Topics.map((t) => (
                      <div key={t.id} className="notif-item">
                        <div className="between-row">
                          <strong style={{ fontSize: "0.84rem" }}>
                            {t.topic_name}
                          </strong>
                          <span className="status-badge badge-danger">
                            {t.analysis.current_retention_pct}%
                          </span>
                        </div>
                        <span className="muted-sm">
                          {t.subject} · {t.days_since_study}d since last review
                        </span>
                        <div className="notif-item-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              setSelectedTopicId(t.id);
                              setActiveTab("dashboard");
                              setNotifOpen(false);
                            }}
                          >
                            <BookOpen size={12} /> Revise
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() =>
                              openTopicExplainer({
                                subject: t.subject,
                                topicName: t.topic_name,
                              })
                            }
                          >
                            <Sparkles size={12} /> Explain
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                              setNotifOpen(false);
                              handleOpenQuizLab({
                                subject: t.subject,
                                topicId: t.id,
                                topicName: t.topic_name,
                                difficulty: "Medium",
                                count: 5,
                              });
                            }}
                          >
                            <FlaskConical size={12} /> Quiz
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="brand">
            <div className="brand-logo">
              <BrainCircuit size={22} />
            </div>
            <div>
              <h1>MemoPulse ML</h1>
              <span>Student Memory Decay &amp; Spaced-Repetition Analyzer</span>
            </div>
          </div>
        </div>

        <nav className="tab-nav">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                className={`tab-btn ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="user-cluster">
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => openTopicExplainer({})}
            title="Ask Gemini to explain any topic"
          >
            <Sparkles size={14} />
            AI Explainer
          </button>

          <div className="user-pill" title={user.email}>
            <UserIcon size={14} />
            <span>
              <strong>{user.full_name}</strong>{" "}
              <span className="muted-sm">@{user.username}</span>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleLogout}
            title="Sign out"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </header>

      <main className="main-container">
        {error && (
          <div className="error-banner">
            <strong>Backend Connection Issue:</strong> {error}. Make sure the
            FastAPI server is running on port 8000.
            <button className="btn btn-sm btn-secondary" onClick={loadAll}>
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="panel empty-box">
            Initializing your personalized ML forgetting curves...
          </div>
        ) : (
          <>
            {activeTab === "dashboard" && (
              <TopicsDashboard
                topics={topics}
                summary={summary}
                subjects={subjects}
                selectedTopicId={selectedTopicId}
                quizHistory={quizHistory}
                topicQuizPerformance={topicQuizPerformance}
                urgent50Topics={urgent50Topics}
                onSelectTopic={setSelectedTopicId}
                onCreateTopic={handleCreateTopic}
                onSeedDemoTopics={handleSeedDemoTopics}
                onLogReview={handleLogReview}
                onDeleteTopic={handleDeleteTopic}
                onOpenQuizLab={handleOpenQuizLab}
                onExplainTopic={openTopicExplainer}
              />
            )}

            {activeTab === "quiz" && (
              <QuizLabView
                subjects={subjects}
                topics={topics}
                quizHistory={quizHistory}
                initialConfig={quizInitialConfig}
                onQuizCompleted={loadAll}
                onReturnToDashboard={() => setActiveTab("dashboard")}
                onReviewWeakTopic={handleReviewWeakTopic}
                onExplainTopic={openTopicExplainer}
              />
            )}

            {activeTab === "simulator" && (
              <SimulatorView
                subjects={subjects}
                onSaveAsTopic={async (payload) => {
                  await handleCreateTopic(payload);
                }}
              />
            )}

            {activeTab === "insights" && (
              <ModelInsights metrics={metrics} onRetrain={handleRetrain} />
            )}
          </>
        )}
      </main>

      <TopicExplainerModal
        isOpen={explainerModal.open}
        initialSubject={explainerModal.subject}
        initialTopicName={explainerModal.topicName}
        subjects={subjects}
        onClose={() =>
          setExplainerModal((prev) => ({ ...prev, open: false }))
        }
      />
    </div>
  );
}
