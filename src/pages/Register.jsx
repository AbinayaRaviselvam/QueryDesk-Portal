import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import Icon from "../components/Icon.jsx";

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingMsg, setPendingMsg] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (password.length < 6) return setError("Password must be at least 6 characters");
    if (password !== confirm) return setError("Passwords do not match");
    setLoading(true);
    try {
      const result = await register(name.trim(), email.trim(), password);
      if (result?.pending) setPendingMsg(result.message);
      else navigate("/");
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
        </div>
        <span className="login-foot">Raise it. Track it. Resolve it.</span>
      </section>

      <section className="login-panel">
        <div className="login-box">
          <h2>Create your account</h2>
          <p className="muted">Sign up to raise and track complaints.</p>

          {error && <div className="alert alert-error">{error}</div>}

          {pendingMsg ? (
            <>
              <div className="alert alert-success">{pendingMsg}</div>
              <Link className="btn btn-block btn-lg" to="/login">Back to sign in</Link>
            </>
          ) : (
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="name">Full name</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
            </div>
            <div className="field">
              <label htmlFor="email">Email address</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="yourname@student.college.edu" required />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required />
            </div>
            <div className="field">
              <label htmlFor="confirm">Confirm password</label>
              <input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            <button className="btn btn-block btn-lg" disabled={loading}>
              {loading ? "Creating account..." : "Create account"}
            </button>
          </form>
          )}

          <p className="muted" style={{ marginTop: 18, textAlign: "center" }}>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
