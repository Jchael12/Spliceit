import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Cloud, LockKeyhole, Mail, UserRound } from "lucide-react";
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

export default function Login() {
  const navigate = useNavigate();
  const { auth, login, register } = useApp();
  const [mode, setMode] = useState("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [submitError, setSubmitError] = useState(null);
  const [busy, setBusy] = useState(false);

  const cloudReady = auth?.mode === "cloud" && auth?.status === "ready";

  useEffect(() => {
    if (cloudReady) navigate("/", { replace: true });
  }, [cloudReady, navigate]);

  const update = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError(null);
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

      toast.success(mode === "signin" ? "Signed in" : "Account created", {
        burst: true,
      });
      navigate("/", { replace: true });
    } catch (error) {
      setSubmitError(readError(error));
    } finally {
      setBusy(false);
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
          Cloud sync keeps changes across devices. Device-only mode keeps changes here.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 grid min-w-0 gap-4">
          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value);
              setSubmitError(null);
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
                  required
                />
                <TextField
                  label="Password"
                  type="password"
                  autoComplete="current-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  required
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
                  required
                />
                <TextField
                  label="Email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  maxLength={80}
                  required
                />
                <TextField
                  label="Password"
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  required
                />
              </div>
            </TabPanel>
          </Tabs>

          {shownError ? (
            <Callout title="Could not sign in" tone="error" role="alert" buddy={false}>
              {shownError}
            </Callout>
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

        <div className="mt-4 border-t-2 border-dashed border-[var(--plop-periwinkle)] pt-4">
          <Button
            type="button"
            variant="plain"
            iconLeft={<ArrowLeft size={18} />}
            onClick={() => navigate("/")}
          >
            Continue on this device
          </Button>
          <p className="paper-soft mt-2 flex items-center gap-1.5 text-[12px] leading-snug">
            <Mail size={14} className="shrink-0" aria-hidden="true" />
            No account needed. Your data stays here.
          </p>
        </div>
      </Sheet>
    </div>
  );
}
