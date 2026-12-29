import { randomUUID } from "node:crypto";
const bucket = "spliceit-private-v1";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const base = process.env.SUPABASE_URL?.replace(/\/$/,"") + "/storage/v1";
async function storage(path,options={}) {
  return fetch(base + path,{...options,signal:AbortSignal.timeout(7000),headers:{
    apikey:key,...(key.startsWith("eyJ") ? {Authorization:"Bearer "+key} : {}),
    ...options.headers,
  }});
}
let ready;
async function ensureBucket() {
  const path = "/bucket/" + bucket;
  let res = await storage(path);
  if (!res.ok) {
    await storage("/bucket",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:410000})});
    res = await storage(path);
  }
  if (!res.ok || (await res.json()).public !== false) throw new Error("Private storage unavailable");
}
export async function object(path,options) {
  ready ??= ensureBucket().catch(error => {ready=null;throw error;});
  await ready;
  return storage("/object/"+bucket+"/"+path, options);
}
export const validKey = key => typeof key === "string" && /^[a-f0-9-]{36}\.jpg$/.test(key);
export function imageKeys(doc) {
  return new Set([...doc.expenses.map(e=>e.receipt?.key),...doc.settlements.map(s=>s.proof?.key),
    ...Object.values(doc.group.wallets ?? {}).flatMap(pair=>Object.values(pair ?? {}).map(file=>file?.key))].filter(validKey));
}
export async function upload(groupId,value) {
  if (typeof value !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value)) return null;
  const data = Buffer.from(value.split(",")[1],"base64");
  if (data.length > 307200 || data[0]!==255 || data[1]!==216 || data[2]!==255) return null;
  const key = randomUUID()+".jpg";
  const res = await object("media/"+groupId+"/"+key,{method:"POST",headers:{"Content-Type":"image/jpeg"},body:data});
  if (!res.ok) throw new Error("Image upload failed");
  return {key};
}
