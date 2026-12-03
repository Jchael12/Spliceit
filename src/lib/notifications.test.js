import test from "node:test";
import assert from "node:assert/strict";

import { notificationForActivity } from "./notifications.js";
import { getNotificationText } from "./describe.js";

const entry = (overrides) => ({
  id: "a1",
  groupId: "g1",
  userId: "u1",
  date: "2026-12-03T10:00:00.000Z",
  ...overrides,
});

test("activity notifications keep one stable id per activity", () => {
  const first = notificationForActivity(entry({ type: "expense_added" }));
  const second = notificationForActivity(entry({ type: "expense_added" }));
  assert.equal(first.id, "activity-a1");
  assert.equal(first.id, second.id);
});

test("membership activity names the added or removed member", () => {
  const joined = notificationForActivity(
    entry({ type: "member_joined", targetUserId: "u1" }),
  );
  assert.equal(joined.type, "member");
  assert.equal(joined.verb, "joined");

  const added = notificationForActivity(
    entry({ type: "member_joined", targetUserId: "u2" }),
  );
  assert.equal(added.verb, "added");
  assert.equal(added.targetUserId, "u2");

  const removed = notificationForActivity(
    entry({ type: "member_left", targetUserId: "u2", removedUserId: "u2" }),
  );
  assert.equal(removed.verb, "removed");
  assert.equal(removed.targetUserId, "u2");
});

test("expense, comment and settlement activity become notifications", () => {
  const expense = notificationForActivity(
    entry({ type: "expense_edited", expenseId: "e1", title: "Lunch" }),
  );
  assert.equal(expense.type, "expense");
  assert.equal(expense.verb, "edited");

  const comment = notificationForActivity(
    entry({ type: "comment_deleted", expenseId: "e1", title: "Lunch" }),
  );
  assert.equal(comment.type, "comment");
  assert.equal(comment.verb, "removed");

  const settlement = notificationForActivity(
    entry({
      type: "settlement",
      settlementId: "s1",
      from: "u1",
      to: "u2",
      amount: 300,
    }),
  );
  assert.equal(settlement.type, "settlement");
  assert.equal(settlement.verb, "added");
  assert.equal(settlement.amount, 300);
});

test("unsupported or malformed activity is skipped", () => {
  assert.equal(notificationForActivity(entry({ type: "unknown" })), null);
  assert.equal(notificationForActivity({ type: "expense_added" }), null);
  assert.equal(notificationForActivity(null), null);
});

test("membership notifications read as joined, added or removed", () => {
  const ctx = {
    currentUserId: "u3",
    users: [
      { id: "u1", name: "Ana" },
      { id: "u2", name: "Ben" },
      { id: "u3", name: "Cara" },
    ],
    groups: [{ id: "g1", name: "Trip" }],
    expenses: [],
    money: (value) => `₱${Number(value).toFixed(2)}`,
  };

  assert.equal(
    getNotificationText(
      { type: "member", verb: "joined", actorId: "u2", groupId: "g1" },
      ctx,
    ),
    "Ben joined Trip",
  );
  assert.equal(
    getNotificationText(
      {
        type: "member",
        verb: "added",
        actorId: "u1",
        targetUserId: "u3",
        groupId: "g1",
      },
      ctx,
    ),
    "Ana added you to Trip",
  );
  assert.equal(
    getNotificationText(
      {
        type: "member",
        verb: "removed",
        actorId: "u1",
        targetUserId: "u2",
        groupId: "g1",
      },
      ctx,
    ),
    "Ana removed Ben from Trip",
  );
});
