import test from "node:test";
import assert from "node:assert/strict";
import {answerInvite,canSaveGroup} from "./groups.js";
import {trustedRequest,cookie,sessionCookies} from "./session.js";
import {validSubscription} from "./push.js";
import {imageKeys,validKey} from "./media.js";

test("write origins and cookie lifecycle",()=>{
  const app="https://spliceit-app.vercel.app";
  const post=headers=>trustedRequest({headers,method:"POST"},app);
  assert.ok(post({origin:app}));
  assert.ok(!post({origin:"https://other.example",cookie:"a=b"}));
  assert.ok(!post({"sec-fetch-site":"cross-site"}));
  assert.ok(!post({cookie:"a=b"}));
  const headers={};
  const res={setHeader:(k,v)=>headers[k]=v};
  sessionCookies(res,"access","renew");
  for(const item of headers["Set-Cookie"]) assert.match(item,/Path=\/; Secure; HttpOnly; SameSite=Lax/);
  assert.equal(cookie({headers:{cookie:"x=1; __Host-splice=access"}},"__Host-splice"),"access");
  sessionCookies(res);
  assert.ok(headers["Set-Cookie"].every(item=>item.endsWith("Max-Age=0")));
});
test("member edits preserve owner, membership and other wallet codes",()=>{
  const group={name:"test",memberIds:["a","b"],formerMemberIds:[],pendingMemberIds:[],wallets:{a:{GCash:{key:"photo"}}}};
  const check=patch=>canSaveGroup({group},{group:{...group,...patch}},"b","a");
  assert.ok(check({}));
  assert.ok(!check({wallets:{}}));
  assert.ok(!check({memberIds:["b"]}));
  assert.ok(!check({memberIds:["a","b","c"]}));
  assert.ok(!check({name:"other"}));
});
test("storage paths and HTTPS notification destinations are restricted",()=>{
  const key="11111111-1111-4111-8111-111111111111.jpg";
  assert.ok(!validKey("../"+key));
  assert.deepEqual([...imageKeys({group:{},expenses:[{receipt:{key}}],settlements:[]})],[key]);
  const valid=endpoint=>validSubscription({endpoint,keys:{auth:"a".repeat(22),p256dh:"x".repeat(87)}});
  assert.ok(valid("https://fcm.googleapis.com/example"));
  assert.ok(!valid("http://127.0.0.1"));
  assert.ok(!valid("https://unrelated.example"));
});

test("only the owner can restore a former member through a group edit", () => {
  const group = { memberIds: ["a", "b"], formerMemberIds: ["c"], pendingMemberIds: [] };
  const restore = id => ({ group: { ...group, memberIds: ["a", "b", id], formerMemberIds: [] } });
  assert.equal(canSaveGroup({ group }, restore("c"), "a", "a"), true);
  assert.equal(canSaveGroup({ group }, restore("c"), "b", "a"), false);
  assert.equal(canSaveGroup({ group }, restore("d"), "a", "a"), false);
});

test("invitation responses affect only the invited member and cannot be replayed", () => {
  const doc = {
    group: { id: "trip", memberIds: ["a"], formerMemberIds: ["b"], pendingMemberIds: ["b", "c"] },
    activity: [],
  };
  class InviteError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const respond = (id, accept) => answerInvite(doc, id, accept, InviteError);
  assert.throws(() => respond("d", true), { status: 404 });
  respond("c", false);
  assert.deepEqual(doc.group.pendingMemberIds, ["b"]);
  assert.deepEqual(doc.group.memberIds, ["a"]);
  assert.deepEqual(doc.activity, []);
  respond("b", true);
  assert.throws(() => respond("b", true), { status: 404 });
  assert.deepEqual(doc.group.pendingMemberIds, []);
  assert.deepEqual(doc.group.memberIds, ["a", "b"]);
  assert.deepEqual(doc.group.formerMemberIds, []);
  assert.deepEqual(doc.activity.map(entry => [entry.type, entry.userId]), [["member_joined", "b"]]);
});

test("maintenance skips restored images, unrelated paths and dry-run deletes", async t => {
  const { sweepMedia } = await import("./maintenance.js");
  const path = "media/trip/11111111-1111-4111-8111-111111111111.jpg";
  const candidates = [{path}, {path:"system/vapid.json"}, {path:"media/../x.jpg"}];
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => { requests.push(url); throw new Error("Unexpected storage call"); });
  const checked = [];
  const rpc = async key => {
    if (key === null) return candidates;
    checked.push(key);
    return [];
  };
  assert.deepEqual(await sweepMedia(rpc), {eligible:3, removed:0});
  assert.deepEqual(checked, []);
  assert.deepEqual(await sweepMedia(rpc,true), {eligible:3, removed:0});
  assert.deepEqual(checked,[path]);
  assert.deepEqual(requests, []);
});
