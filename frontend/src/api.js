const API_BASE = import.meta.env.VITE_API_URL || "";
const TOKEN_STORAGE_KEY = "memopulse_auth_token";

let unauthorizedHandler = null;

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearToken() {
  setToken("");
}

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data.detail || detail;
    } catch {
      // ignore json parse errors
    }
    if (
      res.status === 401 &&
      !path.startsWith("/auth/login") &&
      !path.startsWith("/auth/register") &&
      typeof unauthorizedHandler === "function"
    ) {
      unauthorizedHandler();
    }
    throw new Error(detail);
  }

  return res.json();
}

export const api = {
  getHealth: () => request("/health"),

  // Auth
  register: async (payload) => {
    const res = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.token) setToken(res.token);
    return res;
  },
  login: async (payload) => {
    const res = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.token) setToken(res.token);
    return res;
  },
  logout: async () => {
    try {
      if (getToken()) {
        await request("/auth/logout", { method: "POST" });
      }
    } finally {
      clearToken();
    }
  },
  getMe: () => request("/auth/me"),

  // Topics & ML
  getSubjects: () => request("/subjects"),
  getTopics: () => request("/topics"),
  createTopic: (payload) =>
    request("/topics", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  seedDemoTopics: () =>
    request("/topics/seed-demo", {
      method: "POST",
    }),
  logReview: (topicId, payload) =>
    request(`/topics/${topicId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteTopic: (topicId) =>
    request(`/topics/${topicId}`, {
      method: "DELETE",
    }),
  predictDecay: (payload) =>
    request("/predict", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getModelMetrics: () => request("/model/metrics"),
  retrainModel: () =>
    request("/model/retrain", {
      method: "POST",
    }),

  // Quiz & Gemini Generation
  getQuizQuestions: ({
    subject,
    topic_id,
    topic_name,
    custom_topic,
    difficulty,
    count,
  }) => {
    const params = new URLSearchParams({
      subject,
      difficulty,
      count: String(count),
    });
    if (topic_id) params.set("topic_id", topic_id);
    if (topic_name) params.set("topic_name", topic_name);
    if (custom_topic) params.set("custom_topic", custom_topic);
    return request(`/quiz/questions?${params.toString()}`);
  },
  submitQuiz: (payload) =>
    request("/quiz/submit", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getQuizHistory: ({ subject, limit } = {}) => {
    const params = new URLSearchParams();
    if (subject) params.set("subject", subject);
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return request(`/quiz/history${qs ? `?${qs}` : ""}`);
  },
  getQuizAttemptDetail: (attemptId) =>
    request(`/quiz/history/${encodeURIComponent(attemptId)}`),
  getQuizTopicPerformance: () => request("/quiz/performance/topics"),

  // Gemini AI Explainers
  explainAnswer: (payload) =>
    request("/explain/answer", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  explainTopic: (payload) =>
    request("/explain/topic", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
