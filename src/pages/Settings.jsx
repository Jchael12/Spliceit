import { DataControls } from "../components/Reports";
import PushControl from "../components/PushControl";
import { useEffect, useState } from "react";
import {
  Bell,
  Check,
  Info,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  Avatar,
  Button,
  Callout,
  Heading,
  Sheet,
  Switch,
  Tag,
  TextField,
  toast,
} from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/ui/PageHeader";

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const SURFACES = [
  { value: "poster", label: "Poster", swatch: "#EEE7D6" },
  { value: "mat", label: "Cutting mat", swatch: "#CFE3D2" },
  { value: "notebook", label: "Notebook", swatch: "#F5F0E1" },
  { value: "kraft", label: "Kraft", swatch: "#D9BE96" },
  { value: "riso", label: "Riso", swatch: "#F4D9D3" },
].map((surface) => ({
  value: surface.value,
  label: surface.label,
  swatch: surface.swatch,
}));

const formFromProfile = (source) => ({
  name: source.name,
  email: source.email,
  surface: source.surface,
  notifyExpenses: source.notifyExpenses,
  notifyComments: source.notifyComments,
  notifySettlements: source.notifySettlements,
  weeklySummary: source.weeklySummary,
});

export default function Settings() {
  const {
    profile,
    currentUser,
    updateProfile,
    groupsForUser,
    expenses,
    notifications,
    theme,
    setTheme,
    resetAccountData,
    deleteAccount,
  } = useApp();
  const [form, setForm] = useState(() => formFromProfile(profile));
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [systemAlerts, setSystemAlerts] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );

  const requestSystemAlerts = async () => {
    if (typeof Notification === "undefined") {
      toast.error("This browser does not support system notifications.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setSystemAlerts(permission);
      if (permission === "granted") toast.success("System notifications on");
      else if (permission === "denied") {
        toast.error("Blocked. Allow notifications in browser site settings.");
      }
    } catch {
      toast.error("Could not ask for notification permission.");
    }
  };

  useEffect(() => {
    setForm(formFromProfile(profile));
  }, [profile]);

  const update = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) {
      toast.error("Name cannot be empty");
      return;
    }
    try {
      await updateProfile({ ...form, name: form.name.trim() });
      toast.success("Settings saved", { burst: true });
    } catch (error) {
      toast.error(error.message || "Could not save settings.");
    }
  };

  const handleReset = async () => {
    const confirmed = window.confirm(
      "Clear your profile preferences and private records? Shared groups and their bills stay because every member owns them.",
    );
    if (!confirmed) return;
    try {
      await resetAccountData();
      toast.success("Account data cleared", { burst: true });
    } catch (error) {
      toast.error(error.message || "Could not clear account data.");
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim().toUpperCase() !== "DELETE") {
      toast.error('Type DELETE to confirm account deletion.');
      return;
    }
    if (!deletePassword) {
      toast.error("Enter your password to delete the account.");
      return;
    }
    const confirmed = window.confirm(
      "Delete your Spliceit account permanently?\n\nThis removes your profile, sign-in, private data and notifications. Shared groups stay for other members. This cannot be undone.",
    );
    if (!confirmed) return;
    setDeleting(true);
    try {
      await deleteAccount(deletePassword);
      toast.success("Account deleted", { burst: true });
    } catch (error) {
      toast.error(error.message || "Could not delete the account.");
      setDeleting(false);
    }
  };

  const deleteConfirmed = deleteConfirm.trim().toUpperCase() === "DELETE";

  const paidCount = expenses.filter(
    (expense) => expense.paidBy === profile.id,
  ).length;

  return (
    <>
      <PageHeader
        eyebrow="Your corner"
        title="Settings"
        description="Your account details and the paper you like to work on."
        actions={
          <Button
            type="submit"
            form="settings-form"
            variant="tomato"
            iconLeft={<Save size={18} />}
          >
            Save changes
          </Button>
        }
      />

      <DataControls />
      <form
        id="settings-form"
        onSubmit={handleSubmit}
        className="grid items-start gap-6 xl:grid-cols-[1.2fr_1fr]"
      >
        <div className="grid gap-6">
          <Sheet tape="mustard" className="sheet-compact">
            <div className="flex items-center gap-2">
              <UserRound size={20} aria-hidden="true" />
              <Heading level={3} scribble={false} writeOn={false}>
                Profile
              </Heading>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Avatar name={form.name || currentUser.name} size="lg" status="online" />
              <div>
                <p className="paper-ink text-[17px] font-bold">
                  {form.name || "Your name"}
                </p>
                <p className="paper-soft text-[13px]">
                  {form.email || "you@example.com"}
                </p>
                <Tag tone="periwinkle" tilt={-1} className="mt-1">
                  Cloud account
                </Tag>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <TextField
                label="Display name"
                value={form.name}
                onChange={(event) => update("name", event.target.value)}
                maxLength={40}
                required
              />
              <TextField
                label="Sign-in email"
                type="email"
                value={form.email}
                maxLength={80}
                hint="Your login email cannot be changed here."
                disabled
              />
              <div className="sm:col-span-2 rounded-[10px] border-2 border-dashed border-[var(--plop-periwinkle)] p-3">
                <p className="paper-ink m-0 text-[13px]">
                  Currency: Philippine peso (PHP)
                </p>
                <p className="paper-soft mt-1 text-[12px]">
                  Spliceit uses one currency for every amount.
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-2 rounded-[10px] border-2 border-dashed border-[var(--plop-periwinkle)] p-3 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="paper-soft">Groups joined</span>
                <strong className="paper-ink">{groupsForUser.length}</strong>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="paper-soft">Expenses paid</span>
                <strong className="paper-ink">{paidCount}</strong>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="paper-soft">Notifications received</span>
                <strong className="paper-ink">{notifications.length}</strong>
              </div>
            </div>
          </Sheet>

          <Sheet tape="periwinkle" className="sheet-compact">
            <div className="flex items-center gap-2">
              <Palette size={20} aria-hidden="true" />
              <Heading level={3} scribble={false} writeOn={false}>
                Paper & appearance
              </Heading>
            </div>
            <p className="paper-soft mt-1 text-[13px]">
              Pick the surface Spliceit sits on. Save to see it across the whole
              app.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {SURFACES.map((surface) => {
                const selected = form.surface === surface.value;
                return (
                  <button
                    key={surface.value}
                    type="button"
                    onClick={() => update("surface", surface.value)}
                    aria-pressed={selected}
                    className={[
                      "relative flex flex-col items-center gap-1.5 rounded-[12px] border-[2.5px] p-2 text-[12px] font-bold transition-transform",
                      selected
                        ? "border-ink paper-ink shadow-[3px_4px_0_var(--plop-shadow)]"
                        : "border-transparent paper-soft hover:-translate-y-0.5",
                    ].join(" ")}
                  >
                    <span
                      className="h-10 w-full rounded-[7px] border-2 border-ink"
                      style={{ background: surface.swatch }}
                      aria-hidden="true"
                    />
                    {surface.label}
                    {selected ? (
                      <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border-2 border-ink bg-[var(--plop-mint)]">
                        <Check size={12} strokeWidth={3} aria-hidden="true" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 border-t-2 border-dashed border-[var(--plop-periwinkle)] pt-4">
              <p className="paper-ink text-[13px] font-bold">Theme</p>
              <p className="paper-soft mt-0.5 text-[12px] leading-snug">
                Applies right away and is remembered on this device.
              </p>
              <div
                className="mt-2 grid grid-cols-3 gap-2"
                role="group"
                aria-label="Color theme"
              >
                {THEMES.map(({ value, label, icon: Icon }) => {
                  const selected = theme === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTheme(value)}
                      aria-pressed={selected}
                      className={[
                        "flex items-center justify-center gap-1.5 rounded-[10px] border-[2.5px] px-2 py-2 text-[12px] font-bold transition-transform",
                        selected
                          ? "border-ink paper-ink shadow-[2px_3px_0_var(--plop-shadow)]"
                          : "border-transparent paper-soft hover:-translate-y-0.5",
                      ].join(" ")}
                    >
                      <Icon size={15} strokeWidth={2.4} aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Sheet>
        </div>

        <div className="grid gap-6">
          <Sheet tape="mint" className="sheet-compact">
            <div className="flex items-center gap-2">
              <Bell size={20} aria-hidden="true" />
              <Heading level={3} scribble={false} writeOn={false}>
                Notifications
              </Heading>
            </div>
            <p className="paper-soft mt-1 text-[13px]">
              These preferences are saved to your account. In-app alerts arrive
              while the app is open.
            </p>

            <div className="mt-4 grid gap-4">
              <div>
                <Switch
                  checked={form.notifyExpenses}
                  onCheckedChange={(checked) => update("notifyExpenses", checked)}
                  color="mint"
                >
                  New expenses
                </Switch>
                <p className="paper-soft mt-1 pl-1 text-[12px] leading-snug">
                  Tell me when someone adds a bill to my groups.
                </p>
              </div>
              <div>
                <Switch
                  checked={form.notifyComments}
                  onCheckedChange={(checked) => update("notifyComments", checked)}
                  color="mint"
                >
                  Comments and replies
                </Switch>
                <p className="paper-soft mt-1 pl-1 text-[12px] leading-snug">
                  Tell me when someone comments on an expense.
                </p>
              </div>
              <div>
                <Switch
                  checked={form.notifySettlements}
                  onCheckedChange={(checked) => update("notifySettlements", checked)}
                  color="mint"
                >
                  Settlements
                </Switch>
                <p className="paper-soft mt-1 pl-1 text-[12px] leading-snug">
                  Tell me when a payment is recorded.
                </p>
              </div>
              <div>
                <Switch
                  checked={form.weeklySummary}
                  onCheckedChange={(checked) => update("weeklySummary", checked)}
                  color="ink"
                >
                  Weekly summary
                </Switch>
                <p className="paper-soft mt-1 pl-1 text-[12px] leading-snug">
                  A gentle Sunday recap of open balances.
                </p>
              </div>
              <PushControl />
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="paper-ink text-[14px] font-bold">
                      System notifications
                    </p>
                    <p className="paper-soft text-[12px] leading-snug">
                      Pop up outside the tab when the app is in the background.
                    </p>
                  </div>
                  {systemAlerts === "granted" ? (
                    <Tag tone="mint">On</Tag>
                  ) : (
                    <Button
                      type="button"
                      variant="mustard"
                      size="sm"
                      onClick={requestSystemAlerts}
                      disabled={
                        systemAlerts === "unsupported" ||
                        systemAlerts === "denied"
                      }
                    >
                      {systemAlerts === "denied" ? "Blocked" : "Enable"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </Sheet>

          <Sheet tape="mustard" className="sheet-compact">
            <Heading level={3} scribble={false} writeOn={false}>
              Account
            </Heading>
            <div className="paper-soft mt-3 grid gap-2 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Account ID</span>
                <strong className="paper-ink">{profile.id}</strong>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Plan</span>
                <strong className="paper-ink">Free</strong>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Storage</span>
                <strong className="paper-ink">Supabase cloud</strong>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <Button
                type="submit"
                variant="tomato"
                iconLeft={<Save size={18} />}
              >
                Save changes
              </Button>
              <p className="paper-soft break-all text-center text-[11px]">
                Signed in as {profile.email || "your account"}.
              </p>
            </div>
          </Sheet>

          <Sheet tape="tomato" className="sheet-compact">
            <div className="flex items-center gap-2">
              <RotateCcw size={20} aria-hidden="true" />
              <Heading level={3} scribble={false} writeOn={false}>
                Account data
              </Heading>
            </div>
            <p className="paper-soft mt-1 text-[13px]">
              Clear your profile preferences and private records. Shared groups
              and their bills stay because every member owns them.
            </p>
            <div className="mt-4">
              <Button
                type="button"
                variant="tomato"
                iconLeft={<RotateCcw size={17} />}
                onClick={handleReset}
              >
                Clear my data
              </Button>
            </div>
          </Sheet>

          <Callout title="Synced to your account" tone="info" buddy={false}>
            Your groups, bills and payments are stored in your Spliceit cloud
            account and follow you to any device you sign in on.
          </Callout>

          <div className="flex items-center justify-center gap-2 text-[12px] soft">
            <Info size={14} aria-hidden="true" />
            Spliceit MVP · built with React, Vite and PlopUI.
          </div>
        </div>
      </form>

      <Sheet tape="tomato" className="sheet-compact mt-6">
        <div className="flex items-center gap-2">
          <Trash2 size={20} aria-hidden="true" />
          <Heading level={3} scribble={false} writeOn={false}>
            Delete account
          </Heading>
        </div>
        <p className="paper-soft mt-1 text-[13px]">
          Permanently removes your profile, sign-in, private data and
          notifications. Shared groups stay for their other members. Groups
          created by you pass to another active member, or are removed when no
          one else belongs to them. This cannot be undone.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            value={deletePassword}
            onChange={(event) => setDeletePassword(event.target.value)}
            maxLength={128}
            disabled={deleting}
          />
          <TextField
            label='Type "DELETE" to confirm'
            value={deleteConfirm}
            onChange={(event) => setDeleteConfirm(event.target.value)}
            autoComplete="off"
            maxLength={12}
            disabled={deleting}
          />
        </div>

        <div className="mt-4">
          <Button
            type="button"
            variant="tomato"
            iconLeft={<Trash2 size={17} />}
            onClick={handleDeleteAccount}
            disabled={deleting || !deletePassword || !deleteConfirmed}
          >
            {deleting ? "Deleting account…" : "Delete account permanently"}
          </Button>
        </div>

        <p className="paper-soft mt-4 text-[12px] leading-relaxed">
          <a
            href="/privacy"
            className="font-bold underline underline-offset-2"
          >
            Privacy Policy
          </a>
          {" · "}
          <a
            href="/terms"
            className="font-bold underline underline-offset-2"
          >
            Terms of Service
          </a>
        </p>
      </Sheet>
    </>
  );
}
