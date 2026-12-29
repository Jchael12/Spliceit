import test from "node:test";
import assert from "node:assert/strict";
import { mergeGroup } from "./merge.js";

const doc = (...expenses) => ({group:{id:"g",revision:1},expenses,activity:[],settlements:[]});
const a = {id:"a", amount:1}, b = {id:"b"}, c = {id:"c"};
test("concurrent additions and deletions survive a revision retry", () => {
  const remote = doc(a,b);
  remote.group.revision++;
  const {result,overlap} = mergeGroup(doc(a), doc(c), remote);
  assert.deepEqual(result.expenses,[b,c]);
  assert.equal(result.group.revision,2);
  assert.equal(overlap,false);
});
test("two edits to the same expense report overlap and preserve remote", () => {
  const remote = doc({...a,amount:4});
  const {result,overlap} = mergeGroup(doc(a),doc({...a,amount:3}),remote);
  assert.deepEqual(result,remote);
  assert.equal(overlap,true);
});
