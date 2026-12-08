import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { confirmPasswordReset } from "../services/auth";
import "./LoginPage.css";

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const uidb64 = searchParams.get("uidb64") ?? "";
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await confirmPasswordReset({
        uidb64,
        token,
        new_password: password,
        new_password_confirm: passwordConfirm,
      });
      setComplete(true);
    } catch (requestError) {
      const response = requestError as {
        response?: { data?: { detail?: string; token?: string; new_password?: string[] } };
      };
      setError(
        response.response?.data?.detail ??
          response.response?.data?.token ??
          response.response?.data?.new_password?.join(" ") ??
          "The reset link may have expired. Request a new one and try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-showcase">
        <Link className="login-back" to="/login">
          <ArrowLeft size={16} /> Back to sign in
        </Link>
        <div className="login-brand">One<span>Hub</span></div>
        <div className="showcase-copy">
          <p className="login-kicker">Account recovery</p>
          <h1>Choose a new password.</h1>
          <p>Use a strong password that you have not used for OneHub before.</p>
        </div>
      </section>
      <section className="login-panel">
        <div className="login-panel__heading">
          <p className="login-kicker">Reset password</p>
          <h2>{complete ? "Password updated" : "Set a new password"}</h2>
        </div>
        {complete ? (
          <div className="login-success">
            <p>Your password has been updated. Sign in with your new password.</p>
            <Link className="login-submit" to="/login">Back to sign in <span>→</span></Link>
          </div>
        ) : !uidb64 || !token ? (
          <div className="login-success">
            <p>This reset link is incomplete or invalid. Request a new link to continue.</p>
            <Link className="login-submit" to="/forgot-password">Request a reset link <span>→</span></Link>
          </div>
        ) : (
          <form className="login-form" onSubmit={submit}>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={passwordConfirm}
                onChange={(event) => setPasswordConfirm(event.target.value)}
                required
              />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={loading}>
              {loading ? "Updating..." : "Update password"} <span>→</span>
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
