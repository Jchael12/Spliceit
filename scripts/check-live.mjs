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
