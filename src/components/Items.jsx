import { useState } from "react";
import {Button,toast} from "@plop-ui/react";
import {itemSplit,scanRows} from "../lib/items";

export default function Items({members,receipt,rows,setRows,apply}) {
  const [busy,setBusy]=useState(false);
  const ids=members.map(m=>m.id);
  function patch(i,values) {
    setRows(rows.map((row,n)=>n===i ? {...row,...values} : row));
  }
  async function scan() {
    setBusy(true);
    let worker;
    try {
      const {createWorker}=await import("tesseract.js");
      worker=await createWorker("eng",1,{workerPath:"/ocr/worker.min.js",workerBlobURL:false,
        corePath:"/ocr/tesseract-core-lstm.wasm.js",langPath:"/ocr",cacheMethod:"none"});
      const {data}=await worker.recognize(receipt);
      const found=scanRows(data.text,ids);
      if(!found.length) throw new Error();
      setRows([...rows,...found].slice(0,80));
      toast.success("Review the items and prices before applying.");
    } catch {
      toast.error("Could not read items. Try a clearer receipt or enter items by hand.");
    } finally {setBusy(false);await worker?.terminate();}
  }
  return <details className="my-3 rounded-xl border-2 border-dashed p-3">
    <summary className="cursor-pointer font-bold">Split by item or scan a receipt</summary>
    <p className="my-2 text-sm">Scanning runs on this device. Check every price, including taxes and discounts. Applying replaces the total and exact split.</p>
    {receipt && <Button type="button" disabled={busy} onClick={scan}>{busy?"Scanning…":"Scan receipt"}</Button>}
    {rows.map((row,i)=><div key={i} className="my-2 grid gap-2 border-b py-2">
      <input aria-label={"Item "+(i+1)} className="rounded border p-2" value={row.name} maxLength={80} placeholder="Item name" onChange={e=>patch(i,{name:e.target.value})}/>
      <input aria-label={"Price "+(i+1)} className="rounded border p-2" value={row.price} inputMode="decimal" placeholder="Price in PHP" onChange={e=>patch(i,{price:e.target.value})}/>
      <div className="flex flex-wrap gap-3">{members.map(m=><label key={m.id}>
        <input type="checkbox" checked={row.ids.includes(m.id)} onChange={e=>patch(i,{ids:e.target.checked?[...row.ids,m.id]:row.ids.filter(id=>id!==m.id)})}/> {m.name}
      </label>)}</div>
      <button type="button" className="text-sm underline" onClick={()=>setRows(rows.filter((_,n)=>n!==i))}>Remove item</button>
    </div>)}
    <div className="mt-3 flex flex-wrap gap-2">
      <Button type="button" disabled={rows.length>=80 || busy} onClick={()=>setRows([...rows,{name:"",price:"",ids}])}>Add item</Button>
      {!!rows.length && <Button type="button" variant="mint" onClick={()=>{
        try {apply(itemSplit(rows,ids));toast.success("Item split applied");}catch(error){toast.error(error.message);}
      }}>Apply items</Button>}
    </div>
  </details>;
}
