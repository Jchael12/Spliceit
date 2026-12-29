import { createHmac } from "node:crypto";
import { RealtimeClient } from "@supabase/realtime-js";

const listeners = new Map();
const topic = (id, key) => createHmac("sha256", key).update("groups:" + id).digest("hex");

// Only send invalidations. Every refresh rechecks membership via GET /groups.
export async function publish(docs, url, key) {
  const ids = new Set(docs.flatMap(doc => [
    ...doc.group.memberIds, ...(doc.group.formerMemberIds ?? []),
  ]));
  if (!url) {
    for (const id of ids) for (const notify of listeners.get(id) ?? []) notify();
    return;
  }
  if (!ids.size) return;
  try {
    const response = await fetch(url + "/realtime/v1/api/broadcast", {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json",
        ...(key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {}) },
      body: JSON.stringify({ messages: [...ids].map(id => ({
        topic: topic(id, key), event: "changed", payload: {},
      })) }),
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) console.warn("Broadcast unavailable", response.status);
  } catch {
    console.warn("Broadcast unavailable, relying on periodic refresh");
  }
}

export async function stream(res, id, url, key) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");
  const notify = () => {
    if (!res.destroyed && !res.writableEnded) res.write("data: changed\n\n");
  };
  let client;
  const local = listeners.get(id) ?? new Set();
  const timer = setTimeout(() => res.end(), 45000);
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
  try {
    const closed = new Promise(resolve => res.once("close", resolve));
    if (url) {
      client = new RealtimeClient(url.replace(/^https/, "wss") + "/realtime/v1", {
        params: { apikey: key },
      });
      client.channel(topic(id, key)).on("broadcast", { event: "changed" }, notify)
        .subscribe(status => {
          if (status === "SUBSCRIBED") notify();
        });
    } else {
      listeners.set(id, local);
      local.add(notify);
    }
    await closed;
  } finally {
    clearTimeout(timer);
    clearInterval(heartbeat);
    local.delete(notify);
    if (!local.size) listeners.delete(id);
    await client?.disconnect();
  }
}
