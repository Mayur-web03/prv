import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { isAdminRole } from "../../auth/roles";

async function postAuth(path, payload) {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || "Request failed.");
  return data;
}

export default function LoginPage({ area }) {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const isAdminArea = area === "admin";
  const home = isAdminArea ? "/admin" : "/dealer-portal";
  const hasMatchingRole = user && (isAdminArea ? isAdminRole(user.role) : user.role === "dealer");

  const initialOtp = searchParams.get("otp") || searchParams.get("token") || "";
  const [mode, setMode] = useState(initialOtp ? "reset" : "login"); // "login" | "forgot" | "reset"

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState(initialOtp);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
    setNotice("");
  };

  const submitLogin = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const cleanPassword = password;
    if (!trimmedEmail || !cleanPassword) {
      setError("Enter your email and password.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await login(trimmedEmail, cleanPassword, area);
      navigate(getDestination(), { replace: true });
    } catch (err) {
      setError(err?.message || "Sign in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email address.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await postAuth("/auth/forgot-password", { email: trimmedEmail, area });
      setMode("reset");
      setNotice(data.message || "A 4-digit OTP has been sent to your email.");
    } catch (err) {
      setError(err?.message || "Could not process request.");
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const cleanOtp = otp.trim();
    const cleanNewPassword = newPassword;
    if (!trimmedEmail || !/^\d{4}$/.test(cleanOtp) || !cleanNewPassword) {
      setError("Enter your email, the 4-digit OTP, and a new password.");
      return;
    }
    if (cleanNewPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await postAuth("/auth/reset-password", {
        email: trimmedEmail,
        otp: cleanOtp,
        password: cleanNewPassword,
      });
      setPassword(cleanNewPassword);
      setNewPassword("");
      setOtp("");
      setMode("login");
      setNotice(data.message || "Password updated. You can sign in now.");
    } catch (err) {
      setError(err?.message || "Could not reset password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-wrap" id="main">
      {mode === "login" && (
        <form
          className="login-card"
          onSubmit={submitLogin}
          noValidate
          aria-describedby={error ? "login-error" : undefined}
        >
          <h1>{isAdminArea ? "Staff sign in" : "Dealer sign in"}</h1>
          <p className="muted">
            {isAdminArea ? "Admin portal for PRV staff." : "Place and track your orders."}
          </p>

          {notice && <div className="form-notice" role="status">{notice}</div>}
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
            <button type="button" className="link-btn" onClick={() => switchMode("forgot")} disabled={busy}>
              Forgot password?
            </button>
          </p>

          <p className="muted small">
            <Link to="/">← Back to website</Link>
          </p>

          {import.meta.env.VITE_USE_MOCK !== "false" && (
            <p className="muted small">Mock auth enabled</p>
          )}
        </form>
      )}

      {mode === "forgot" && (
        <form className="login-card" onSubmit={submitForgot} noValidate>
          <h1>Forgot password</h1>
          <p className="muted">Enter your account email to receive a 4-digit OTP.</p>

          {notice && <div className="form-notice" role="status">{notice}</div>}
          {error && <div className="form-error" role="alert">{error}</div>}

          <label htmlFor="forgot-email">Email</label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Sending OTP…" : "Send 4-digit OTP"}
          </button>

          <p className="muted small">
            <button type="button" className="link-btn" onClick={() => switchMode("reset")} disabled={busy}>
              Already have a 4-digit OTP?
            </button>
          </p>
          <p className="muted small">
            <button type="button" className="link-btn" onClick={() => switchMode("login")} disabled={busy}>
              ← Back to sign in
            </button>
          </p>
        </form>
      )}

      {mode === "reset" && (
        <form className="login-card" onSubmit={submitReset} noValidate>
          <h1>Reset password</h1>
          <p className="muted">Enter the 4-digit OTP from your email and choose a new password (min 8 chars).</p>

          {notice && <div className="form-notice" role="status">{notice}</div>}
          {error && <div className="form-error" role="alert">{error}</div>}

          <label htmlFor="reset-email">Email</label>
          <input
            id="reset-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />

          <label htmlFor="reset-otp">4-digit OTP</label>
          <input
            id="reset-otp"
            type="text"
            inputMode="numeric"
            maxLength={4}
            placeholder="1234"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
            disabled={busy}
          />

          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={busy}
          />

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Updating…" : "Update password"}
          </button>

          <p className="muted small">
            <button type="button" className="link-btn" onClick={() => switchMode("login")} disabled={busy}>
              ← Back to sign in
            </button>
          </p>
        </form>
      )}
    </main>
  );
}