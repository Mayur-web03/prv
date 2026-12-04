import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { isAdminRole } from "../../auth/roles";

export default function LoginPage({ area }) {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isAdminArea = area === "admin";
  const home = isAdminArea ? "/admin" : "/dealer-portal";
  const hasMatchingRole = user && (isAdminArea ? isAdminRole(user.role) : user.role === "dealer");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (hasMatchingRole) {
    return <Navigate to={home} replace />;
  }

  const getDestination = () => {
    const rawFrom = location.state?.from;
    const candidate = typeof rawFrom === "string" ? rawFrom : rawFrom?.pathname;
    if (candidate && candidate.startsWith(home) && !candidate.endsWith("/login")) {
      return candidate;
    }
    return home;
  };

  const submit = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Enter your email and password.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await login(trimmedEmail, password, area);
      navigate(getDestination(), { replace: true });
    } catch (err) {
      setError(err?.message || "Sign in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-wrap" id="main">
      <form className="login-card" onSubmit={submit} noValidate aria-describedby={error ? "login-error" : undefined}>
        <h1>{isAdminArea ? "Staff sign in" : "Dealer sign in"}</h1>
        <p className="muted">
          {isAdminArea ? "Admin portal for PRV staff." : "Place and track your orders."}
        </p>

        {error && (
          <div id="login-error" className="form-error" role="alert">
            {error}
          </div>
        )}

        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(error)}
          disabled={busy}
        />

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(error)}
          disabled={busy}
        />

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <p className="muted small">
          <Link to="/">← Back to website</Link>
        </p>

        {import.meta.env.VITE_USE_MOCK !== "false" && (
          <p className="muted small">Mock auth enabled</p>
        )}
      </form>
    </main>
  );
}
