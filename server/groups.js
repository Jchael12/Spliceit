import { isDeepStrictEqual as same } from "node:util";
import { randomUUID } from "node:crypto";

export function canSaveGroup(old, doc, actor, owner = actor) {
  const group = doc.group;
  if (!group.memberIds.includes(owner) || new Set(group.memberIds).size !== group.memberIds.length) return false;
  if (!old) return !Object.keys(group.wallets ?? {}).some(id=>id!==actor) && group.memberIds.length === 1 && !group.formerMemberIds.length &&
    group.pendingMemberIds.length < 50 && group.pendingMemberIds.every(id => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id));
  const before = old.group;
  const wallets = group.wallets ?? {};
  for (const id of new Set([...Object.keys(before.wallets ?? {}),...Object.keys(wallets)])) {
    if (id !== actor && !same(before.wallets?.[id],wallets[id])) return false;
  }
  if (!same(before.pendingMemberIds ?? [],group.pendingMemberIds)) return false;
  const known = new Set([...before.memberIds, ...(before.formerMemberIds ?? [])]);
  if (![...group.memberIds,...group.formerMemberIds].every(id => known.has(id))) return false;
  if (actor !== owner) {
    for (const key of ["memberIds","formerMemberIds","name","description","category","emoji","tone"]) {
      if (!same(before[key] ?? (key==="formerMemberIds" ? [] : null),group[key] ?? null)) return false;
    }
  }
  return true;
}

export function answerInvite(doc, userId, accept, ErrorType) {
  const group = doc.group;
  if (!group.pendingMemberIds.includes(userId)) throw new ErrorType(404,"Invitation no longer available");
  group.pendingMemberIds = group.pendingMemberIds.filter(id => id !== userId);
  if (accept && !group.memberIds.includes(userId)) {
    if (group.memberIds.length >= 50) throw new ErrorType(409,"Group is full");
    group.memberIds = [...group.memberIds, userId];
    group.formerMemberIds = group.formerMemberIds.filter(id => id !== userId);
    doc.activity=[{id:"a"+randomUUID(),groupId:group.id,userId,type:"member_joined",date:new Date().toISOString()},...doc.activity];
  }
  return doc;
}
