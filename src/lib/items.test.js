import test from "node:test";
import assert from "node:assert/strict";
import {scanRows,itemSplit} from "./items.js";
import {csv} from "./export.js";
test("scan excludes totals and cash and allocates every centavo",()=>{
  const ids=["a","b"];
  const rows=scanRows("Rice 1,001.01\nTea 3.00\nSubtotal 1004.01\nCASH 1100.00\nTotal 1004.01",ids);
  assert.equal(rows.length,2);
  rows[1].ids=["b"];
  assert.deepEqual(itemSplit(rows,ids),{amount:1004.01,values:{a:"500.51",b:"503.50"}});
  for(const price of ["-1","1.234","0","NaN"]) assert.throws(()=>itemSplit([{name:"X",price,ids}],ids));
});
test("spreadsheet export quotes cells and treats formula prefixes as text",()=>{
  assert.equal(csv([["=4+5",'a"b',"-1","a,b"]]),'\ufeff"\'=4+5","a""b","\'-1","a,b"');
});
