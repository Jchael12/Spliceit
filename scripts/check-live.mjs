import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { stream, publish } from "../server/live.js";

const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Supabase configuration required");
const id = randomUUID();
const sink = new EventEmitter();
sink.writeHead = () => {};
sink.end = () => sink.emit("close");
let received = 0;
sink.write = chunk => {
  if (!chunk.startsWith("data:")) return;
  if (++received === 1) {
    console.log("Subscribed");
    void publish([{group:{memberIds:[id]}}], url, key);
  } else sink.end();
};
const timeout = setTimeout(sink.end, 12000);
await stream(sink,id,url,key);
clearTimeout(timeout);
if (received < 2) throw new Error("Missing realtime signal");
console.log("Received broadcast");

// Verify the deployed API bundle can load, including server-only dependencies.
await import("../api/index.js");
const {object}=await import("../server/media.js");
const probe="checks/"+id+".txt";
const written=await object(probe,{method:"POST",headers:{"Content-Type":"text/plain"},body:id});
if (!written.ok) throw new Error("Storage write rejected: "+written.status);
try {
  if(await (await object(probe)).text()!==id) throw new Error("Storage read failed");
} finally {
  const deleted=await object(probe,{method:"DELETE"});
  if(!deleted.ok || (await object(probe)).ok) throw new Error("Storage deletion failed");
}
console.log("Private storage round trip passed");
const invites=await fetch(url+"/rest/v1/groups?deleted_at=is.null&select=id,name:data->group->>name&data->group->pendingMemberIds=cs."+encodeURIComponent(JSON.stringify([id]))+"&limit=1",
  {headers:{apikey:key,Authorization:"Bearer "+key}});
if(!invites.ok) throw new Error("Invitation query failed: "+invites.status);
console.log("Invitation query passed");

const { createHash } = await import("node:crypto");
const p_bucket = createHash("sha256").update(id).digest("hex");
for (const expected of [true, false]) {
  const result = await fetch(url+"/rest/v1/rpc/spliceit_take", {
    method: "POST",
    headers: {apikey:key, Authorization:"Bearer "+key, "Content-Type":"application/json"},
    body: JSON.stringify({p_bucket, p_limit:1, p_seconds:60}),
  });
  if (!result.ok || await result.json() !== expected) throw new Error("Shared limit check failed: "+result.status);
}
console.log("Shared limit check passed");
