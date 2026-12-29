const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Start from the latest server revision. Replay only independent local edits.
export function mergeGroup(base, local, remote) {
  const result = { ...remote, group: { ...remote.group } };
  let overlap = false;
  const choose = (before, mine, theirs) => {
    if (equal(before, mine) || equal(mine, theirs)) return theirs;
    if (equal(before, theirs)) return mine;
    overlap = true;
    return theirs;
  };
  if (base) {
    for (const key of Object.keys(local.group)) {
      if (["revision", "createdBy", "joinCode"].includes(key)) continue;
      if (key==="wallets") {
        const merged={...remote.group.wallets};
        for(const id of Object.keys(local.group.wallets ?? {})) {
          merged[id]=choose(base.group.wallets?.[id],local.group.wallets[id],remote.group.wallets?.[id]);
        }
        result.group.wallets=merged;
        continue;
      }
      result.group[key] = choose(base.group[key], local.group[key], remote.group[key]);
    }
  }
  for (const key of ["expenses", "settlements", "activity"]) {
    const index = rows => new Map(rows.map(row => [row.id, row]));
    const old = index(base?.[key] ?? []);
    const mine = index(local[key]);
    const theirs = index(remote[key]);
    const ids = new Set([...theirs.keys(), ...mine.keys()]);
    result[key] = [...ids].map(id =>
      choose(old.get(id), mine.get(id), theirs.get(id))).filter(Boolean);
  }
  return { result, overlap };
}
