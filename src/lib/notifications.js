const NOTIFICATION_PREFIX = "activity-";

const base = (entry) => ({
  id: `${NOTIFICATION_PREFIX}${entry.id}`,
  activityId: entry.id,
  groupId: entry.groupId,
  actorId: entry.userId,
  date: entry.date,
});

/**
 * Build the notification another member should see for a shared group activity
 * entry. Returns null for activity with no notification meaning.
 */
export function notificationForActivity(entry) {
  if (!entry || typeof entry.id !== "string" || !entry.groupId) return null;

  switch (entry.type) {
    case "reminder":
      return {...base(entry),type:"settlement",verb:"reminder",amount:entry.amount};
    case "group_created":
      return { ...base(entry), type: "group", verb: "created" };
    case "member_joined":
      return {
        ...base(entry),
        type: "member",
        verb:
          entry.targetUserId && entry.targetUserId !== entry.userId
            ? "added"
            : "joined",
        targetUserId: entry.targetUserId ?? entry.userId,
      };
    case "member_left":
      return {
        ...base(entry),
        type: "member",
        verb: "removed",
        targetUserId: entry.targetUserId ?? entry.removedUserId,
      };
    case "expense_added":
    case "expense_edited":
    case "expense_deleted":
      return {
        ...base(entry),
        type: "expense",
        verb:
          entry.type === "expense_added"
            ? "added"
            : entry.type === "expense_edited"
              ? "edited"
              : "removed",
        expenseId: entry.expenseId,
        title: entry.title,
        amount: entry.amount,
      };
    case "comment":
    case "comment_edited":
    case "comment_deleted":
      return {
        ...base(entry),
        type: "comment",
        verb:
          entry.type === "comment_edited"
            ? "edited"
            : entry.type === "comment_deleted"
              ? "removed"
              : (entry.verb ?? "added"),
        expenseId: entry.expenseId,
        title: entry.title,
      };
    case "settlement":
    case "settlement_edited":
    case "settlement_deleted":
      return {
        ...base(entry),
        type: "settlement",
        verb:
          entry.type === "settlement_edited"
            ? "edited"
            : entry.type === "settlement_deleted"
              ? "removed"
              : (entry.verb ?? "added"),
        settlementId: entry.settlementId,
        from: entry.from,
        to: entry.to,
        amount: entry.amount,
      };
    default:
      return null;
  }
}
