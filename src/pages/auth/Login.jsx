import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import AuthLayout from "../../layouts/AuthLayout";
import AuthInput from "../../components/auth/AuthInput";
import AuthButton from "../../components/auth/AuthButton";
import logo from "../../assets/logo/takshaya-logo.png";
import { supabase } from "../../lib/supabaseClient";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (event) => {
    event.preventDefault();

    setError("");

    if (!email.trim()) {
      setError("Please enter your business email.");
      return;
    }

    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    setSubmitting(false);

    if (signInError) {
      if (/not confirmed/i.test(signInError.message || "")) {
        setError(
          "Please verify your email first. Check your inbox for the verification code."
        );
      } else {
        setError("Incorrect email or password.");
      }
      return;
    }

    navigate(location.state?.from || "/dashboard", { replace: true });
  };

  return (
    <AuthLayout
      left={
        <form onSubmit={handleLogin}>
          <Link to="/" aria-label="Back to the Takshaya home page" className="auth-logo-link"><img
            src={logo}
            alt="Takshaya"
            className="auth-logo-image"
          /></Link>

          <Link to="/" className="auth-home-link">← Back to home</Link>

          <h2>Welcome Back</h2>

          <p>
            Sign in to access your Takshaya Manufacturing Dashboard.
          </p>

          <AuthInput
            label="Business Email"
            type="email"
            placeholder="Enter your business email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />

          <AuthInput
            label="Password"
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          <div className="auth-links">
            <Link to="/forgot-password">
              Forgot Password?
            </Link>
          </div>

          <AuthButton type="submit" disabled={submitting}>
            {submitting ? "Signing in..." : "Login →"}
          </AuthButton>

          <div className="auth-footer">
            Don't have an account?{" "}
            <Link to="/signup">
              Create Account
            </Link>
          </div>
        </form>
      }

      right={
        <div className="auth-right-content">

          <h1>
            India's Manufacturing Tooling Network
          </h1>

          <p>
            Connect manufacturers, tool rooms, mould owners
            and industrial partners on one trusted platform.
          </p>

          <div className="auth-features">

            <div className="feature-item">
              ✓ Verified Manufacturers
            </div>

            <div className="feature-item">
              ✓ Verified Tool Rooms
            </div>

            <div className="feature-item">
              ✓ Secure Collaboration
            </div>

            <div className="feature-item">
              ✓ Faster Tool Procurement
            </div>

          </div>

          <div className="auth-stats">

            <div>
              <h3>KYC</h3>
              <span>Verified members</span>
            </div>

            <div>
              <h3>Managed</h3>
              <span>Orders coordinated</span>
            </div>

            <div>
              <h3>Private</h3>
              <span>Parties protected</span>
            </div>

          </div>

          <p className="auth-trust">
            Built for India's manufacturing industry.
          </p>

        </div>
      }
    />
  );
}