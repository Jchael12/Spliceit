import { getExpenseTotal, getGroupBalances } from "./balances.js";
import { round2, toDate } from "./format.js";

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Six-month spend, category split and top payers from visible expenses. */
export function getExpenseInsights(expenses, now = new Date()) {
  const monthly = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    monthly.push({
      key: `${date.getFullYear()}-${date.getMonth()}`,
      label: MONTH_LABELS[date.getMonth()],
      year: date.getFullYear(),
      total: 0,
    });
  }
  const monthMap = new Map(monthly.map((row) => [row.key, row]));

  const categoryMap = new Map();
  const payerMap = new Map();

  for (const expense of expenses) {
    const date = toDate(expense.date);
    if (!date || Number.isNaN(date.getTime())) continue;
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    if (!monthMap.has(key)) continue;

    const total = getExpenseTotal(expense);
    monthMap.get(key).total = round2(monthMap.get(key).total + total);

    const category = expense.category || "Other";
    categoryMap.set(category, round2((categoryMap.get(category) ?? 0) + total));

    const payer = payerMap.get(expense.paidBy) ?? { total: 0, count: 0 };
    payer.total = round2(payer.total + total);
    payer.count += 1;
    payerMap.set(expense.paidBy, payer);
  }

  const categories = Array.from(categoryMap, ([category, total]) => ({
    category,
    total,
  })).sort((a, b) => b.total - a.total);

  const topPayers = Array.from(payerMap, ([userId, row]) => ({
    userId,
    ...row,
  })).sort((a, b) => b.total - a.total);

  return { monthly, categories, topPayers };
}

/** Open group balances with the age of the oldest expense behind them. */
export function getAgingDebts(groups, expenses, settlements, userId, now = new Date()) {
  return groups
    .map((group) => {
      const balances = getGroupBalances(group, expenses, settlements);
      const balance = round2(balances[userId] ?? 0);
      if (Math.abs(balance) < 0.005) return null;

      const dates = expenses
        .filter((expense) => expense.groupId === group.id)
        .map((expense) => toDate(expense.date))
        .filter((date) => date && !Number.isNaN(date.getTime()));
      if (!dates.length) return null;

      const oldest = new Date(Math.min(...dates.map((date) => date.getTime())));
      const daysOpen = Math.max(
        0,
        Math.floor((now.getTime() - oldest.getTime()) / 86400000),
      );
      return {
        groupId: group.id,
        groupName: group.name,
        emoji: group.emoji,
        balance,
        daysOpen,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.daysOpen - a.daysOpen);
}
