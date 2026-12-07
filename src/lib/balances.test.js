import assert from "node:assert/strict";
import test from "node:test";
import {
  getExpenseShares,
  getExpenseTotal,
  getGroupBalances,
  getSplitIssues,
  getSuggestedTransfers,
} from "./balances.js";
import {
  getActivityText,
  getNotificationText,
} from "./describe.js";
import { currencySymbol, formatMoney } from "./format.js";
import { getExpenseInsights } from "./insights.js";

const testGroup = {
  id: "test-group",
  memberIds: ["a", "b", "c"],
  formerMemberIds: [],
};

const testExpenses = [
  {
    id: "test-expense",
    groupId: "test-group",
    title: "Test bill",
    amount: 90,
    tax: 0,
    tip: 0,
    paidBy: "a",
    splitType: "equal",
    participants: [{ userId: "a" }, { userId: "b" }, { userId: "c" }],
  },
];

const testSettlements = [
  { id: "test-settlement", groupId: "test-group", from: "b", to: "a", amount: 30 },
];

const testActivity = [
  { id: "test-activity", groupId: "test-group", expenseId: "test-expense" },
];

const testNotifications = [
  { id: "test-notification", groupId: "test-group", expenseId: "test-expense" },
];

const sum = (rows) => Math.round(rows.reduce((total, row) => total + row.amount, 0) * 100);

test("money uses PHP only", () => {
  assert.equal(formatMoney(1234.5), "₱1,234.50");
  assert.equal(currencySymbol(), "₱");
});

test("tax and tip join the bill total", () => {
  assert.equal(getExpenseTotal({ amount: 100, tax: 12, tip: 8 }), 120);
});

test("equal shares keep every cent", () => {
  const shares = getExpenseShares({
    amount: 10,
    splitType: "equal",
    participants: [{ userId: "a" }, { userId: "b" }, { userId: "c" }],
  });
  assert.equal(sum(shares), 1000);
  assert.deepEqual(shares.map((row) => row.amount), [3.34, 3.33, 3.33]);
});

test("exact shares use typed amounts when they match", () => {
  const shares = getExpenseShares({
    amount: 350,
    splitType: "exact",
    participants: [
      { userId: "a", value: 175 },
      { userId: "b", value: 175 },
    ],
  });
  assert.deepEqual(shares.map((row) => row.amount), [175, 175]);
});

test("bad exact and percentage splits are redistributed, not dropped", () => {
  const exact = getExpenseShares({
    amount: 100,
    splitType: "exact",
    participants: [
      { userId: "a", value: 30 },
      { userId: "b", value: 30 },
    ],
  });
  assert.equal(sum(exact), 10000);

  const percentage = getExpenseShares({
    amount: 1000,
    splitType: "percentage",
    participants: [
      { userId: "a", value: 25 },
      { userId: "b", value: 25 },
      { userId: "c", value: 25 },
      { userId: "d", value: 30 },
    ],
  });
  assert.equal(sum(percentage), 100000);
});

test("share weights divide proportionally", () => {
  const shares = getExpenseShares({
    amount: 800,
    splitType: "shares",
    participants: [
      { userId: "a", value: 1 },
      { userId: "b", value: 2 },
      { userId: "c", value: 1 },
    ],
  });
  assert.deepEqual(shares.map((row) => row.amount), [200, 400, 200]);
});

test("split issues flag invalid input", () => {
  assert.equal(
    getSplitIssues({
      amount: 100,
      splitType: "percentage",
      participants: [{ userId: "a", value: 105 }],
    }).length,
    1,
  );
  assert.equal(
    getSplitIssues({
      amount: 100,
      splitType: "exact",
      participants: [{ userId: "a", value: 40 }],
    }).length,
    1,
  );
  assert.equal(
    getSplitIssues({
      amount: 100,
      splitType: "shares",
      participants: [{ userId: "a", value: 0 }],
    }).length,
    1,
  );
});

test("settlements reduce balances and simplify debt", () => {
  const balances = getGroupBalances(
    testGroup,
    testExpenses,
    testSettlements,
  );
  const transfers = getSuggestedTransfers(balances);
  assert.equal(
    Object.values(balances).reduce((total, value) => total + value, 0),
    0,
  );
  assert.ok(transfers.every((transfer) => transfer.amount > 0));
  assert.deepEqual(transfers, [{ from: "c", to: "a", amount: 30 }]);
});

test("fixtures have no dangling references or invalid splits", () => {
  const groupIds = new Set([testGroup.id]);
  const expenseIds = new Set(testExpenses.map((expense) => expense.id));
  for (const entry of [...testActivity, ...testNotifications]) {
    if (entry.groupId) assert.ok(groupIds.has(entry.groupId), entry.id);
    if (entry.expenseId) assert.ok(expenseIds.has(entry.expenseId), entry.id);
  }
  for (const expense of testExpenses) {
    assert.deepEqual(getSplitIssues(expense), [], expense.id);
  }
});

test("insights ignore expenses outside the six-month window", () => {
  const insights = getExpenseInsights(
    [
      { amount: 100, date: "2026-11-01", category: "Food", paidBy: "u1" },
      { amount: 999, date: "2025-01-01", category: "Ghost", paidBy: "u7" },
    ],
    new Date("2026-11-30T12:00:00"),
  );
  assert.deepEqual(insights.categories.map((row) => row.category), ["Food"]);
  assert.deepEqual(insights.topPayers.map((row) => row.userId), ["u1"]);
});

test("activity and notification text respects edit and remove verbs", () => {
  const ctx = {
    users: [
      { id: "u1", name: "Jhon" },
      { id: "u2", name: "Amiel" },
    ],
    groups: [],
    expenses: [{ id: "e1", title: "Bill" }],
    currentUserId: "u1",
    money: formatMoney,
  };

  assert.equal(
    getActivityText(
      {
        type: "settlement_edited",
        userId: "u2",
        from: "u1",
        to: "u2",
        amount: 300,
      },
      ctx,
    ),
    "edited a payment from Jhon of ₱300.00",
  );
  assert.match(
    getNotificationText(
      {
        type: "settlement",
        verb: "edited",
        actorId: "u1",
        from: "u1",
        to: "u2",
        amount: 300,
      },
      ctx,
    ),
    /^You edited the payment of ₱300\.00 to Amiel$/,
  );
  assert.match(
    getNotificationText(
      { type: "comment", verb: "removed", actorId: "u2", expenseId: "e1" },
      ctx,
    ),
    /removed a comment from "Bill"/,
  );
  assert.equal(
    getActivityText(
      {
        type: "settlement",
        userId: "u1",
        from: "u2",
        to: "u1",
        amount: 300,
      },
      ctx,
    ),
    "recorded ₱300.00 paid by Amiel",
  );
});
