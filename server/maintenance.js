import { object } from "./media.js";

export async function sweepMedia(rpc, apply = false) {
  const candidates = await rpc(null);
  let removed = 0;
  if (apply) {
    for (const { path } of candidates) {
      if (!/^media\/[a-zA-Z0-9_-]{1,64}\/[a-f0-9-]{36}\.jpg$/.test(path)) continue;
      const fresh = await rpc(path);
      if (fresh.length !== 1 || fresh[0].path !== path) continue;
      const response = await object(path, { method: "DELETE" });
      if (!response.ok) throw new Error("Storage cleanup failed");
      removed++;
    }
  }
  return { eligible: candidates.length, removed };
}
