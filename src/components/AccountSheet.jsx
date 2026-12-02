import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Cloud,
  LoaderCircle,
  LogIn,
  LogOut,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { Button, Callout, Tag, toast } from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import Modal from "./ui/Modal";

const FALLBACK_ERROR = "Cloud sync could not finish. Try again.";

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

export default function AccountSheet({ open, onClose }) {
  const navigate = useNavigate();
  const { auth, currentUser, storageError, syncNow, logout } = useApp();
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState(null);

  const isCloud = auth?.mode === "cloud";
  const status = auth?.status ?? "ready";
  const user = auth?.user ?? null;
  const shownError = syncError ?? auth?.error ?? null;

  const handleSync = async () => {
    setSyncError(null);
    setBusy(true);
    try {
      if (!isCloud) {
        throw new Error("Sign in first to sync to the cloud.");
      }
      const outcome = await syncNow();
      if (!outcome || hasReturnedError(outcome)) {
        throw new Error(
          outcome ? readError(outcome.error ?? outcome.message) : "Sync failed.",
        );
      }
      toast.success("Synced", { burst: true });
    } catch (error) {
      const message = readError(error);
      setSyncError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const handleSignIn = () => {
    onClose?.();
    navigate("/login");
  };

  const handleLogout = () => {
    logout();
    toast.success("Signed out.");
    onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Account"
      description="Keep your bills on this device, or sync them to your cloud account."
      size="sm"
    >
      {storageError ? (
        <Callout title="Device storage problem" tone="error" role="alert" buddy={false} className="mb-4">
          {storageError}
        </Callout>
      ) : null}

      <div className="rounded-[13px] border-[2.5px] border-dashed border-[var(--plop-periwinkle)] p-3">
        {isCloud && status === "ready" ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Cloud size={18} strokeWidth={2.2} aria-hidden="true" />
              <Tag tone="mint" tilt={-1}>
                Cloud sync on
              </Tag>
            </div>
            <p className="paper-ink mt-2 break-words text-[14px] font-bold">
              {currentUser.name}
            </p>
            <p className="paper-soft mt-0.5 break-all text-[12px]">
              {currentUser.email || user?.email || "Cloud account connected"}
            </p>
          </>
        ) : status === "loading" ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              <Tag tone="periwinkle" tilt={-1}>
                Connecting
              </Tag>
            </div>
            <p className="paper-soft mt-2 text-[13px]">Checking your cloud account.</p>
          </>
        ) : status === "error" ? (
          <Callout title="Cloud sync off" tone="error" role="alert" buddy={false}>
            {shownError ?? "Cloud sync could not connect."}
          </Callout>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Smartphone size={18} strokeWidth={2.2} aria-hidden="true" />
              <Tag tone="mustard" tilt={-1}>
                Device only
              </Tag>
            </div>
            <p className="paper-soft mt-2 text-[13px] leading-snug">
              Changes stay on this device.
            </p>
          </>
        )}
      </div>

      <div className="mt-5 grid gap-2">
        {isCloud ? (
          <Button
            type="button"
            variant="periwinkle"
            iconLeft={<RefreshCw size={17} />}
            loading={busy}
            loadingLabel="Syncing"
            onClick={handleSync}
          >
            Sync now
          </Button>
        ) : (
          <Button
            type="button"
            variant="periwinkle"
            iconLeft={<LogIn size={17} />}
            onClick={handleSignIn}
          >
            Sign in / Create account
          </Button>
        )}
        {isCloud ? (
          <Button
            type="button"
            variant="tomato"
            iconLeft={<LogOut size={17} />}
            onClick={handleLogout}
          >
            Sign out
          </Button>
        ) : null}
      </div>

      <Callout title="PHP only" tone="info" buddy={false} className="mt-5">
        Amounts use Philippine pesos. No real money moves through SplitInk.
      </Callout>
    </Modal>
  );
}
