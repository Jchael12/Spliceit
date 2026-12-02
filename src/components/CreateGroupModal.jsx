import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  MultiSelect,
  Select,
  TextArea,
  TextField,
  toast,
} from "@plop-ui/react";
import { Plus } from "lucide-react";
import { useApp } from "../context/AppContext";
import Modal from "./ui/Modal";

const EMOJI_OPTIONS = [
  { value: "🏠", label: "🏠 Home" },
  { value: "✈️", label: "✈️ Trip" },
  { value: "🍜", label: "🍜 Food" },
  { value: "🎨", label: "🎨 Studio" },
  { value: "🥾", label: "🥾 Outdoors" },
  { value: "🎉", label: "🎉 Friends" },
  { value: "🧾", label: "🧾 Other" },
];

const CATEGORY_OPTIONS = [
  { value: "Home", label: "Home" },
  { value: "Travel", label: "Travel" },
  { value: "Food", label: "Food" },
  { value: "Work", label: "Work" },
  { value: "Other", label: "Other" },
];

const toneFor = (category) => {
  if (category === "Travel") return "mustard";
  if (category === "Food") return "tomato";
  if (category === "Work") return "periwinkle";
  return "mint";
};

export default function CreateGroupModal({ open, onClose, group }) {
  const { users, currentUserId, createGroup, updateGroup } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏠");
  const [category, setCategory] = useState("Home");
  const [description, setDescription] = useState("");
  const [memberIds, setMemberIds] = useState([]);
  const [error, setError] = useState("");

  const editing = Boolean(group);
  const shouldFocusName =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(pointer: fine)").matches);

  useEffect(() => {
    if (!open) return;
    setName(group?.name ?? "");
    setEmoji(group?.emoji ?? "🏠");
    setCategory(group?.category ?? "Home");
    setDescription(group?.description ?? "");
    setMemberIds(group?.memberIds ?? []);
    setError("");
  }, [open, group]);

  const emojiOptions =
    editing && group?.emoji && !EMOJI_OPTIONS.some((item) => item.value === group.emoji)
      ? [{ value: group.emoji, label: `${group.emoji} Current` }, ...EMOJI_OPTIONS]
      : EMOJI_OPTIONS;

  const categoryOptions =
    editing &&
    group?.category &&
    !CATEGORY_OPTIONS.some((item) => item.value === group.category)
      ? [{ value: group.category, label: group.category }, ...CATEGORY_OPTIONS]
      : CATEGORY_OPTIONS;

  const memberOptions = users
    .filter((user) => editing || user.id !== currentUserId)
    .map((user) => ({
      value: user.id,
      label: user.name,
      hint: user.email,
      lead: { avatar: user.name },
    }));

  const reset = () => {
    setName("");
    setEmoji("🏠");
    setCategory("Home");
    setDescription("");
    setMemberIds([]);
    setError("");
  };

  const close = () => {
    reset();
    onClose?.();
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Give the group a name first.");
      return;
    }

    const input = {
      name,
      emoji,
      category,
      description,
      memberIds,
      tone: toneFor(category),
    };

    if (group) {
      updateGroup(group.id, input);
      toast.success(`"${name.trim()}" updated`, { burst: true });
      reset();
      onClose?.();
      return;
    }

    const created = createGroup(input);
    toast.success(`"${created.name}" is ready`, { burst: true });
    reset();
    onClose?.();
    navigate(`/groups/${created.id}`);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={editing ? "Edit group" : "New group"}
      description={
        editing
          ? "Rename or reshape this group."
          : "A little paper home for shared bills. Invite people now or later."
      }
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        <TextField
          label="Group name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Apartment 4B"
          error={error || undefined}
          maxLength={40}
          required
          autoFocus={shouldFocusName}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Icon"
            options={emojiOptions}
            value={emoji}
            onValueChange={setEmoji}
          />
          <Select
            label="Category"
            options={categoryOptions}
            value={category}
            onValueChange={setCategory}
          />
        </div>

        <TextArea
          label="Description (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What is this group for?"
          rows={2}
          maxLength={120}
        />

        {editing ? (
          <p className="paper-soft m-0 rounded-[10px] border-2 border-dashed border-[var(--plop-periwinkle)] p-3 text-[13px]">
            Manage members from the group page. Names, icons and descriptions
            edit here.
          </p>
        ) : (
          <MultiSelect
            label="Add members"
            options={memberOptions}
            value={memberIds}
            onValueChange={setMemberIds}
            placeholder="Pick people to add"
            hint="You are added automatically. They can open the group right away."
            searchable
            searchLabel="Search people"
          />
        )}

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="tomato"
            iconLeft={<Plus size={18} />}
            buddy="peek"
          >
            {editing ? "Save changes" : "Create group"}
          </Button>
          <Button type="button" variant="plain" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  );
}
