const nameOf = (users, userId) =>
  users.find((user) => user.id === userId)?.name ?? "Someone";

const titleOf = (ctx, entry) => {
  const expense = ctx.expenses.find((item) => item.id === entry.expenseId);
  return entry.title ?? expense?.title ?? "an expense";
};

const groupNameOf = (ctx, entry) => {
  const group = ctx.groups.find((item) => item.id === entry.groupId);
  return group?.name ?? "the group";
};

/** Activity text, without the actor name. Actor is rendered by ActivityFeed. */
export function getActivityText(entry, ctx) {
  if (!entry) return "";
  if (!entry.type && entry.text) return entry.text;

  const amount = ctx.money(entry.amount ?? 0);
  const target = nameOf(ctx.users, entry.targetUserId || entry.to || entry.from);

  switch (entry.type) {
    case "reminder":
      return "sent a payment reminder";
    case "group_created":
      return "created the group";
    case "member_joined":
      return entry.targetUserId && entry.targetUserId !== entry.userId
        ? `added ${target} to the group`
        : "joined the group";
    case "member_left":
      return `removed ${target} from the group`;
    case "expense_added":
      return `added "${titleOf(ctx, entry)}"`;
    case "expense_edited":
      return `edited "${titleOf(ctx, entry)}"`;
    case "expense_deleted":
      return `removed "${titleOf(ctx, entry)}"`;
    case "comment":
      if (entry.verb === "edited") {
        return `edited a comment on "${titleOf(ctx, entry)}"`;
      }
      if (entry.verb === "removed") {
        return `removed a comment from "${titleOf(ctx, entry)}"`;
      }
      return `commented on "${titleOf(ctx, entry)}"`;
    case "comment_edited":
      return `edited a comment on "${titleOf(ctx, entry)}"`;
    case "comment_deleted":
      return `removed a comment from "${titleOf(ctx, entry)}"`;
    case "settlement":
    case "settlement_edited":
    case "settlement_deleted": {
      if (!entry.from || !entry.to) return "updated a settlement";
      const actorId = entry.userId ?? ctx.currentUserId;
      const actorIsPayer = actorId === entry.from;
      const partyId = entry.targetUserId ||
        (actorIsPayer ? entry.to : entry.from);
      const party = nameOf(ctx.users, partyId);
      if (entry.type === "settlement_edited") {
        return `${actorIsPayer ? "edited a payment to" : "edited a payment from"} ${party} of ${amount}`;
      }
      if (entry.type === "settlement_deleted") {
        return `${actorIsPayer ? "removed a payment to" : "removed a payment from"} ${party} of ${amount}`;
      }
      return actorIsPayer
        ? `paid ${party} ${amount}`
        : `recorded ${amount} paid by ${party}`;
    }
    default:
      return entry.text ?? "updated the group";
  }
}

/** Full notification sentence, including the actor. */
export function getNotificationText(notification, ctx) {
  if (!notification) return "";
  if (!notification.type && notification.message) return notification.message;

  const actor = nameOf(ctx.users, notification.actorId);
  const title = titleOf(ctx, notification);
  const group = groupNameOf(ctx, notification);
  const amount = ctx.money(notification.amount ?? 0);
  const from = nameOf(ctx.users, notification.from);
  const to = nameOf(ctx.users, notification.to);
  const target = nameOf(ctx.users, notification.targetUserId);

  if (notification.verb === "reminder") return `${actor} reminded you about ${amount} in ${group}`;
  switch (notification.type) {
    case "invite":
      return `${actor} invited you to ${group}`;
    case "group":
      if (notification.verb === "created") {
        return `${actor} created ${group}`;
      }
      return `${actor} added you to ${group}`;
    case "member":
      if (notification.verb === "joined") {
        return `${actor} joined ${group}`;
      }
      if (notification.verb === "removed") {
        return target === "Someone"
          ? `${actor} removed a member from ${group}`
          : `${actor} removed ${target} from ${group}`;
      }
      if (notification.targetUserId === ctx.currentUserId) {
        return `${actor} added you to ${group}`;
      }
      return target === "Someone"
        ? `${actor} added a member to ${group}`
        : `${actor} added ${target} to ${group}`;
    case "expense":
      return `${actor} ${notification.verb ?? "added"} "${title}"`;
    case "comment":
      if (notification.verb === "edited") {
        return `${actor} edited a comment on "${title}"`;
      }
      if (notification.verb === "removed") {
        return `${actor} removed a comment from "${title}"`;
      }
      return `${actor} commented on "${title}"`;
    case "settlement": {
      const who =
        notification.actorId === ctx.currentUserId ? "You" : actor;
      if (notification.verb === "edited" || notification.verb === "removed") {
        const action = notification.verb;
        if (notification.to === ctx.currentUserId) {
          return `${who} ${action} the payment of ${amount} from ${from}`;
        }
        if (notification.from === ctx.currentUserId) {
          return `${who} ${action} the payment of ${amount} to ${to}`;
        }
        return `${who} ${action} a payment of ${amount} to ${to}`;
      }
      if (notification.to === ctx.currentUserId) {
        return `${from} sent you ${amount}`;
      }
      if (notification.from === ctx.currentUserId) {
        return `You paid ${to} ${amount}`;
      }
      return `${actor} recorded ${amount} paid to ${to}`;
    }
    default:
      return notification.message ?? `${actor} updated ${group}`;
  }
}
