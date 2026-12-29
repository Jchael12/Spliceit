import * as webPush from "web-push";
import { object } from "./media.js";

async function keys() {
  const path = "system/vapid.json";
  let response = await object(path);
  if (!response.ok) {
    await object(path,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(webPush.generateVAPIDKeys())});
    response = await object(path);
  }
  if (!response.ok) throw new Error("Push unavailable");
  return response.json();
}
export async function publicKey() { return (await keys()).publicKey; }

export function validSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname) &&
      value.endpoint.length < 2048 && /^[\w-]{87}$/.test(value.keys.p256dh) &&
      /^[\w-]{22}$/.test(value.keys.auth);
  } catch { return false; }
}
const pathFor = id => "push/"+id+".json";
export async function subscribe(id,value) {
  const res = await object(pathFor(id),{method:"POST",headers:{"Content-Type":"application/json","x-upsert":"true"},
    body:JSON.stringify({endpoint:value.endpoint,keys:{auth:value.keys.auth,p256dh:value.keys.p256dh}})});
  if(!res.ok) throw new Error("Subscription unavailable");
}
export async function unsubscribe(id) {
  await object(pathFor(id),{method:"DELETE"});
}
export async function pushReminder(id) {
  const res=await object(pathFor(id));
  if(!res.ok) return;
  const subscription=await res.json();
  if(!validSubscription(subscription)) return;
  try {
    await webPush.sendNotification(subscription,JSON.stringify({type:"reminder"}),{
      vapidDetails:{subject:"mailto:jhonmichaelabbas0712@gmail.com",...await keys()},
      TTL:3600,timeout:3000,
    });
  } catch(error) {
    if([404,410].includes(error.statusCode)) await unsubscribe(id);
  }
}
