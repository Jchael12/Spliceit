import test from "node:test";
import assert from "node:assert/strict";
import { validWalletChanges } from "./wallet.js";

const doc = (...settlements) => ({group:{id:"g", memberIds:["a","b","c"]}, settlements});
for (const method of ["GCash","Maya"]) {
  test(method + " review is restricted to the parties and immutable", () => {
    const payment = {id:"s", groupId:"g", from:"a", to:"b", method, amount:12, review:"pending"};
    const pending = doc(payment);
    assert.ok(validWalletChanges(doc(), pending, "a"));
    assert.ok(!validWalletChanges(doc(), pending, "b"));
    for (const [review, actor] of [["cancelled","a"],["confirmed","b"],["disputed","b"]]) {
      const next = doc({...payment,review});
      assert.ok(!validWalletChanges(doc(),next,actor));
      for (const who of ["a","b","c"]) {
        assert.equal(validWalletChanges(pending,next,who),who===actor);
      }
      assert.ok(!validWalletChanges(pending,doc({...payment,review,amount:14}),actor));
      assert.ok(!validWalletChanges(next,pending,actor));
      assert.ok(!validWalletChanges(next,doc(),actor));
    }
    assert.ok(!validWalletChanges(pending,doc(payment,payment),"a"));
  });
}
