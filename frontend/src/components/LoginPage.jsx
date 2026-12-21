import React, { useState } from "react";
import {
  AlertCircle,
  BrainCircuit,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Sparkles,
  User,
} from "lucide-react";
import { api } from "../api";

function StudyBackgroundPattern() {
  return (
    <div className="auth-bg-art" aria-hidden="true">
      <svg
        className="auth-bg-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <defs>
          <radialGradient id="authGlowTop" cx="50%" cy="18%" r="55%">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.22" />
            <stop offset="55%" stopColor="#8b5cf6" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#080d1b" stopOpacity="0" />
          </radialGradient>
          <pattern
            id="studyDotGrid"
            width="36"
            height="36"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="1" fill="#a5b4fc" fillOpacity="0.14" />
          </pattern>
        </defs>

        <rect width="1440" height="900" fill="url(#studyDotGrid)" />
        <rect width="1440" height="900" fill="url(#authGlowTop)" />

        {/* Subtle Ebbinghaus memory retention & spaced-repetition curve */}
        <path
          d="M 70 250 C 210 255, 290 470, 470 500 C 560 515, 580 340, 720 355 C 860 370, 930 430, 1080 325 C 1200 245, 1300 240, 1390 232"
          stroke="#a5b4fc"
          strokeOpacity="0.14"
          strokeWidth="1.75"
          strokeDasharray="6 6"
        />
        <circle cx="470" cy="500" r="4.5" fill="#c4b5fd" fillOpacity="0.22" />
        <circle cx="720" cy="355" r="4.5" fill="#818cf8" fillOpacity="0.24" />
        <circle cx="1080" cy="325" r="4.5" fill="#c4b5fd" fillOpacity="0.24" />

        {/* Faint neural network cluster (top-left) */}
        <g stroke="#a5b4fc" strokeOpacity="0.13" strokeWidth="1.2">
          <line x1="130" y1="150" x2="225" y2="115" />
          <line x1="130" y1="150" x2="210" y2="215" />
          <line x1="225" y1="115" x2="310" y2="165" />
          <line x1="210" y1="215" x2="310" y2="165" />
          <circle cx="130" cy="150" r="5" fill="#1e293b" />
          <circle cx="225" cy="115" r="4" fill="#1e293b" />
          <circle cx="210" cy="215" r="4" fill="#1e293b" />
          <circle cx="310" cy="165" r="5" fill="#1e293b" />
        </g>

        {/* Minimalist stacked flashcard motif (bottom-left) */}
        <g transform="translate(115 620) rotate(-8)" stroke="#c4b5fd" strokeOpacity="0.13" strokeWidth="1.4">
          <rect x="14" y="14" width="160" height="104" rx="14" />
          <rect x="0" y="0" width="160" height="104" rx="14" fill="#0f172a" fillOpacity="0.25" />
          <line x1="24" y1="34" x2="112" y2="34" />
          <line x1="24" y1="54" x2="134" y2="54" strokeOpacity="0.09" />
          <line x1="24" y1="72" x2="92" y2="72" strokeOpacity="0.09" />
        </g>

        {/* Minimalist open book outline (top-right) */}
        <g transform="translate(1165 110) rotate(7)" stroke="#a5b4fc" strokeOpacity="0.13" strokeWidth="1.4">
          <path d="M 0 18 C 28 6, 56 6, 80 18 L 80 110 C 56 98, 28 98, 0 110 Z" />
          <path d="M 80 18 C 104 6, 132 6, 160 18 L 160 110 C 132 98, 104 98, 80 110 Z" />
          <line x1="20" y1="42" x2="62" y2="38" strokeOpacity="0.09" />
          <line x1="20" y1="62" x2="62" y2="58" strokeOpacity="0.09" />
          <line x1="98" y1="38" x2="140" y2="42" strokeOpacity="0.09" />
          <line x1="98" y1="58" x2="140" y2="62" strokeOpacity="0.09" />
        </g>

        {/* Faint spaced-interval nodes (bottom-right) */}
        <g stroke="#c4b5fd" strokeOpacity="0.12" strokeWidth="1.2">
          <rect x="1150" y="655" width="170" height="90" rx="14" />
          <path d="M 1175 718 Q 1215 675, 1255 696 T 1300 676" strokeWidth="1.6" />
          <circle cx="1175" cy="718" r="3" fill="#a5b4fc" fillOpacity="0.22" />
          <circle cx="1255" cy="696" r="3" fill="#a5b4fc" fillOpacity="0.22" />
          <circle cx="1300" cy="676" r="3" fill="#c4b5fd" fillOpacity="0.25" />
        </g>
      </svg>
    </div>
  );
}

export default function LoginPage({ onAuthenticated }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);

  const [loginForm, setLoginForm] = useState({
    identifier: "",
    password: "",
  });

  const [registerForm, setRegisterForm] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
  });

  const isLoading = busy || demoBusy;

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api.login(loginForm);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message || "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api.register(registerForm);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message || "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleTryDemo = async () => {
    setError("");
    setDemoBusy(true);
    try {
      const res = await api.login({
        identifier: "demo",
        password: "demo1234",
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message || "Demo sign in failed.");
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <StudyBackgroundPattern />

      <main className="auth-center-wrap">
        <section className="auth-glass-card">
          {/* Prominent MemoPulse Branding */}
          <header className="auth-brand-header">
            <div className="auth-logo-mark">
              <BrainCircuit size={26} strokeWidth={2} />
            </div>
            <h1 className="auth-brand-name">MemoPulse</h1>
            <p className="auth-tagline">Study smarter. Remember longer.</p>
            <div className="auth-pillars" aria-label="Core study capabilities">
              <span>Spaced Repetition</span>
              <span className="auth-pillar-dot" aria-hidden="true" />
              <span>Memory Curves</span>
              <span className="auth-pillar-dot" aria-hidden="true" />
              <span>AI Quizzes</span>
            </div>
          </header>

          {/* Three Options: Sign In, Sign Up, Try Demo */}
          <div className="auth-mode-bar" role="tablist" aria-label="Authentication options">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`auth-mode-btn ${mode === "login" ? "active" : ""}`}
              disabled={isLoading}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={`auth-mode-btn ${mode === "register" ? "active" : ""}`}
              disabled={isLoading}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Sign Up
            </button>
            <button
              type="button"
              className="auth-mode-btn auth-demo-trigger"
              disabled={isLoading}
              onClick={handleTryDemo}
            >
              <Sparkles size={13} />
              {demoBusy ? "Loading..." : "Try Demo"}
            </button>
          </div>

          {error && (
            <div className="auth-error-banner" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLoginSubmit} className="auth-form">
              <label className="auth-field">
                <span>Username or Email</span>
                <div className="auth-input-wrap">
                  <User size={16} className="auth-input-icon" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="student@university.edu"
                    value={loginForm.identifier}
                    onChange={(e) =>
                      setLoginForm({ ...loginForm, identifier: e.target.value })
                    }
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap has-toggle">
                  <Lock size={16} className="auth-input-icon" />
                  <input
                    type={showLoginPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={loginForm.password}
                    onChange={(e) =>
                      setLoginForm({ ...loginForm, password: e.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="auth-pw-toggle"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={
                      showLoginPassword ? "Hide password" : "Show password"
                    }
                  >
                    {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={isLoading}
              >
                {busy ? "Signing In..." : "Sign In"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="auth-form">
              <label className="auth-field">
                <span>Full Name</span>
                <div className="auth-input-wrap">
                  <User size={16} className="auth-input-icon" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    placeholder="Aarav Sharma"
                    value={registerForm.full_name}
                    onChange={(e) =>
                      setRegisterForm({
                        ...registerForm,
                        full_name: e.target.value,
                      })
                    }
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Username</span>
                <div className="auth-input-wrap">
                  <User size={16} className="auth-input-icon" />
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    autoComplete="username"
                    placeholder="aarav_ml"
                    value={registerForm.username}
                    onChange={(e) =>
                      setRegisterForm({
                        ...registerForm,
                        username: e.target.value,
                      })
                    }
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Email</span>
                <div className="auth-input-wrap">
                  <Mail size={16} className="auth-input-icon" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="aarav@university.edu"
                    value={registerForm.email}
                    onChange={(e) =>
                      setRegisterForm({
                        ...registerForm,
                        email: e.target.value,
                      })
                    }
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap has-toggle">
                  <Lock size={16} className="auth-input-icon" />
                  <input
                    type={showRegisterPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={registerForm.password}
                    onChange={(e) =>
                      setRegisterForm({
                        ...registerForm,
                        password: e.target.value,
                      })
                    }
                  />
                  <button
                    type="button"
                    className="auth-pw-toggle"
                    onClick={() => setShowRegisterPassword((prev) => !prev)}
                    aria-label={
                      showRegisterPassword ? "Hide password" : "Show password"
                    }
                  >
                    {showRegisterPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={isLoading}
              >
                {busy ? "Creating Account..." : "Create Account"}
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
