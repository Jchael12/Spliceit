import { isDeepStrictEqual } from "node:util";

const wallet = (item) => ["GCash", "Maya"].includes(item.method);

// Both backends accept full snapshots. Compare against the persisted revision
// so a client cannot approve its own transfer or rewrite a reviewed amount.
export function validWalletChanges(previous, doc, actor) {
  const old = new Map((previous?.settlements ?? []).map(s => [s.id, s]));
  const seen = new Set();
  for (const item of doc.settlements) {
    if (!item?.id || seen.has(item.id)) return false;
    seen.add(item.id);
    const before = old.get(item.id);
    if (isDeepStrictEqual(before, item)) continue;
    if (before?.review) {
      if (before.review !== "pending" ||
          !isDeepStrictEqual({ ...before, review: item.review }, item)) return false;
      if (item.review === "cancelled" ? actor !== before.from :
          actor !== before.to || !["confirmed", "disputed"].includes(item.review)) return false;
    } else if (wallet(item) || item.review) {
      if (before || !wallet(item) || item.review !== "pending" ||
          item.from !== actor || item.to === actor ||
          !previous?.group.memberIds.includes(item.to) ||
          item.groupId !== doc.group.id || !Number.isFinite(item.amount) ||
          item.amount <= 0) return false;
    }
  }
  return [...old.values()].every(s => !s.review || seen.has(s.id));
}
