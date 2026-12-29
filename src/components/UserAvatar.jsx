import { Avatar } from "@plop-ui/react";
import { Check } from "lucide-react";
import { avatarChoices, validAvatar } from "../lib/avatars";

export function UserAvatar({ user, fallback = "Member", size = "sm", status }) {
  const label = user?.name || fallback;
  const seed = validAvatar(user?.avatar) && user.avatar || label;
  return (
    <span role="img" aria-label={status ? label + ", " + status : label}
      className="inline-flex shrink-0" data-avatar={user?.avatar || "auto"}>
      <span aria-hidden="true" className="inline-flex">
        <Avatar name={seed} size={size} status={status} />
      </span>
    </span>
  );
}

export function UserStack({ users, max }) {
  return (
    <span className="inline-flex items-center -space-x-2" role="img"
      aria-label={users.map(user => user.name).join(", ")}>
      {users.slice(0,max).map(user => <UserAvatar key={user.id} user={user} />)}
      {users.length > max && <span className="relative rounded-full border-2 border-ink bg-[var(--plop-paper)] p-1 text-xs paper-ink">+{users.length - max}</span>}
    </span>
  );
}

export function AvatarPicker({ value, onChange }) {
  return (
    <fieldset className="mt-5 min-w-0">
      <legend className="paper-ink text-sm font-bold">Choose your avatar</legend>
      <p className="paper-soft mt-1 text-[13px]">Group members see the face you save alongside your display name.</p>
      <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">
        {avatarChoices.map(seed => (
          <button key={seed} type="button" aria-label={"Choose " + seed + " avatar"}
            aria-pressed={value === seed} className="appearance-choice"
            onClick={() => onChange(seed)}>
            <Avatar name={seed} size="sm" />
            {value === seed && <span className="appearance-check"><Check size={13} aria-hidden="true" /></span>}
          </button>
        ))}
      </div>
      <button type="button" className="paper-ink mt-3 text-sm underline"
        aria-pressed={!value} onClick={() => onChange("")}>
        {value ? "Use name-based avatar" : "Using name-based avatar"}
      </button>
    </fieldset>
  );
}
