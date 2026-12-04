import { useState, type FormEvent } from "react";
import { AudioLines, ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { APP_PATHS } from "../lib/routes";

type Props = {
  configurationError: string;
};

export function AuthPage({ configurationError }: Props) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const returnTo = (location.state as { from?: unknown } | null)?.from;
  const destination = typeof returnTo === "string" && returnTo.startsWith("/") && !returnTo.startsWith("//")
    ? returnTo
    : APP_PATHS.Studio;
  const isSignUp = mode === "sign-up";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!supabase) {
      setError("Authentication is not configured. Add the Supabase URL and anon key to the app environment.");
      return;
    }
    if (isSignUp && password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      if (isSignUp) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth` },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          navigate(destination, { replace: true });
        } else {
          setMessage("Account created. Check your email to confirm your address, then sign in.");
          setMode("sign-in");
          setPassword("");
          setConfirmPassword("");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        navigate(destination, { replace: true });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand"><span className="brand-mark"><AudioLines size={18} strokeWidth={2.5} /></span><span>speaky<span>trans</span></span></div>
        <div className="auth-heading">
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><LockKeyhole size={12} /></span> YOUR PRIVATE WORKSPACE</div>
          <h1 id="auth-title">{isSignUp ? "Create your account" : "Welcome back"}</h1>
          <p>{isSignUp ? "Sign up to continue to SpeakyTrans Studio." : "Sign in to continue to your SpeakyTrans Studio."}</p>
        </div>

        {configurationError && <p className="auth-error" role="alert">{configurationError}</p>}
        {!supabase ? (
          <p className="auth-setup-note">Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in your environment, then restart the app.</p>
        ) : (
          <form className="auth-form" onSubmit={(event) => void submit(event)}>
            <label htmlFor="auth-email">Email address</label>
            <div className="auth-input-wrap"><Mail size={15} /><input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
            <label htmlFor="auth-password">Password</label>
            <div className="auth-input-wrap"><LockKeyhole size={15} /><input id="auth-password" type={passwordVisible ? "text" : "password"} autoComplete={isSignUp ? "new-password" : "current-password"} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 6 characters" /><button className="auth-password-toggle" type="button" onClick={() => setPasswordVisible((visible) => !visible)} aria-label={passwordVisible ? "Hide password" : "Show password"} aria-pressed={passwordVisible}>{passwordVisible ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
            {isSignUp && (
              <>
                <label htmlFor="auth-confirm-password">Confirm password</label>
                <div className="auth-input-wrap"><LockKeyhole size={15} /><input id="auth-confirm-password" type={confirmPasswordVisible ? "text" : "password"} autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" /><button className="auth-password-toggle" type="button" onClick={() => setConfirmPasswordVisible((visible) => !visible)} aria-label={confirmPasswordVisible ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={confirmPasswordVisible}>{confirmPasswordVisible ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
              </>
            )}
            {error && <p className="auth-error" role="alert">{error}</p>}
            {message && <p className="auth-success" role="status">{message}</p>}
            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting ? <LoaderCircle size={15} className="auth-spinner" /> : null}
              {submitting ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
              {!submitting && <ArrowRight size={15} />}
            </button>
          </form>
        )}

        {supabase && (
          <p className="auth-switch">
            {isSignUp ? "Already have an account?" : "New to SpeakyTrans?"}{" "}
            <button type="button" onClick={() => {
              setMode(isSignUp ? "sign-in" : "sign-up");
              setError("");
              setMessage("");
            }}>{isSignUp ? "Sign in" : "Create an account"}</button>
          </p>
        )}
        <p className="auth-local-note">Your videos and edits continue to be stored in this browser.</p>
      </section>
    </main>
  );
}
