import { round2, toCents } from "./format.js";

/** Base bill plus tax and tip. Every money total uses this number. */
export function getExpenseTotal(expense) {
  if (!expense) return 0;
  const base = Number(expense.amount) || 0;
  const tax = Number(expense.tax) || 0;
  const tip = Number(expense.tip) || 0;
  return round2(base + tax + tip);
}

/** Active and former members. Former members keep historical balances. */
export function getGroupMemberIds(group) {
  if (!group) return [];
  return Array.from(
    new Set([...(group.memberIds ?? []), ...(group.formerMemberIds ?? [])]),
  );
}

/**
 * Largest-remainder allocation. Always returns shares that add up to totalCents.
 * Weights are relative; zero and invalid weights get no share.
 */
export function distributeCents(totalCents, weights) {
  const cents = Math.max(0, Math.round(totalCents));
  const safeWeights = weights.map((weight) => {
    const value = Number(weight);
    return Number.isFinite(value) && value > 0 ? value : 0;
  });
  const weightTotal = safeWeights.reduce((sum, weight) => sum + weight, 0);
  if (!cents || weightTotal <= 0) return safeWeights.map(() => 0);

  const exact = safeWeights.map((weight) => (cents * weight) / weightTotal);
  const shares = exact.map((value) => Math.floor(value));
  let remainder = cents - shares.reduce((sum, value) => sum + value, 0);

  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let cursor = 0; remainder > 0 && order.length; cursor += 1) {
    shares[order[cursor % order.length].index] += 1;
    remainder -= 1;
  }

  return shares.map((value) => value / 100);
}

function equalAmounts(totalCents, count) {
  if (!count || totalCents <= 0) return [];
  const base = Math.floor(totalCents / count);
  let remainder = totalCents - base * count;
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return (base + extra) / 100;
  });
}

/**
 * Turn participant rows into shares. Bad exact/percentage/share inputs are
 * redistributed proportionally so balances never silently lose money.
 */
export function getExpenseShares(expense) {
  if (!expense) return [];
  const participants = expense.participants ?? [];
  if (!participants.length) return [];

  const totalCents = toCents(getExpenseTotal(expense));
  if (totalCents <= 0) return participants.map((row) => ({ ...row, amount: 0 }));

  if (expense.splitType === "equal") {
    const amounts = equalAmounts(totalCents, participants.length);
    return participants.map((row, index) => ({ ...row, amount: amounts[index] }));
  }

  const weights = participants.map((row) => Number(row.value));
  const weightTotal = weights.reduce(
    (sum, weight) => sum + (Number.isFinite(weight) && weight > 0 ? weight : 0),
    0,
  );
  if (weightTotal <= 0) {
    const amounts = equalAmounts(totalCents, participants.length);
    return participants.map((row, index) => ({ ...row, amount: amounts[index] }));
  }

  if (expense.splitType === "exact") {
    const assignedCents = weights.reduce(
      (sum, weight) => sum + toCents(Number.isFinite(weight) ? weight : 0),
      0,
    );
    if (assignedCents === totalCents) {
      return participants.map((row, index) => ({
        ...row,
        amount: round2(weights[index]),
      }));
    }
  }

  const amounts = distributeCents(totalCents, weights);
  return participants.map((row, index) => ({ ...row, amount: amounts[index] }));
}

/** Input problems worth showing before an expense is saved. */
export function getSplitIssues(expense) {
  const issues = [];
  const participants = expense.participants ?? [];
  if (!participants.length) issues.push("Include at least one person.");

  const totalCents = toCents(getExpenseTotal(expense));
  if (expense.splitType === "exact") {
    const assignedCents = participants.reduce(
      (sum, row) => sum + toCents(Number(row.value) || 0),
      0,
    );
    if (assignedCents !== totalCents) {
      issues.push("Exact amounts must equal the bill total.");
    }
  }
  if (expense.splitType === "percentage") {
    const percent = round2(
      participants.reduce((sum, row) => sum + (Number(row.value) || 0), 0),
    );
    if (Math.abs(percent - 100) > 0.02) {
      issues.push("Percentages must add up to 100%.");
    }
  }
  if (expense.splitType === "shares") {
    const positive = participants.some((row) => (Number(row.value) || 0) > 0);
    if (!positive) issues.push("Give at least one person a share weight.");
  }
  return issues;
}

/** Net position per member. Positive = owed money, negative = owes money. */
export function getGroupBalances(group, expenses, settlements) {
  const balances = Object.fromEntries(
    getGroupMemberIds(group).map((memberId) => [memberId, 0]),
  );

  if (!group) return balances;

  for (const expense of expenses) {
    if (expense.groupId !== group.id) continue;
    if (balances[expense.paidBy] === undefined) balances[expense.paidBy] = 0;
    balances[expense.paidBy] += getExpenseTotal(expense);

    for (const share of getExpenseShares(expense)) {
      if (balances[share.userId] === undefined) balances[share.userId] = 0;
      balances[share.userId] -= share.amount;
    }
  }

  for (const settlement of settlements) {
    if (settlement.groupId !== group.id) continue;
    if (balances[settlement.from] === undefined) balances[settlement.from] = 0;
    if (balances[settlement.to] === undefined) balances[settlement.to] = 0;
    balances[settlement.from] += settlement.amount;
    balances[settlement.to] -= settlement.amount;
  }

  for (const id of Object.keys(balances)) {
    balances[id] = round2(balances[id]);
  }

  return balances;
}

/** Turn net balances into the smallest sensible list of payments. */
export function getSuggestedTransfers(balances) {
  const creditors = [];
  const debtors = [];

  for (const [userId, raw] of Object.entries(balances)) {
    const amount = round2(raw);
    if (amount > 0.004) creditors.push({ userId, amount });
    if (amount < -0.004) debtors.push({ userId, amount: -amount });
  }

  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  const transfers = [];
  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const amount = round2(Math.min(debtor.amount, creditor.amount));

    if (amount > 0.004) {
      transfers.push({ from: debtor.userId, to: creditor.userId, amount });
    }

    debtor.amount = round2(debtor.amount - amount);
    creditor.amount = round2(creditor.amount - amount);

    if (debtor.amount <= 0.004) debtorIndex += 1;
    if (creditor.amount <= 0.004) creditorIndex += 1;
  }

  return transfers;
}

export function getGroupTotal(groupId, expenses) {
  return round2(
    expenses
      .filter((expense) => expense.groupId === groupId)
      .reduce((sum, expense) => sum + getExpenseTotal(expense), 0),
  );
}

export function getUserGroupSummary(groups, expenses, settlements, userId) {
  const perGroup = groups.map((group) => {
    const balances = getGroupBalances(group, expenses, settlements);
    return {
      groupId: group.id,
      balance: round2(balances[userId] ?? 0),
      total: getGroupTotal(group.id, expenses),
    };
  });

  const total = round2(perGroup.reduce((sum, row) => sum + row.balance, 0));
  const owed = round2(
    perGroup.reduce((sum, row) => sum + Math.max(row.balance, 0), 0),
  );
  const owe = round2(
    perGroup.reduce((sum, row) => sum + Math.max(-row.balance, 0), 0),
  );

  return { perGroup, total, owed, owe };
}

export function getMemberName(users, userId) {
  return users.find((user) => user.id === userId)?.name ?? "Unknown member";
}
