import {distributeCents} from "./balances.js";

export function scanRows(text,ids) {
  return text.split(/\r?\n/).flatMap(line => {
    const match=line.trim().match(/^(.+?)\s+[₱P$]?\s*(\d[\d,]*\.\d{2})$/);
    if(!match || /\b(sub\s*total|total|cash|change|paid|balance|tendered|amount due)\b/i.test(match[1])) return [];
    return [{name:match[1].slice(0,80),price:match[2].replaceAll(",",""),ids}];
  }).slice(0,80);
}

export function itemSplit(items,allowed) {
  const totals=new Map();
  let amount=0;
  for(const {name,price,ids} of items) {
    const cents=Math.round(Number(price)*100);
    if(!name.trim() || !/^\d+(\.\d{1,2})?$/.test(price) || cents<=0 || !Number.isSafeInteger(cents) ||
        !ids.length || ids.some(id=>!allowed.includes(id)) || new Set(ids).size!==ids.length)
      throw new Error("Give each item a name, positive price and at least one person.");
    amount+=cents;
    const shares=distributeCents(cents,ids.map(()=>1));
    ids.forEach((id,i)=>totals.set(id,(totals.get(id)||0)+Math.round(shares[i]*100)));
  }
  return {amount:amount/100,values:Object.fromEntries([...totals].map(([id,v])=>[id,(v/100).toFixed(2)]))};
}
