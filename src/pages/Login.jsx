import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { isMock } from "../api/index.js";
import Icon from "../components/Icon.jsx";

const FEATURES = [
  ["upload", "Submit complaints with supporting attachments"],
  ["users", "Assignment to the right staff member"],
  ["message", "Transparent communication on every case"],
  ["chart", "Resolution time analytics for administrators"],
];

const DEMO = [
  { label: "User", email: "user@querydesk.com", password: "user123" },
  { label: "Staff", email: "staff@querydesk.com", password: "staff123" },
  { label: "Admin", email: "admin@querydesk.com", password: "admin123" },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e, creds) => {
    e?.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(creds?.email ?? email, creds?.password ?? password);
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-hero-inner">
          <span className="brand-mark brand-mark-lg"><Icon name="shield" size={26} /></span>
          <h1>QueryDesk</h1>
          <p className="login-lead">Smart Complaint and Support Management System</p>
          <ul>
            {FEATURES.map(([icon, text]) => (
              <li key={text}><Icon name={icon} /> <span>{text}</span></li>
            ))}
          </ul>
        </div>
        <span className="login-foot">Raise it. Track it. Resolve it.</span>
      </section>

      <section className="login-panel">
        <div className="login-box">
          <h2>Sign in</h2>
          <p className="muted">Use your registered email to access your workspace.</p>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="email">Email address</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <button className="btn btn-block btn-lg" disabled={loading}>
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          {!isMock && (
            <p className="muted" style={{ marginTop: 18, textAlign: "center" }}>
              New here? <Link to="/register">Create an account</Link>
            </p>
          )}

          {isMock && (
            <div className="demo-box">
              <p>Demo mode. Sign in instantly as:</p>
              <div className="demo-actions">
                {DEMO.map((d) => (
                  <button key={d.label} type="button" className="btn btn-outline" disabled={loading} onClick={() => submit(null, d)}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
