import { Invite, PaymentInbox } from "../components/Sharing";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeftRight,
  Copy,
  HandCoins,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Avatar,
  Breadcrumb,
  Button,
  ButtonLink,
  EmptyState,
  Heading,
  Menu,
  Select,
  Sheet,
  Tabs,
  TabList,
  Tab,
  TabPanel,
  Tag,
  toast,
} from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import {
  getExpenseTotal,
  getGroupBalances,
  getGroupTotal,
  getSuggestedTransfers,
} from "../lib/balances";
import { hasFinePointer } from "../lib/device";
import { formatDate, formatLongDate, relativeTime } from "../lib/format";
import PageHeader from "../components/ui/PageHeader";
import PaymentSheet from "../components/PaymentSheet";
import StatCard from "../components/StatCard";
import ExpenseCard from "../components/ExpenseCard";
import ActivityFeed from "../components/ActivityFeed";
import BalanceTag from "../components/ui/BalanceTag";
import Modal from "../components/ui/Modal";
import RouterLink from "../components/ui/RouterLink";
import SettleUpForm from "../components/SettleUpForm";
import CreateGroupModal from "../components/CreateGroupModal";

const INTENT_STATUS_TONES = {
  pending: "mustard",
  paid: "mint",
  failed: "tomato",
};

export default function GroupDetail() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const {
    groups,
    users,
    expenses,
    settlements,
    activity,
    currentUserId,
    money,
    getUser,
    paymentIntents,
    confirmPaymentIntent,
    deleteGroup,
    addGroupMember,
    removeGroupMember,
    restoreGroupMember,
    deleteSettlement,
  } = useApp();

  const [settleOpen, setSettleOpen] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [editingSettlement, setEditingSettlement] = useState(null);
  const [paymentRequest, setPaymentRequest] = useState(null);
  const [expenseSearch, setExpenseSearch] = useState("");
  const [expenseCategory, setExpenseCategory] = useState("all");
  const [expensePayer, setExpensePayer] = useState("all");
  const [expenseSort, setExpenseSort] = useState("newest");

  useEffect(() => {
    setExpenseSearch("");
    setExpenseCategory("all");
    setExpensePayer("all");
    setExpenseSort("newest");
  }, [groupId]);

  const group = groups.find((item) => item.id === groupId);
  const isMember = group?.memberIds.includes(currentUserId);
  const canDeleteGroup =
    !group?.createdBy || group.createdBy === currentUserId;

  const groupExpenses = useMemo(
    () =>
      expenses
        .filter((expense) => expense.groupId === groupId)
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [expenses, groupId],
  );
  const groupSettlements = useMemo(
    () =>
      settlements
        .filter((settlement) => settlement.groupId === groupId)
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [groupId, settlements],
  );
  const groupActivity = useMemo(
    () =>
      activity
        .filter((entry) => entry.groupId === groupId)
        .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [activity, groupId],
  );
  const groupPaymentIntents = useMemo(
    () =>
      (paymentIntents ?? [])
        .filter((intent) => intent.groupId === groupId)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [groupId, paymentIntents],
  );

  if (!group || !isMember) {
    return (
      <div className="mx-auto max-w-lg">
        <PageHeader title="Group not found" description="This group may have been deleted, or you have not joined it yet." />
        <Link
          to="/groups"
          className="soft font-bold underline decoration-dotted underline-offset-4"
        >
          Back to your groups
        </Link>
      </div>
    );
  }

  const activeMembers = group.memberIds
    .map((id) => users.find((user) => user.id === id))
    .filter(Boolean);
  const formerMembers = (group.formerMemberIds ?? [])
    .map((id) => users.find((user) => user.id === id))
    .filter(Boolean);
  const members = [...activeMembers, ...formerMembers];
  const balances = getGroupBalances(group, expenses, settlements);
  const transfers = getSuggestedTransfers(balances);
  const yourBalance = balances[currentUserId] ?? 0;
  const total = getGroupTotal(group.id, expenses);
  const yourTransfer = transfers.find(
    (transfer) => transfer.from === currentUserId || transfer.to === currentUserId,
  );

  const settlementPreset = yourTransfer
    ? {
        groupId: group.id,
        from: yourTransfer.from,
        to: yourTransfer.to,
        amount: yourTransfer.amount,
      }
    : { groupId: group.id };

  const expenseCategories = useMemo(
    () =>
      Array.from(new Set(groupExpenses.map((expense) => expense.category))).sort(),
    [groupExpenses],
  );
  const expensePayers = useMemo(
    () =>
      activeMembers.filter((member) =>
        groupExpenses.some((expense) => expense.paidBy === member.id),
      ),
    [activeMembers, groupExpenses],
  );
  const filteredExpenses = useMemo(() => {
    const query = expenseSearch.trim().toLowerCase();
    const rows = groupExpenses.filter((expense) => {
      if (expenseCategory !== "all" && expense.category !== expenseCategory) return false;
      if (expensePayer !== "all" && expense.paidBy !== expensePayer) return false;
      if (!query) return true;
      const haystack = `${expense.title} ${expense.notes ?? ""}`.toLowerCase();
      return haystack.includes(query);
    });
    rows.sort((a, b) => {
      if (expenseSort === "oldest") return new Date(a.date) - new Date(b.date);
      if (expenseSort === "highest") return getExpenseTotal(b) - getExpenseTotal(a);
      if (expenseSort === "lowest") return getExpenseTotal(a) - getExpenseTotal(b);
      return new Date(b.date) - new Date(a.date);
    });
    return rows;
  }, [expenseCategory, expensePayer, expenseSearch, expenseSort, groupExpenses]);

  const handleDelete = () => {
    const confirmed = window.confirm(
      `Delete "${group.name}"? Its expenses, settlements and activity will be removed from this demo.`,
    );
    if (!confirmed) return;
    deleteGroup(group.id);
    toast.success(`"${group.name}" was deleted`);
    navigate("/groups");
  };

  const copyJoinCode = async () => {
    try {
      await navigator.clipboard.writeText(group.joinCode);
      toast.success("Join code copied");
    } catch {
      toast.error("Could not copy. Select the code and copy it.");
    }
  };

  const handleDeleteSettlement = (settlement) => {
    const confirmed = window.confirm(
      "Delete this settlement record? This will change the balances shown for this group.",
    );
    if (!confirmed) return;
    deleteSettlement(settlement.id);
    toast.success("Settlement deleted");
  };

  const openPayment = (transfer) => {
    setPaymentRequest({ transfer, group });
  };

  const handleConfirmIntent = (intent) => {
    try {
      confirmPaymentIntent(intent.id);
      toast.success(["GCash", "Maya"].includes(intent.method) ? "Awaiting recipient confirmation" : "Payment marked as paid");
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div>
      <Breadcrumb
        as={RouterLink}
        items={[
          { label: "Dashboard", href: "/" },
          { label: "Groups", href: "/groups" },
          { label: group.name },
        ]}
        className="mb-4"
      />

      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <span
            className="grid h-16 w-16 shrink-0 place-items-center border-[2.5px] border-ink text-4xl"
            style={{
              background: "var(--plop-mint)",
              borderRadius: "20px 14px 22px 13px",
              boxShadow: "4px 5px 0 var(--plop-shadow)",
              transform: "rotate(-2deg)",
            }}
            aria-hidden="true"
          >
            {group.emoji}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone={group.tone} tilt={-1}>
                {group.category}
              </Tag>
              <span className="soft text-[12px]">
                Created {formatLongDate(group.createdAt)}
              </span>
            </div>
            <Heading level={1} className="mt-1">
              {group.name}
            </Heading>
            <p className="soft mt-2 max-w-2xl text-[15px] leading-relaxed">
              {group.description || "A shared place for this group's bills."}
            </p>
            <PaymentInbox groupId={group.id} />
            {group.joinCode ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="soft text-[12px]">Join code</span>
                <code className="rounded-[7px] border-2 border-ink bg-[var(--plop-paper)] px-2 py-0.5 font-mono text-[14px] font-bold tracking-[0.18em] paper-ink">
                  {group.joinCode}
                </code>
                <Button
                  variant="plain"
                  size="sm"
                  iconLeft={<Copy size={15} />}
                  onClick={copyJoinCode}
                >
                  Copy
                </Button>
                <Invite code={group.joinCode} />
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="flex -space-x-2">
                {members.slice(0, 5).map((member) => (
                  <span
                    key={member.id}
                    className="rounded-full ring-2 ring-[var(--plop-bg)]"
                  >
                    <Avatar name={member.name} size="sm" />
                  </span>
                ))}
              </div>
              <span className="soft text-[12px]">
                {members.length} {members.length === 1 ? "member" : "members"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <ButtonLink
            as={RouterLink}
            href={`/groups/${group.id}/expenses/new`}
            variant="tomato"
            iconLeft={<Plus size={18} />}
          >
            Add expense
          </ButtonLink>
          <Button
            variant="mint"
            iconLeft={<HandCoins size={18} />}
            onClick={() => setSettleOpen(true)}
          >
            Settle up
          </Button>
          <Menu
            label="Group actions"
            icon={<MoreHorizontal size={21} />}
            align="end"
            items={[
              {
                label: "Edit group",
                icon: <Pencil size={17} />,
                onSelect: () => setEditGroupOpen(true),
              },
              {
                label: "Manage members",
                icon: <UserPlus size={17} />,
                onSelect: () => setMemberOpen(true),
              },
              ...(canDeleteGroup
                ? [
                    "separator",
                    {
                      label: "Delete group",
                      icon: <Trash2 size={17} />,
                      danger: true,
                      onSelect: handleDelete,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Group total"
          value={money(total)}
          hint={`${groupExpenses.length} expenses so far`}
          icon={<ReceiptText size={18} />}
          tone="mustard"
        />
        <StatCard
          label="Your balance"
          value={money(yourBalance, { showSign: true })}
          hint={
            Math.abs(yourBalance) < 0.005
              ? "You are all square in this group."
              : yourBalance > 0
                ? "The group owes you this much."
                : "You owe the group this much."
          }
          icon={<ArrowLeftRight size={18} />}
          tone={yourBalance >= 0 ? "mint" : "tomato"}
        />
        <StatCard
          label="Members"
          value={members.length}
          hint="Everyone can add expenses and settle up."
          icon={<Users size={18} />}
          tone="ink"
        />
        <StatCard
          label="Settlements"
          value={groupSettlements.length}
          hint={
            groupSettlements.length
              ? `Last one ${relativeTime(groupSettlements[0].date)}.`
              : "No payments recorded yet."
          }
          icon={<HandCoins size={18} />}
          tone="mint"
        />
      </div>

      <div className="mt-7">
        <Tabs defaultValue="expenses">
          <TabList label={`${group.name} details`}>
            <Tab value="expenses">Expenses</Tab>
            <Tab value="balances">Balances</Tab>
            <Tab value="activity">Activity</Tab>
          </TabList>

          <TabPanel value="expenses">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <BalanceTag value={yourBalance} />
              <Button
                variant="plain"
                size="sm"
                iconLeft={<Plus size={16} />}
                onClick={() => navigate(`/groups/${group.id}/expenses/new`)}
              >
                Add expense
              </Button>
            </div>

            <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="grid gap-1 text-[12px] font-bold">
                <span className="paper-soft uppercase tracking-wide">Search</span>
                <input
                  type="search"
                  value={expenseSearch}
                  onChange={(event) => setExpenseSearch(event.target.value)}
                  placeholder="Title or notes"
                  className="w-full border-[2.5px] border-ink bg-[var(--plop-paper)] px-3 py-2 text-sm font-normal paper-ink shadow-[2px_3px_0_var(--plop-shadow)]"
                />
              </label>
              <Select
                label="Category"
                value={expenseCategory}
                onValueChange={setExpenseCategory}
                options={[
                  { value: "all", label: "All categories" },
                  ...expenseCategories.map((category) => ({
                    value: category,
                    label: category,
                  })),
                ]}
              />
              <Select
                label="Payer"
                value={expensePayer}
                onValueChange={setExpensePayer}
                options={[
                  { value: "all", label: "All payers" },
                  ...expensePayers.map((member) => ({
                    value: member.id,
                    label: member.name,
                    lead: { avatar: member.name },
                  })),
                ]}
              />
              <Select
                label="Sort"
                value={expenseSort}
                onValueChange={setExpenseSort}
                options={[
                  { value: "newest", label: "Newest" },
                  { value: "oldest", label: "Oldest" },
                  { value: "highest", label: "Highest" },
                  { value: "lowest", label: "Lowest" },
                ]}
              />
            </div>

            <p className="paper-soft mb-4 text-[12px]">
              {filteredExpenses.length} {filteredExpenses.length === 1 ? "expense" : "expenses"}
              {filteredExpenses.length !== groupExpenses.length
                ? ` of ${groupExpenses.length}`
                : ""}
            </p>

            {filteredExpenses.length ? (
              <div className="grid gap-4 xl:grid-cols-2">
                {filteredExpenses.map((expense) => (
                  <ExpenseCard key={expense.id} expense={expense} />
                ))}
              </div>
            ) : (
              <Sheet tape="none" className="sheet-compact">
                <EmptyState>
                  {groupExpenses.length
                    ? "No expenses match these filters."
                    : "No expenses yet. Add the first bill and SplitInk will do the maths."}
                </EmptyState>
              </Sheet>
            )}
          </TabPanel>

          <TabPanel value="balances">
            <div className="grid gap-5 lg:grid-cols-2">
              <Sheet tape="none" className="sheet-compact">
                <Heading level={3} scribble={false} writeOn={false}>
                  Member positions
                </Heading>
                <ul className="mt-4 grid list-none gap-2 p-0">
                  {members
                    .slice()
                    .sort((a, b) => {
                      const aFormer = (group.formerMemberIds ?? []).includes(a.id) ? 1 : 0;
                      const bFormer = (group.formerMemberIds ?? []).includes(b.id) ? 1 : 0;
                      if (aFormer !== bFormer) return aFormer - bFormer;
                      return (balances[b.id] ?? 0) - (balances[a.id] ?? 0);
                    })
                    .map((member) => {
                      const value = balances[member.id] ?? 0;
                      const settled = Math.abs(value) < 0.005;
                      const former = (group.formerMemberIds ?? []).includes(member.id);
                      return (
                        <li
                          key={member.id}
                          className="flex items-center gap-3 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-2 last:border-0"
                        >
                          <Avatar
                            name={member.name}
                            size="sm"
                            status={member.id === currentUserId ? "online" : undefined}
                          />
                          <span className="paper-ink min-w-0 flex-1 truncate text-sm font-bold">
                            {member.name}
                            {member.id === currentUserId ? " (you)" : ""}
                            {former ? (
                              <Tag tone="ink" tilt={0} className="ml-2">
                                Former
                              </Tag>
                            ) : null}
                          </span>
                          <span
                            className="paper-ink text-sm font-bold"
                            style={{
                              color: settled
                                ? "var(--plop-ink-soft)"
                                : value > 0
                                  ? "var(--plop-leaf)"
                                  : "var(--plop-tomato-text)",
                            }}
                          >
                            {settled
                              ? "Settled"
                              : `${money(Math.abs(value))} ${value > 0 ? "owed" : "owes"}`}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              </Sheet>

              <div>
                <Sheet tape="mustard" className="sheet-compact">
                  <Heading level={3} scribble={false} writeOn={false}>
                    Simplify debts
                  </Heading>
                  <p className="paper-soft mt-1 text-[13px]">
                    The fewest payments that settle this group.
                  </p>
                  {transfers.length ? (
                    <ul className="mt-4 grid list-none gap-2 p-0">
                      {transfers.map((transfer, index) => {
                        const from = users.find((user) => user.id === transfer.from);
                        const to = users.find((user) => user.id === transfer.to);
                        return (
                          <li
                            key={`${transfer.from}-${transfer.to}-${index}`}
                            className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-2 last:border-0"
                          >
                            <Avatar name={from?.name || "Payer"} size="sm" />
                            <span className="paper-ink text-[13px]">
                              <strong>{from?.name}</strong> pays{" "}
                              <strong>{to?.name}</strong>
                            </span>
                            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                              <Tag tone="mint" tilt={1}>
                                {money(transfer.amount)}
                              </Tag>
                              <Button
                                variant="mint"
                                size="sm"
                                iconLeft={<HandCoins size={14} />}
                                disabled={transfer.from !== currentUserId}
                                onClick={() => openPayment(transfer)}
                              >
                                Pay
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="paper-soft mt-4 text-sm">
                      All settled. No payments needed.
                    </p>
                  )}
                  <div className="mt-4">
                    <Button
                      variant="mint"
                      size="sm"
                      iconLeft={<HandCoins size={16} />}
                      onClick={() => setSettleOpen(true)}
                    >
                      Record a settlement
                    </Button>
                  </div>
                </Sheet>

                <Sheet tape="periwinkle" className="sheet-compact mt-5">
                  <Heading level={3} scribble={false} writeOn={false}>
                    Settlement history
                  </Heading>
                  {groupSettlements.length ? (
                    <ul className="mt-3 grid list-none gap-2 p-0">
                      {groupSettlements.map((settlement) => {
                        const from = users.find((user) => user.id === settlement.from);
                        const to = users.find((user) => user.id === settlement.to);
                        return (
                          <li
                            key={settlement.id}
                            className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-2 last:border-0"
                          >
                            <span className="paper-ink min-w-0 flex-1 text-[13px] leading-snug">
                              <strong>{from?.name}</strong> → <strong>{to?.name}</strong>
                              <span className="paper-soft block text-[11px]">
                                {formatDate(settlement.date)} · {settlement.method}
                              </span>
                            </span>
                            <span className="paper-ink text-sm font-bold">
                              {money(settlement.amount)}
                            </span>
                            {settlement.review ? <strong>Confirmed</strong> : <div className="flex items-center gap-1">
                              <Button
                                variant="plain"
                                size="sm"
                                aria-label="Edit settlement"
                                onClick={() => setEditingSettlement(settlement)}
                              >
                                <Pencil size={14} />
                              </Button>
                              <Button
                                variant="plain"
                                size="sm"
                                aria-label="Delete settlement"
                                onClick={() => handleDeleteSettlement(settlement)}
                              >
                                <Trash2 size={14} />
                              </Button>
                            </div>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="paper-soft mt-3 text-sm">
                      No settlements recorded yet.
                    </p>
                  )}
                </Sheet>

                <Sheet tape="mustard" className="sheet-compact mt-5">
                  <Heading level={3} scribble={false} writeOn={false}>
                    Payment requests
                  </Heading>
                  {groupPaymentIntents.length ? (
                    <ul className="mt-3 grid list-none gap-0 p-0">
                      {groupPaymentIntents.map((intent) => (
                        <li
                          key={intent.id}
                          className="flex flex-wrap items-center gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-3 last:border-0"
                        >
                          <div className="paper-ink min-w-0 flex-1 text-[13px] leading-snug">
                            <strong>
                              {getUser(intent.from)?.name ?? "Payer"}
                            </strong>{" "}
                            →{" "}
                            <strong>
                              {getUser(intent.to)?.name ?? "Receiver"}
                            </strong>
                            <span className="paper-soft mt-0.5 block break-words text-[11px]">
                              {intent.method} · {intent.reference}
                            </span>
                          </div>
                          <Tag tone={INTENT_STATUS_TONES[intent.status] ?? "ink"}>
                            {intent.status}
                          </Tag>
                          <span className="paper-ink text-sm font-bold">
                            {money(intent.amount)}
                          </span>
                          {intent.status === "pending" ? (
                            <Button
                              variant="mint"
                              size="sm"
                              onClick={() => handleConfirmIntent(intent)}
                            >
                              Mark paid
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="paper-soft mt-3 text-sm">
                      No payment requests yet.
                    </p>
                  )}
                </Sheet>
              </div>
            </div>
          </TabPanel>

          <TabPanel value="activity">
            <Sheet tape="periwinkle" className="sheet-compact">
              <ActivityFeed
                entries={groupActivity}
                showGroup={false}
                emptyText="No activity in this group yet."
              />
            </Sheet>
          </TabPanel>
        </Tabs>
      </div>

      <Modal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        title="Settle up"
        description={`Record a payment between members of ${group.name}.`}
      >
        <SettleUpForm
          defaultGroupId={group.id}
          preset={settlementPreset}
          onDone={() => setSettleOpen(false)}
        />
      </Modal>

      <Modal
        open={Boolean(editingSettlement)}
        onClose={() => setEditingSettlement(null)}
        title="Edit settlement"
        description="Update this payment record."
      >
        {editingSettlement ? (
          <SettleUpForm
            key={editingSettlement.id}
            defaultGroupId={group.id}
            settlement={editingSettlement}
            onDone={() => setEditingSettlement(null)}
          />
        ) : null}
      </Modal>

      <CreateGroupModal
        open={editGroupOpen}
        onClose={() => setEditGroupOpen(false)}
        group={group}
      />

      <ManageMembersModal
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        group={group}
        users={users}
        currentUserId={currentUserId}
        onAdd={async (userId) => {
          try {
            const added = await addGroupMember(group.id, userId);
            if (!added) return;
            const user = users.find((item) => item.id === userId);
            toast.success(`${user?.name} joined ${group.name}`, { burst: true });
          } catch (error) {
            toast.error(error.message || "Could not add that member.");
          }
        }}
        onRemove={(userId) => {
          removeGroupMember(group.id, userId);
          const user = users.find((item) => item.id === userId);
          toast.success(`${user?.name} removed from ${group.name}`);
        }}
        onRestore={(userId) => {
          restoreGroupMember(group.id, userId);
          const user = users.find((item) => item.id === userId);
          toast.success(`${user?.name} restored to ${group.name}`);
        }}
      />

      <PaymentSheet
        open={Boolean(paymentRequest)}
        onClose={() => setPaymentRequest(null)}
        transfer={paymentRequest?.transfer}
        group={paymentRequest?.group}
      />
    </div>
  );
}

function ManageMembersModal({
  open,
  onClose,
  group,
  users,
  currentUserId,
  onAdd,
  onRemove,
  onRestore,
}) {
  const [userId, setUserId] = useState(null);
  const activeIds = new Set(group.memberIds);
  const formerIds = new Set(group.formerMemberIds ?? []);
  const candidates = users.filter(
    (user) => !activeIds.has(user.id) && !formerIds.has(user.id),
  );
  const activeMembers = group.memberIds
    .map((id) => users.find((user) => user.id === id))
    .filter(Boolean);
  const formerMembers = (group.formerMemberIds ?? [])
    .map((id) => users.find((user) => user.id === id))
    .filter(Boolean);

  const options = candidates.map((user) => ({
    value: user.id,
    label: user.name,
    lead: { avatar: user.name },
  }));

  return (
    <Modal
      open={open}
      onClose={() => {
        setUserId(null);
        onClose();
      }}
      title="Manage members"
      description={`Add or remove people in ${group.name}. Removing keeps their historical balances.`}
      size="md"
    >
      <div className="grid gap-5">
        <div className="grid gap-3">
          <Select
            label="Add person"
            options={options}
            value={userId}
            onValueChange={setUserId}
            placeholder={options.length ? "Choose someone" : "No one else to add"}
            searchable={hasFinePointer()}
            disabled={!options.length}
          />
          <div>
            <Button
              variant="tomato"
              size="sm"
              iconLeft={<UserPlus size={16} />}
              disabled={!userId}
              onClick={() => {
                if (!userId) return;
                onAdd(userId);
                setUserId(null);
              }}
            >
              Add to group
            </Button>
          </div>
        </div>

        <div>
          <p className="paper-soft mb-2 text-[11px] font-bold uppercase tracking-wide">
            Active members
          </p>
          <ul className="m-0 grid list-none gap-2 p-0">
            {activeMembers.map((member) => (
              <li
                key={member.id}
                className="flex items-center gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-2 last:border-0"
              >
                <Avatar name={member.name} size="sm" />
                <span className="paper-ink min-w-0 flex-1 truncate text-sm font-bold">
                  {member.name}
                  {member.id === currentUserId ? " (you)" : ""}
                </span>
                <Button
                  variant="plain"
                  size="sm"
                  disabled={member.id === currentUserId}
                  onClick={() => onRemove(member.id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>

        {formerMembers.length ? (
          <div>
            <p className="paper-soft mb-2 text-[11px] font-bold uppercase tracking-wide">
              Former members
            </p>
            <ul className="m-0 grid list-none gap-2 p-0">
              {formerMembers.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-2 last:border-0"
                >
                  <Avatar name={member.name} size="sm" />
                  <span className="paper-ink min-w-0 flex-1 truncate text-sm font-bold">
                    {member.name}
                  </span>
                  <Button variant="plain" size="sm" onClick={() => onRestore(member.id)}>
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
