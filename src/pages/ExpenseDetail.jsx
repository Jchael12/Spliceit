import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Download,
  MessageCircle,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import {
  Avatar,
  AvatarStack,
  Breadcrumb,
  Button,
  ButtonLink,
  Callout,
  EmptyState,
  Heading,
  Sheet,
  StickyNote,
  Tag,
  TextArea,
  toast,
} from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import {
  getExpenseShares,
  getExpenseTotal,
  getGroupBalances,
} from "../lib/balances";
import {
  currencySymbol,
  formatDateTime,
  formatLongDate,
  RECURRENCE_LABELS,
  relativeTime,
  safeReceiptUrl,
  SPLIT_LABELS,
} from "../lib/format";
import PageHeader from "../components/ui/PageHeader";
import StatCard from "../components/StatCard";
import BalanceTag from "../components/ui/BalanceTag";
import RouterLink from "../components/ui/RouterLink";

export default function ExpenseDetail() {
  const { expenseId } = useParams();
  const navigate = useNavigate();
  const {
    expenses,
    groups,
    settlements,
    currentUserId,
    profile,
    money,
    getUser,
    addComment,
    updateComment,
    deleteComment,
    deleteExpense,
    createNextOccurrence,
  } = useApp();
  const [comment, setComment] = useState("");
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editText, setEditText] = useState("");

  const expense = expenses.find((item) => item.id === expenseId);
  const group = groups.find((item) => item.id === expense?.groupId);

  if (!expense) {
    return (
      <div className="mx-auto max-w-lg">
        <PageHeader
          title="Expense not found"
          description="This bill may already have been deleted."
        />
        <Link
          to="/groups"
          className="soft font-bold underline decoration-dotted underline-offset-4"
        >
          Back to groups
        </Link>
      </div>
    );
  }

  if (group && !group.memberIds.includes(currentUserId)) {
    return (
      <div className="mx-auto max-w-lg">
        <PageHeader
          title="Not in this group"
          description="You need to be a member before viewing this bill."
        />
        <Link
          to="/groups"
          className="soft font-bold underline decoration-dotted underline-offset-4"
        >
          Back to groups
        </Link>
      </div>
    );
  }

  const receiptUrl = safeReceiptUrl(expense.receipt?.dataUrl);
  const expenseTotal = getExpenseTotal(expense);
  const baseAmount = Number(expense.amount) || 0;
  const tax = Number(expense.tax) || 0;
  const tip = Number(expense.tip) || 0;
  const payer = getUser(expense.paidBy);
  const shares = getExpenseShares(expense);
  const yourShare =
    shares.find((share) => share.userId === currentUserId)?.amount ?? 0;
  const sharesTotal = shares.reduce((sum, share) => sum + share.amount, 0);
  const comments = expense.comments ?? [];
  const groupBalances = group
    ? getGroupBalances(group, expenses, settlements)
    : {};
  const yourGroupBalance = groupBalances[currentUserId] ?? 0;
  const isRecurring = Boolean(
    expense.recurrence && expense.recurrence !== "none",
  );
  const currencyNote = `Amounts are in PHP (${currencySymbol(profile.currency)}).`;

  const participantNames = expense.participants
    .map((participant) => getUser(participant.userId)?.name)
    .filter(Boolean);

  const handleDelete = () => {
    const confirmed = window.confirm(
      `Delete "${expense.title}"? This removes the bill and its comments from this demo.`,
    );
    if (!confirmed) return;
    deleteExpense(expense.id);
    toast.success("Expense deleted", { burst: "poof" });
    navigate(group ? `/groups/${group.id}` : "/groups");
  };

  const handleGenerateNext = () => {
    const created = createNextOccurrence(expense.id);
    if (!created) {
      toast("Next bill already exists for this date");
      return;
    }
    toast.success("Next bill generated", { burst: true });
    navigate(`/expenses/${created.id}`);
  };

  const handleComment = (event) => {
    event.preventDefault();
    if (!comment.trim()) return;
    addComment(expense.id, comment);
    setComment("");
    toast.success("Comment added", { burst: true });
  };

  const startCommentEdit = (item) => {
    setEditingCommentId(item.id);
    setEditText(item.text);
  };

  const cancelCommentEdit = () => {
    setEditingCommentId(null);
    setEditText("");
  };

  const saveCommentEdit = () => {
    if (!editingCommentId || !editText.trim()) return;
    updateComment(expense.id, editingCommentId, editText.trim());
    cancelCommentEdit();
    toast.success("Comment updated", { burst: true });
  };

  const handleDeleteComment = (item) => {
    if (!window.confirm("Delete this comment from this expense?")) return;
    deleteComment(expense.id, item.id);
    toast.success("Comment deleted", { burst: "poof" });
  };

  const mathsCopy =
    expense.splitType === "equal"
      ? "Equal splits divide the bill by the number of included people. Any leftover cents are handed to the first people in the list."
      : expense.splitType === "exact"
        ? "Exact splits use the amount typed next to each person. The group total should match the bill."
        : expense.splitType === "percentage"
          ? "Percentage splits turn each person's share into a slice of the bill. The percentages should add up to 100%."
          : `Shares split the total into weighted portions. Someone with 2 shares pays twice what someone with 1 share pays.`;

  return (
    <div>
      <Breadcrumb
        as={RouterLink}
        items={[
          { label: "Dashboard", href: "/" },
          { label: "Groups", href: "/groups" },
          ...(group
            ? [{ label: group.name, href: `/groups/${group.id}` }]
            : []),
          { label: expense.title },
        ]}
        className="mb-4"
      />

      <PageHeader
        eyebrow={
          group
            ? `${group.emoji} ${group.name} · ${formatLongDate(expense.date)}`
            : formatLongDate(expense.date)
        }
        title={expense.title}
        description={`${payer?.name ?? "Someone"} paid ${money(expenseTotal)}. Here is exactly how it was divided.`}
        actions={
          <>
            {isRecurring ? (
              <Button
                variant="mint"
                iconLeft={<MessageCircle size={17} />}
                onClick={handleGenerateNext}
              >
                Generate next bill
              </Button>
            ) : null}
            <ButtonLink
              as={RouterLink}
              href={`/expenses/${expense.id}/edit`}
              variant="mustard"
              iconLeft={<Pencil size={17} />}
            >
              Edit
            </ButtonLink>
            <Button
              variant="tomato"
              iconLeft={<Trash2 size={17} />}
              onClick={handleDelete}
            >
              Delete
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Bill total"
          value={money(expenseTotal)}
          hint={expense.category}
          tone="mustard"
        />
        <StatCard
          label="Your share"
          value={money(yourShare)}
          hint={
            expense.paidBy === currentUserId
              ? "You paid, so the group owes you."
              : "Your part of this bill."
          }
          tone="mint"
        />
        <StatCard
          label="Paid by"
          value={payer?.name ?? "Unknown"}
          hint={formatLongDate(expense.date)}
          tone="ink"
        />
        <StatCard
          label="Split method"
          value={SPLIT_LABELS[expense.splitType]}
          hint={`${shares.length} ${shares.length === 1 ? "person" : "people"} included`}
          tone={
            expense.splitType === "equal"
              ? "mint"
              : expense.splitType === "exact"
                ? "tomato"
                : "ink"
          }
        />
      </div>

      <div className="mt-7 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="grid gap-6">
          <Sheet tape="mustard" className="sheet-compact">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Heading level={3} scribble={false} writeOn={false}>
                  Who owes what
                </Heading>
                <p className="paper-soft mt-1 text-[13px]">
                  {SPLIT_LABELS[expense.splitType]} across {shares.length}{" "}
                  {shares.length === 1 ? "person" : "people"}.
                </p>
                {isRecurring ? (
                  <Tag tone="periwinkle" tilt={-1}>
                    {RECURRENCE_LABELS[expense.recurrence]}
                  </Tag>
                ) : null}
              </div>
              <Tag
                tone={expense.paidBy === currentUserId ? "mint" : "periwinkle"}
                tilt={-1}
              >
                {expense.paidBy === currentUserId ? "You paid" : `${payer?.name} paid`}
              </Tag>
            </div>

            <ul className="mt-4 grid list-none gap-0 p-0">
              {shares.map((share) => {
                const member = getUser(share.userId);
                const participant = expense.participants.find(
                  (item) => item.userId === share.userId,
                );
                const isPayer = expense.paidBy === share.userId;
                const shareCount = Number(participant?.value) || 0;
                return (
                  <li
                    key={share.userId}
                    className="flex items-center gap-3 border-b-2 border-dashed border-[var(--plop-periwinkle)] py-3 last:border-0"
                  >
                    <Avatar name={member?.name || "Member"} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="paper-ink text-[14px] font-bold">
                          {member?.name ?? "Unknown member"}
                          {share.userId === currentUserId ? " (you)" : ""}
                        </span>
                        {isPayer ? (
                          <Tag tone="mint" tilt={1}>
                            paid
                          </Tag>
                        ) : null}
                      </div>
                      <span className="paper-soft block text-[11px] leading-snug">
                        {expense.splitType === "percentage"
                          ? `${participant?.value ?? 0}% of the bill`
                          : expense.splitType === "exact"
                            ? "Exact share"
                            : expense.splitType === "shares"
                              ? `${participant?.value ?? 0} ${shareCount === 1 ? "share" : "shares"}`
                              : "Equal share"}
                      </span>
                    </div>
                    <span className="paper-ink shrink-0 text-[15px] font-bold">
                      {money(share.amount)}
                    </span>
                  </li>
                );
              })}
              {!shares.length ? (
                <li>
                  <EmptyState>No participants were added to this expense.</EmptyState>
                </li>
              ) : null}
            </ul>

            <div className="mt-4 grid gap-2 rounded-[10px] border-2 border-dashed border-[var(--plop-periwinkle)] p-3 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="paper-soft">Paid by {payer?.name ?? "someone"}</span>
                <strong className="paper-ink">{money(expenseTotal)}</strong>
              </div>
              {tax > 0 || tip > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="paper-soft">Base amount</span>
                    <strong className="paper-ink">{money(baseAmount)}</strong>
                  </div>
                  {tax > 0 ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="paper-soft">Tax</span>
                      <strong className="paper-ink">{money(tax)}</strong>
                    </div>
                  ) : null}
                  {tip > 0 ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="paper-soft">Tip</span>
                      <strong className="paper-ink">{money(tip)}</strong>
                    </div>
                  ) : null}
                </>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <span className="paper-soft">Assigned to participants</span>
                <strong className="paper-ink">{money(sharesTotal)}</strong>
              </div>
            </div>

            {expense.notes ? (
              <div className="mt-5">
                <StickyNote tone="mint" tilt={-1} footer="Expense note">
                  {expense.notes}
                </StickyNote>
              </div>
            ) : null}
          </Sheet>

          <Sheet tape="periwinkle" className="sheet-compact">
            <div className="flex items-center justify-between gap-3">
              <Heading level={3} scribble={false} writeOn={false}>
                Comments
              </Heading>
              <Tag tone="periwinkle">{comments.length}</Tag>
            </div>

            {comments.length ? (
              <ul className="mt-4 grid list-none gap-4 p-0">
                {comments.map((item) => {
                  const author = getUser(item.userId);
                  const isEditing = editingCommentId === item.id;
                  return (
                    <li key={item.id} className="flex gap-3">
                      <Avatar name={author?.name || "Member"} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="paper-ink text-[13px] font-bold">
                            {author?.name ?? "Someone"}
                          </span>
                          <span
                            className="paper-soft text-[11px]"
                            title={formatDateTime(item.date)}
                          >
                            {relativeTime(item.date)}
                          </span>
                        </div>
                        {isEditing ? (
                          <div className="mt-2 grid gap-2">
                            <TextArea
                              label="Edit comment"
                              value={editText}
                              onChange={(event) => setEditText(event.target.value)}
                              rows={2}
                              maxLength={240}
                            />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="mint"
                                size="sm"
                                iconLeft={<Check size={15} />}
                                disabled={!editText.trim()}
                                onClick={saveCommentEdit}
                              >
                                Save
                              </Button>
                              <Button
                                type="button"
                                variant="plain"
                                size="sm"
                                iconLeft={<X size={15} />}
                                onClick={cancelCommentEdit}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="paper-ink mt-1 whitespace-pre-wrap text-[14px] leading-snug">
                              {item.text}
                            </p>
                            {item.userId === currentUserId ? (
                              <div className="mt-2 flex flex-wrap gap-3">
                                <button
                                  type="button"
                                  onClick={() => startCommentEdit(item)}
                                  className="paper-soft inline-flex min-h-11 items-center gap-1 px-1 text-[11px] font-bold underline decoration-dotted underline-offset-2"
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(item)}
                                  className="paper-soft inline-flex min-h-11 items-center gap-1 px-1 text-[11px] font-bold underline decoration-dotted underline-offset-2"
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                  Delete
                                </button>
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="paper-soft mt-4 text-sm">
                No comments yet. Add the first note below.
              </p>
            )}

            <form onSubmit={handleComment} className="mt-5 grid gap-3">
              <TextArea
                label="Add a comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Ask a question or add a little context..."
                rows={2}
                maxLength={240}
              />
              <div>
                <Button
                  type="submit"
                  variant="mint"
                  size="sm"
                  iconLeft={<MessageCircle size={16} />}
                  disabled={!comment.trim()}
                >
                  Post comment
                </Button>
              </div>
            </form>
          </Sheet>
        </div>

        <aside className="grid gap-5">
          {receiptUrl ? (
            <Sheet tape="mint" className="sheet-compact">
              <Heading level={3} scribble={false} writeOn={false}>
                Receipt
              </Heading>
              <img
                src={receiptUrl}
                alt={`Receipt for ${expense.title}`}
                className="mt-4 w-full rounded-[10px] border-2 border-dashed border-[var(--plop-periwinkle)]"
              />
              <a
                href={receiptUrl}
                download={expense.receipt.name || "receipt"}
                className="paper-ink mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold underline decoration-dotted underline-offset-2"
              >
                <Download size={15} aria-hidden="true" />
                Download receipt
              </a>
            </Sheet>
          ) : null}

          {group ? (
            <Sheet tape="mustard" className="sheet-compact">
              <div className="flex items-center gap-3">
                <span
                  className="grid h-12 w-12 place-items-center border-[2.5px] border-ink text-2xl"
                  style={{
                    background: "var(--plop-mint)",
                    borderRadius: "15px 11px 17px 10px",
                  }}
                  aria-hidden="true"
                >
                  {group.emoji}
                </span>
                <div className="min-w-0">
                  <Link
                    to={`/groups/${group.id}`}
                    className="paper-ink block truncate text-[17px] font-bold underline decoration-dotted underline-offset-2"
                  >
                    {group.name}
                  </Link>
                  <span className="paper-soft text-[12px]">
                    {group.memberIds.length} members
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3">
                <AvatarStack names={participantNames} max={4} />
                <BalanceTag value={yourGroupBalance} />
              </div>

              <div className="mt-4 flex gap-2">
                <ButtonLink
                  as={RouterLink}
                  href={`/groups/${group.id}`}
                  variant="plain"
                  size="sm"
                  iconLeft={<ArrowLeft size={15} />}
                >
                  Group details
                </ButtonLink>
              </div>
            </Sheet>
          ) : null}

          <Callout title="How the maths works" tone="info" buddy={false}>
            {`${mathsCopy} ${currencyNote}`}
          </Callout>

          <div className="ink rounded-[14px] border-2 border-dashed border-[var(--plop-periwinkle)] p-4 text-[13px]">
            <p className="m-0 font-bold">Expense details</p>
            <div className="soft mt-2 grid gap-1">
              <span>Created {formatDateTime(expense.createdAt)}</span>
              <span>Expense ID: {expense.id}</span>
              <span>Category: {expense.category}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
