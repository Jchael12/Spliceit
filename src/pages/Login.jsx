import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Cloud, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import {
  Button,
  Callout,
  Heading,
  Loader,
  Sheet,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  TextField,
  toast,
} from "@plop-ui/react";
import AvatarBackdrop from "../components/AvatarBackdrop";
import { DIRTY_MESSAGE, useApp } from "../context/AppContext";
import { readOAuthHash } from "../lib/oauth";

const FALLBACK_ERROR = "Could not continue. Try again.";

function readError(value) {
  if (typeof value === "string" && value.trim()) return value;
  if (value instanceof Error && value.message) return value.message;
  if (value && typeof value === "object") {
    const nested = value.error ?? value.message ?? value.detail;
    if (typeof nested === "string" && nested.trim()) return nested;
    if (nested instanceof Error && nested.message) return nested.message;
  }
  return FALLBACK_ERROR;
}

function hasReturnedError(value) {
  return (
    value &&
    typeof value === "object" &&
    (value.ok === false || value.status === "error" || Boolean(value.error))
  );
}

function PasswordField({
  value,
  onChange,
  autoComplete,
  required,
  hint,
  label = "Password",
  name = "password",
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field relative">
      <TextField
        label={label}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        hint={hint}
        maxLength={128}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full border-2 border-transparent text-[var(--plop-ink-soft)] transition-colors hover:border-[var(--plop-ink)] hover:bg-[var(--plop-mustard)] hover:text-[var(--plop-ink-text)]"
      >
        {visible ? (
          <EyeOff size={19} strokeWidth={2.2} aria-hidden="true" />
        ) : (
          <Eye size={19} strokeWidth={2.2} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg
      viewBox="0 0 48 48"
      className="google-auth-mark"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.28-3.14.76-4.59l-7.97-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function GoogleButton({ busy, disabled, onClick }) {
  return (
    <Button
      type="button"
      variant="plain"
      className="google-auth-button"
      loading={busy}
      loadingLabel="Opening Google"
      disabled={disabled}
      onClick={onClick}
      iconLeft={<GoogleMark />}
    >
      Continue with Google
    </Button>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    auth,
    login,
    startGoogleAuth,
    completeGoogleAuth,
    register,
    resendVerification,
    verifyEmail,
    discardLocalChanges,
    requestPasswordReset,
    resetPassword,
  } = useApp();
  const [mode, setMode] = useState("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [resetForm, setResetForm] = useState({ password: "", confirm: "" });
  const [submitError, setSubmitError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [noticeTitle, setNoticeTitle] = useState("Email verification");
  const [devVerifyUrl, setDevVerifyUrl] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState(null);
  const [recoveryToken, setRecoveryToken] = useState("");
  const [recoveryAccessToken, setRecoveryAccessToken] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  const cloudReady = auth?.mode === "cloud" && auth?.status === "ready";
  const oauthHandledRef = useRef(false);

  useEffect(() => {
    if (cloudReady) navigate("/dashboard", { replace: true });
  }, [cloudReady, navigate]);

  useEffect(() => {
    if (oauthHandledRef.current) return;
    if (searchParams.get("oauth") !== "1") return;
    oauthHandledRef.current = true;

    const refreshToken = new URLSearchParams(window.location.hash.slice(1)).get("refresh_token");
    const { accessToken, error } = readOAuthHash(window.location.hash);
    // Drop the session tokens before they can reach history or a screenshot.
    window.history.replaceState(null, "", "/login");

    if (error) {
      setSubmitError(`Google sign-in failed: ${error}`);
      return;
    }
    if (!accessToken) {
      setSubmitError("Google sign-in did not return a session. Try again.");
      return;
    }

    setSubmitError(null);
    setGoogleBusy(true);
    completeGoogleAuth(accessToken, refreshToken)
      .then(() => {
        toast.success("Signed in with Google", { burst: true });
        navigate("/dashboard", { replace: true });
      })
      .catch((problem) => {
        setSubmitError(readError(problem));
      })
      .finally(() => {
        setGoogleBusy(false);
      });
  }, [completeGoogleAuth, navigate, searchParams]);

  useEffect(() => {
    const token = searchParams.get("verify");
    if (!token) return undefined;

    // Drop the single-use token before it can stay in browser history.
    window.history.replaceState(null, "", "/login");
    let active = true;
    setMode("signin");
    verifyEmail(token)
      .then((result) => {
        if (!active) return;
        if (result?.email) {
          setForm((previous) => ({
            ...previous,
            email: result.email,
            password: "",
          }));
        }
        setSubmitError(null);
        setNeedsVerification(false);
        setNoticeTitle("Email verification");
        setNotice("Email verified. Sign in with your password.");
        toast.success("Email verified", { burst: true });
      })
      .catch((error) => {
        if (!active) return;
        setSubmitError(
          `Email verification failed: ${readError(error)}`,
        );
      });
    return () => {
      active = false;
    };
  }, [searchParams, verifyEmail]);

  useEffect(() => {
    // Supabase's implicit email link puts tokens in the URL fragment. Keep a
    // recovery token in memory long enough to set a new password, then drop
    // every token before it can land in history, logs, or screenshots.
    const hash = window.location.hash.slice(1);
    const hashParams = new URLSearchParams(hash);
    const hashAccessToken = hashParams.get("access_token") || "";
    const hashType = hashParams.get("type") || "";

    if (hashAccessToken && hashType === "recovery") {
      setRecoveryAccessToken(hashAccessToken);
      setRecoveryStep("reset");
      setNotice(null);
      setSubmitError(null);
    }
    if (
      /(^|&)access_token=/.test(hash) ||
      /(^|&)refresh_token=/.test(hash)
    ) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }

    if (searchParams.get("verified") === "1") {
      setNoticeTitle("Email verification");
      setNotice("Email verified. Sign in with your password.");
    }

    if (searchParams.get("reset") === "1") {
      const token = searchParams.get("token") || "";
      if (token) {
        setRecoveryToken(token);
        setRecoveryStep("reset");
      } else if (!hashAccessToken) {
        setRecoveryStep("request");
      }
      setNotice(null);
      setSubmitError(null);
      // A recovery token is single-use and must not stay in browser history.
      window.history.replaceState(null, "", "/login");
    }

    const verificationError =
      searchParams.get("error_description") || searchParams.get("error");
    if (verificationError) {
      const resetError =
        searchParams.get("reset") === "1" || hashType === "recovery";
      const oauthError = searchParams.get("oauth") === "1";
      setSubmitError(
        `${oauthError ? "Google sign-in failed" : resetError ? "Reset link failed" : "Email verification failed"}: ${verificationError}`,
      );
    }
  }, [searchParams]);

  const update = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleGoogle = async () => {
    setSubmitError(null);
    setNotice(null);
    setDevVerifyUrl("");
    setGoogleBusy(true);
    try {
      const url = await startGoogleAuth(window.location.origin);
      // Leave the page without clearing the busy state. The browser is about
      // to unload, and the callback effect picks the work back up.
      window.location.assign(url);
    } catch (error) {
      setSubmitError(readError(error));
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError(null);
    setNotice(null);
    setDevVerifyUrl("");
    setBusy(true);

    try {
      const outcome =
        mode === "signin"
          ? await login(form.email.trim(), form.password)
          : await register(
              form.email.trim(),
              form.password,
              form.name.trim(),
            );

      if (hasReturnedError(outcome)) {
        throw new Error(readError(outcome.error ?? outcome.message));
      }

      if (outcome?.verificationRequired) {
        setMode("signin");
        setForm((previous) => ({
          ...previous,
          email: outcome.email || previous.email,
          password: "",
        }));
        setNeedsVerification(true);
        setNoticeTitle("Email verification");
        setDevVerifyUrl(outcome.verificationUrl || "");
        setNotice(
          outcome.verificationUrl
            ? "Development mode: open the verification link below, then sign in."
            : outcome.emailSent === false
              ? outcome.emailProblem === "auth"
                ? "Account created, but the mail API key was rejected. Fix the server mail settings, then tap resend."
                : outcome.emailProblem === "invalid"
                  ? "Account created, but the sender address was rejected. Fix the server mail settings, then tap resend."
                  : outcome.emailProblem === "server"
                    ? "Account created, but the mail sender is not working. Fix the server mail settings, then tap resend."
                    : outcome.emailProblem === "rate"
                      ? "Account created, but too many emails were sent recently. Wait an hour, then tap resend."
                      : "Account created, but the confirmation email could not be sent. Tap resend in a moment."
              : `Check ${outcome.email || form.email} for a confirmation link, then sign in here. If you already have an account, sign in now.`,
        );
        toast.success(
          outcome.emailSent === false ? "Account created" : "Check your email",
          { burst: true },
        );
        return;
      }

      toast.success(mode === "signin" ? "Signed in" : "Account created", {
        burst: true,
      });
      navigate("/dashboard", { replace: true });
    } catch (error) {
      if (error?.verificationRequired) setNeedsVerification(true);
      setSubmitError(readError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    const email = form.email.trim();
    if (!email) {
      setSubmitError("Enter your email first.");
      return;
    }
    setSubmitError(null);
    setNotice(null);
    setDevVerifyUrl("");
    setResending(true);
    try {
      const result = await resendVerification(email);
      setNeedsVerification(true);
      setNoticeTitle("Email verification");
      setDevVerifyUrl(result?.verificationUrl || "");
      setNotice(
        result?.verificationUrl
          ? "Development mode: open the verification link below, then sign in."
          : `Confirmation email sent to ${email}. Check your inbox.`,
      );
      toast.success("Confirmation email sent");
    } catch (error) {
      setSubmitError(readError(error));
    } finally {
      setResending(false);
    }
  };

  const openPasswordReset = () => {
    setRecoveryStep("request");
    setRecoveryToken("");
    setRecoveryAccessToken("");
    setSubmitError(null);
    setNotice(null);
  };

  const handleRequestReset = async (event) => {
    event.preventDefault();
    const email = form.email.trim();
    if (!email) {
      setSubmitError("Enter your email first.");
      return;
    }
    setSubmitError(null);
    setNotice(null);
    setRecoveryBusy(true);
    try {
      await requestPasswordReset(email);
      setNoticeTitle("Password reset");
      setNotice(
        `If ${email} has a Spliceit account, a reset link is on its way. Check the inbox and spam folder.`,
      );
      setRecoveryStep(null);
      toast.success("Reset request sent");
    } catch (error) {
      setSubmitError(readError(error));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleResetSubmit = async (event) => {
    event.preventDefault();
    const password = resetForm.password;
    if (password.length < 8) {
      setSubmitError("Use 8 to 128 characters.");
      return;
    }
    if (password !== resetForm.confirm) {
      setSubmitError("The two passwords do not match.");
      return;
    }
    if (!recoveryToken && !recoveryAccessToken) {
      setSubmitError("Reset link is invalid or expired. Request a new link.");
      return;
    }
    setSubmitError(null);
    setNotice(null);
    setRecoveryBusy(true);
    try {
      await resetPassword({
        token: recoveryToken || undefined,
        accessToken: recoveryAccessToken || undefined,
        password,
      });
      setRecoveryStep(null);
      setRecoveryToken("");
      setRecoveryAccessToken("");
      setResetForm({ password: "", confirm: "" });
      setForm((previous) => ({ ...previous, password: "" }));
      setMode("signin");
      setNoticeTitle("Password reset");
      setNotice("Password updated. Sign in with the new password.");
      toast.success("Password updated");
    } catch (error) {
      setSubmitError(readError(error));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleDiscardLocalChanges = () => {
    const confirmed = window.confirm(
      "Discard all unsynced changes on this device?\n\nThis cannot be undone. The local edits will not be uploaded.",
    );
    if (!confirmed) return;
    discardLocalChanges();
    setSubmitError(null);
    setDevVerifyUrl("");
    setNeedsVerification(false);
    setNoticeTitle("Local changes discarded");
    setNotice(
      "Unsynced changes on this device were removed. You can create an account or sign in now.",
    );
    toast.success("Local changes discarded");
  };

  const shownError =
    submitError ?? (auth?.status === "error" ? auth?.error : null);

  return (
    <div className="relative isolate flex min-h-screen justify-center overflow-hidden bg-[var(--plop-bg)] px-3 py-6 sm:items-center sm:px-6 sm:py-10">
      <AvatarBackdrop />
      <Sheet
        tape="mustard"
        className="relative z-10 w-full min-w-0 max-w-md self-start sm:self-auto"
      >
        <div className="flex items-center gap-2">
          <Cloud size={21} strokeWidth={2.2} aria-hidden="true" />
          <Heading level={1} scribble={false} writeOn={false}>
            Account
          </Heading>
        </div>

        <p className="paper-soft mt-2 text-[13px] leading-snug">
          {recoveryStep === "reset"
            ? "Choose a new password for your account."
            : recoveryStep === "request"
              ? "Enter your account email and we will send a reset link."
              : "Sign in to keep your groups, bills and balances in your own account."}
        </p>

        {notice ? (
          <Callout
            title={noticeTitle}
            tone="success"
            role="status"
            buddy={false}
          >
            {notice}
            {devVerifyUrl ? (
              <p className="mt-2 break-all">
                <a
                  href={devVerifyUrl}
                  className="font-bold underline underline-offset-2"
                >
                  Open verification link
                </a>
              </p>
            ) : null}
          </Callout>
        ) : null}

        {shownError ? (
          <Callout
            title={recoveryStep ? "Reset password" : "Could not sign in"}
            tone="error"
            role="alert"
            buddy={false}
          >
            {shownError}
          </Callout>
        ) : null}

        {shownError === DIRTY_MESSAGE ? (
          <div className="mt-3">
            <Button
              type="button"
              variant="mustard"
              size="sm"
              onClick={handleDiscardLocalChanges}
            >
              Discard local changes on this device
            </Button>
          </div>
        ) : null}

        {recoveryStep ? (
          <form
            onSubmit={
              recoveryStep === "reset" ? handleResetSubmit : handleRequestReset
            }
            className="mt-5 grid min-w-0 gap-4"
          >
            {recoveryStep === "request" ? (
              <TextField
                label="Email"
                type="email"
                name="email"
                autoComplete="email"
                value={form.email}
                onChange={(event) => update("email", event.target.value)}
                maxLength={254}
                required
              />
            ) : (
              <>
                <PasswordField
                  label="New password"
                  name="new-password"
                  autoComplete="new-password"
                  value={resetForm.password}
                  onChange={(event) =>
                    setResetForm((previous) => ({
                      ...previous,
                      password: event.target.value,
                    }))
                  }
                  required
                  hint="Use 8 to 128 characters."
                />
                <PasswordField
                  label="Confirm new password"
                  name="confirm-password"
                  autoComplete="new-password"
                  value={resetForm.confirm}
                  onChange={(event) =>
                    setResetForm((previous) => ({
                      ...previous,
                      confirm: event.target.value,
                    }))
                  }
                  required
                />
              </>
            )}

            <Button
              type="submit"
              variant="tomato"
              size="lg"
              loading={recoveryBusy}
              loadingLabel="Working"
              iconLeft={<LockKeyhole size={18} />}
            >
              {recoveryStep === "reset" ? "Set new password" : "Send reset link"}
            </Button>
            <Button
              type="button"
              variant="plain"
              size="sm"
              onClick={() => {
                setRecoveryStep(null);
                setRecoveryToken("");
                setRecoveryAccessToken("");
                setResetForm({ password: "", confirm: "" });
                setSubmitError(null);
                setNotice(null);
              }}
            >
              Back to sign in
            </Button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 grid min-w-0 gap-4">
            <Tabs
              value={mode}
              onValueChange={(value) => {
                if (value !== mode) {
                  setForm((previous) => ({ ...previous, password: "" }));
                }
                setMode(value);
                setSubmitError(null);
                setNotice(null);
                setDevVerifyUrl("");
                setNeedsVerification(false);
              }}
            >
              <TabList label="Account options">
                <Tab value="signin">Sign in</Tab>
                <Tab value="register">Create account</Tab>
              </TabList>

              <TabPanel value="signin">
                {mode === "signin" ? (
                  <div className="auth-fields auth-fields--signin grid gap-4">
                    <div className="grid gap-3">
                      <GoogleButton
                        busy={googleBusy}
                        disabled={busy || recoveryBusy}
                        onClick={handleGoogle}
                      />
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] paper-soft">
                        <span className="h-px flex-1 bg-[var(--plop-ink-soft)] opacity-30" />
                        or use email
                        <span className="h-px flex-1 bg-[var(--plop-ink-soft)] opacity-30" />
                      </div>
                    </div>
                    <p className="auth-fields__legend">Sign-in details</p>
                    <TextField
                      label="Email"
                      type="email"
                      name="email"
                      autoComplete="username"
                      value={form.email}
                      onChange={(event) => update("email", event.target.value)}
                      maxLength={254}
                      required
                    />
                    <PasswordField
                      autoComplete="current-password"
                      value={form.password}
                      onChange={(event) => update("password", event.target.value)}
                      required
                    />
                    <Button
                      type="button"
                      variant="plain"
                      size="sm"
                      onClick={openPasswordReset}
                    >
                      Forgot password?
                    </Button>
                  </div>
                ) : null}
              </TabPanel>

              <TabPanel value="register">
                {mode === "register" ? (
                  <div className="auth-fields auth-fields--register grid gap-4">
                    <div className="grid gap-3">
                      <GoogleButton
                        busy={googleBusy}
                        disabled={busy || recoveryBusy}
                        onClick={handleGoogle}
                      />
                      <p className="text-center text-[12px] leading-snug paper-soft">
                        By creating an account you agree to the <a className="underline" href="/terms">terms</a>. Review <a className="underline" href="/data">how your records are shared</a>.
                      </p>
                    </div>
                    <p className="auth-fields__legend">New account details</p>
                    <TextField
                      label="Name"
                      name="name"
                      autoComplete="name"
                      value={form.name}
                      onChange={(event) => update("name", event.target.value)}
                      maxLength={40}
                      required
                    />
                    <TextField
                      label="Email"
                      type="email"
                      name="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={(event) => update("email", event.target.value)}
                      maxLength={254}
                      required
                    />
                    <PasswordField
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(event) => update("password", event.target.value)}
                      required
                      hint="Use 8 to 128 characters."
                    />
                  </div>
                ) : null}
              </TabPanel>
            </Tabs>

            {needsVerification ? (
              <Button
                type="button"
                variant="mustard"
                size="sm"
                loading={resending}
                loadingLabel="Sending"
                onClick={handleResend}
              >
                Resend verification email
              </Button>
            ) : null}

            <Button
              type="submit"
              variant="tomato"
              size="lg"
              loading={busy}
              loadingLabel="Working"
              iconLeft={
                mode === "signin" ? (
                  <LockKeyhole size={18} />
                ) : (
                  <UserRound size={18} />
                )
              }
            >
              {mode === "signin" ? "Sign in" : "Create account"}
            </Button>
          </form>
        )}

        <p className="mt-6 text-center text-[12px] leading-relaxed paper-soft">
          By continuing you agree to the{" "}
          <a
            href="/terms"
            className="font-bold underline underline-offset-2"
          >
            Terms of Service
          </a>{" "}
          and{" "}
          <a
            href="/privacy"
            className="font-bold underline underline-offset-2"
          >
            Privacy Policy
          </a>
          .
        </p>

        <p className="paper-soft mt-2 text-center text-[12px]">
          <a
            href="/welcome"
            className="font-bold underline underline-offset-2"
          >
            What is Spliceit?
          </a>
        </p>
      </Sheet>

      {busy || recoveryBusy || googleBusy ? (
        <div className="login-loading">
          <Loader
            variant="card"
            kind="buddy"
            label={
              googleBusy
                ? "Signing you in with Google"
                : recoveryStep === "reset"
                  ? "Saving your new password"
                  : recoveryStep === "request"
                    ? "Sending the reset link"
                    : mode === "signin"
                      ? "Signing you in"
                      : "Creating your account"
            }
            tips={[
              "Checking the guest list…",
              "Counting the receipts…",
              "Sharpening pencils…",
              "Splitting the bill…",
            ]}
            paper="dots"
            tape="mustard"
          />
        </div>
      ) : null}
    </div>
  );
}
