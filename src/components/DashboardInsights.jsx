import { useMemo } from "react";
import { BarChart3, Clock3, PieChart, Users } from "lucide-react";
import { Heading, Sheet, Tag } from "@plop-ui/react";
import { getAgingDebts, getExpenseInsights } from "../lib/insights";

function InsightSheet({ icon, title, children, tape = "mustard" }) {
  return (
    <Sheet tape={tape} className="sheet-compact h-full">
      <div className="flex items-center gap-2">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center border-2 border-ink bg-[var(--plop-paper)] paper-ink"
          style={{ borderRadius: "10px 8px 11px 7px" }}
          aria-hidden="true"
        >
          {icon}
        </span>
        <Heading level={3} scribble={false} writeOn={false}>
          {title}
        </Heading>
      </div>
      <div className="mt-4">{children}</div>
    </Sheet>
  );
}

function MeterRow({ label, value, max, money, hint }) {
  const width = max > 0 ? Math.max((value / max) * 100, value > 0 ? 6 : 0) : 0;
  return (
    <li className="grid gap-1">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="paper-ink min-w-0 truncate font-bold">{label}</span>
        <span className="paper-soft shrink-0">
          {money(value)}
          {hint ? ` · ${hint}` : ""}
        </span>
      </div>
      <div className="h-3 border-2 border-ink bg-[var(--plop-paper)] p-[1px]">
        <div
          className="h-full bg-[var(--plop-mint)]"
          style={{ width: `${width}%` }}
          aria-hidden="true"
        />
      </div>
    </li>
  );
}

export default function DashboardInsights({
  expenses,
  groups,
  settlements,
  userId,
  money,
  getUser,
}) {
  const insights = useMemo(() => getExpenseInsights(expenses), [expenses]);
  const agingDebts = useMemo(
    () => getAgingDebts(groups, expenses, settlements, userId),
    [expenses, groups, settlements, userId],
  );

  const monthMax = Math.max(...insights.monthly.map((row) => row.total), 0);
  const categoryMax = Math.max(...insights.categories.map((row) => row.total), 0);
  const payerMax = Math.max(...insights.topPayers.map((row) => row.total), 0);

  return (
    <section aria-labelledby="dashboard-insights">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="soft text-[11px] font-bold uppercase tracking-[0.16em]">
            Spending patterns
          </p>
          <Heading level={2} className="mt-1" scribble={false} writeOn={false}>
            Insights
          </Heading>
        </div>
        <Tag tone="periwinkle" tilt={1}>
          Last 6 months
        </Tag>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <InsightSheet icon={<BarChart3 size={16} />} title="Spend by month">
          {monthMax > 0 ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {insights.monthly.map((row) => (
                <MeterRow
                  key={row.key}
                  label={row.label}
                  value={row.total}
                  max={monthMax}
                  money={money}
                />
              ))}
            </ul>
          ) : (
            <p className="paper-soft m-0 text-sm">No spend in the last six months.</p>
          )}
        </InsightSheet>

        <InsightSheet icon={<PieChart size={16} />} title="Categories" tape="periwinkle">
          {insights.categories.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {insights.categories.slice(0, 5).map((row) => (
                <MeterRow
                  key={row.category}
                  label={row.category}
                  value={row.total}
                  max={categoryMax}
                  money={money}
                />
              ))}
            </ul>
          ) : (
            <p className="paper-soft m-0 text-sm">No category data yet.</p>
          )}
        </InsightSheet>

        <InsightSheet icon={<Users size={16} />} title="Top payers" tape="mint">
          {insights.topPayers.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {insights.topPayers.slice(0, 5).map((row) => {
                const user = getUser(row.userId);
                return (
                  <MeterRow
                    key={row.userId}
                    label={user?.name || "Unknown member"}
                    value={row.total}
                    max={payerMax}
                    money={money}
                    hint={`${row.count} bill${row.count === 1 ? "" : "s"}`}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="paper-soft m-0 text-sm">No payer data yet.</p>
          )}
        </InsightSheet>

        <InsightSheet icon={<Clock3 size={16} />} title="Aging debts" tape="tomato">
          {agingDebts.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {agingDebts.map((debt) => (
                <li
                  key={debt.groupId}
                  className="flex items-start justify-between gap-2 border-b-2 border-dashed border-[var(--plop-periwinkle)] pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="paper-ink m-0 truncate text-[13px] font-bold">
                      {debt.emoji} {debt.groupName}
                    </p>
                    <p className="paper-soft m-0 text-[11px]">
                      {debt.daysOpen} day{debt.daysOpen === 1 ? "" : "s"} open
                    </p>
                  </div>
                  <Tag tone={debt.balance > 0 ? "mint" : "tomato"} tilt={0}>
                    {money(debt.balance, { showSign: true })}
                  </Tag>
                </li>
              ))}
            </ul>
          ) : (
            <p className="paper-soft m-0 text-sm">No open balances aging right now.</p>
          )}
        </InsightSheet>
      </div>
    </section>
  );
}
