import Invitations from "../components/Invitations";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogIn, Plus, Search } from "lucide-react";
import { Button, EmptyState, Tag, TextField, toast } from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import { getUserGroupSummary } from "../lib/balances";
import PageHeader from "../components/ui/PageHeader";
import GroupCard from "../components/GroupCard";
import CreateGroupModal from "../components/CreateGroupModal";
import Modal from "../components/ui/Modal";

export default function Groups() {
  const navigate = useNavigate();
  const {
    groupsForUser,
    expenses,
    settlements,
    currentUserId,
    money,
    joinGroupByCode,
    auth,
  } = useApp();
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const invite = sessionStorage.getItem("spliceit.invite");
  const [joinOpen, setJoinOpen] = useState(Boolean(invite));
  const [joinCode, setJoinCode] = useState(invite || "");
  function closeJoin() {
    sessionStorage.removeItem("spliceit.invite");
    setJoinOpen(false);
    if (invite) navigate("/groups", { replace: true });
  }
  const [joinError, setJoinError] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);

  const handleJoin = async (event) => {
    event.preventDefault();
    setJoinError("");
    setJoinBusy(true);
    try {
      const group = await joinGroupByCode(joinCode);
      if (!group) throw new Error("That join code did not open a group.");
      closeJoin();
      setJoinCode("");
      toast.success(`Joined ${group.name}`, { burst: true });
      navigate(`/groups/${group.id}`);
    } catch (error) {
      setJoinError(error.message || "Could not join that group.");
    } finally {
      setJoinBusy(false);
    }
  };

  const summary = getUserGroupSummary(
    groupsForUser,
    expenses,
    settlements,
    currentUserId,
  );
  const totalSpend = summary.perGroup.reduce((sum, row) => sum + row.total, 0);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = groupsForUser.filter((group) => {
    if (!normalizedQuery) return true;
    return [group.name, group.category, group.description]
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery);
  });

  return (
    <>
      <Invitations />
      <PageHeader
        eyebrow="Shared notebooks"
        title="Groups"
        description="Every group keeps its members, expenses, balances and activity in one place."
        actions={
          <div className="flex flex-wrap gap-2">
            {auth.mode === "cloud" && auth.status === "ready" ? (
              <Button
                variant="periwinkle"
                iconLeft={<LogIn size={18} />}
                onClick={() => {
                  setJoinError("");
                  setJoinOpen(true);
                }}
              >
                Join group
              </Button>
            ) : null}
            <Button
              variant="tomato"
              iconLeft={<Plus size={18} />}
              onClick={() => setModalOpen(true)}
            >
              New group
            </Button>
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <Tag tone="mustard" tilt={-1}>
          {groupsForUser.length} {groupsForUser.length === 1 ? "group" : "groups"}
        </Tag>
        <Tag tone="periwinkle" tilt={1}>
          {money(totalSpend)} shared
        </Tag>
        <Tag tone={summary.total > 0 ? "mint" : summary.total < 0 ? "tomato" : "ink"}>
          Net {money(summary.total, { showSign: true })}
        </Tag>
      </div>

      <div className="mb-6 max-w-md">
        <TextField
          label="Search groups"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, category or description"
          hint={
            normalizedQuery
              ? `${filtered.length} matching ${filtered.length === 1 ? "group" : "groups"}`
              : "Start typing to narrow the shelf."
          }
        />
      </div>

      {filtered.length ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((group) => (
            <GroupCard key={group.id} group={group} />
          ))}
        </div>
      ) : (
        <div className="paper-ink rounded-[16px] border-[2.5px] border-ink bg-[var(--plop-paper)] p-6">
          <EmptyState>
            {groupsForUser.length
              ? "No groups match that search. Try a shorter word."
              : "No groups yet. Create one and invite the people you split with."}
          </EmptyState>
          {!groupsForUser.length ? (
            <div className="mt-4 flex justify-center">
              <Button
                variant="mustard"
                iconLeft={<Plus size={18} />}
                onClick={() => setModalOpen(true)}
              >
                Create a group
              </Button>
            </div>
          ) : (
            <div className="mt-4 flex justify-center">
              <Button
                variant="plain"
                iconLeft={<Search size={17} />}
                onClick={() => setQuery("")}
              >
                Clear search
              </Button>
            </div>
          )}
        </div>
      )}

      <CreateGroupModal open={modalOpen} onClose={() => setModalOpen(false)} />

      <Modal
        open={joinOpen}
        onClose={closeJoin}
        title="Join a group"
        description="Ask a member for the six-character code from their group page."
        size="sm"
      >
        <form onSubmit={handleJoin} className="grid gap-4">
          <TextField
            label="Join code"
            value={joinCode}
            onChange={(event) =>
              setJoinCode(event.target.value.toUpperCase().slice(0, 12))
            }
            placeholder="ABC123"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            required
          />
          {joinError ? (
            <p className="text-[13px] font-bold text-[var(--plop-tomato)]" role="alert">
              {joinError}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="tomato"
            loading={joinBusy}
            loadingLabel="Joining"
            disabled={!joinCode.trim()}
          >
            Join group
          </Button>
        </form>
      </Modal>
    </>
  );
}
