import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Cloud, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import {
  Button,
  Callout,
  Heading,
  Sheet,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  TextField,
  toast,
} from "@plop-ui/react";
import { useApp } from "../context/AppContext";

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

function PasswordField({ value, onChange, autoComplete, required, hint }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field relative">
      <TextField
        label="Password"
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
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

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { auth, login, register, resendVerification } = useApp();
  const [mode, setMode] = useState("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [submitError, setSubmitError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const cloudReady = auth?.mode === "cloud" && auth?.status === "ready";

  useEffect(() => {
    if (cloudReady) navigate("/", { replace: true });
  }, [cloudReady, navigate]);

  useEffect(() => {
    // Supabase's implicit email link puts access and refresh tokens in the
    // URL fragment. The app signs in with a password instead, so drop them
    // before they can land in history, logs, or screenshots.
    const hash = window.location.hash.slice(1);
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
      setNotice("Email verified. Sign in with your password.");
    }
    const verificationError =
      searchParams.get("error_description") || searchParams.get("error");
    if (verificationError) {
      setSubmitError(`Email verification failed: ${verificationError}`);
    }
  }, [searchParams]);

  const update = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError(null);
    setNotice(null);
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
        setNeedsVerification(true);
        setNotice(
          outcome.emailSent === false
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
      navigate("/", { replace: true });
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
    setResending(true);
    try {
      await resendVerification(email);
      setNeedsVerification(true);
      setNotice(`Confirmation email sent to ${email}. Check your inbox.`);
      toast.success("Confirmation email sent");
    } catch (error) {
      setSubmitError(readError(error));
    } finally {
      setResending(false);
    }
  };

  const shownError =
    submitError ?? (auth?.status === "error" ? auth?.error : null);

  return (
    <div className="flex min-h-screen justify-center bg-[var(--plop-bg)] px-3 py-6 sm:items-center sm:px-6 sm:py-10">
      <Sheet tape="mustard" className="w-full min-w-0 max-w-md self-start sm:self-auto">
        <div className="flex items-center gap-2">
          <Cloud size={21} strokeWidth={2.2} aria-hidden="true" />
          <Heading level={1} scribble={false} writeOn={false}>
            Account
          </Heading>
        </div>

        <p className="paper-soft mt-2 text-[13px] leading-snug">
          Sign in to keep your groups, bills and balances in your own account.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 grid min-w-0 gap-4">
          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value);
              setSubmitError(null);
              setNotice(null);
              setNeedsVerification(false);
            }}
          >
            <TabList label="Account options">
              <Tab value="signin">Sign in</Tab>
              <Tab value="register">Create account</Tab>
            </TabList>

            <TabPanel value="signin">
              <div className="grid gap-4">
                <TextField
                  label="Email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  maxLength={80}
                  required={mode === "signin"}
                />
                <PasswordField
                  autoComplete="current-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  required={mode === "signin"}
                />
              </div>
            </TabPanel>

            <TabPanel value="register">
              <div className="grid gap-4">
                <TextField
                  label="Name"
                  autoComplete="name"
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                  maxLength={40}
                  required={mode === "register"}
                />
                <TextField
                  label="Email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  maxLength={80}
                  required={mode === "register"}
                />
                <PasswordField
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  required={mode === "register"}
                  hint="Use 8 to 128 characters."
                />
              </div>
            </TabPanel>
          </Tabs>

          {notice ? (
            <Callout
              title="Email verification"
              tone="success"
              role="status"
              buddy={false}
            >
              {notice}
            </Callout>
          ) : null}

          {shownError ? (
            <Callout title="Could not sign in" tone="error" role="alert" buddy={false}>
              {shownError}
            </Callout>
          ) : null}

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
      </Sheet>
    </div>
  );
}
