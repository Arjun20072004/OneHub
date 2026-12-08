import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Mail } from "lucide-react";
import { Link } from "react-router-dom";
import { requestPasswordReset } from "../services/auth";
import "./LoginPage.css";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch {
      setError("We couldn't send recovery instructions. Please try again later.");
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
          <h1>We’ll help you get back in.</h1>
          <p>Request a secure, time-limited password reset link.</p>
        </div>
      </section>
      <section className="login-panel">
        <div className="login-panel__heading">
          <p className="login-kicker">Forgot password</p>
          <h2>Reset your access</h2>
          <p>Enter the email connected to your OneHub account.</p>
        </div>
        {sent ? (
          <div className="login-success">
            <Mail size={24} />
            <h3>Check your inbox</h3>
            <p>If an active account exists for that email, reset instructions will arrive shortly.</p>
            <Link className="login-submit" to="/login">Back to sign in <span>→</span></Link>
          </div>
        ) : (
          <form className="login-form" onSubmit={submit}>
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={loading}>
              {loading ? "Sending..." : "Send recovery link"} <span>→</span>
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
