import { useState, useEffect } from "react";
import { apiRequest, getToken } from "../lib/api";
import { safeReceiptUrl } from "../lib/format";
import { Button, toast } from "@plop-ui/react";
import { useApp } from "../context/AppContext";

export async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 10000000)
    throw new Error("Choose a PNG, JPEG or WebP under 10 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  try {
    for (let size=1800;size>400;size*=0.78) {
      const ratio = Math.min(1,size/Math.max(bitmap.width,bitmap.height));
      canvas.width=bitmap.width*ratio;
      canvas.height=bitmap.height*ratio;
      ctx.fillStyle="white";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const dataUrl=canvas.toDataURL("image/jpeg",0.85);
      if (dataUrl.length < 409600) return {dataUrl,name:"image.jpg"};
    }
    throw new Error("Crop the image and try again.");
  } finally {bitmap.close();}
}
const previews = new WeakMap();
export async function storeImage(groupId,image) {
  if (!image?.dataUrl || getToken() !== "cookie" || !image.dataUrl.startsWith("data:image/jpeg;")) return image;
  const stored=await apiRequest("/media/"+groupId,{method:"POST",body:JSON.stringify({dataUrl:image.dataUrl})});
  previews.set(stored,image.dataUrl);
  return stored;
}
export function useImage(groupId,file) {
  const [loaded,setLoaded]=useState(null);
  const key=file?.key;
  useEffect(()=>{
    if (!key || !groupId || previews.has(file)) return;
    let active=true;
    apiRequest("/media/"+groupId+"/"+key).then(({dataUrl})=>{
      if(active) setLoaded({key,url:safeReceiptUrl(dataUrl)});
    }).catch(()=>{if(active) toast.error("Image unavailable. Check your connection and access.");});
    return ()=>{active=false;};
  },[groupId,key]);
  return previews.get(file) || safeReceiptUrl(file?.dataUrl) || (key && loaded?.key===key ? loaded.url : null);
}
export function Photo({groupId,file,label}) {
  const url=useImage(groupId,file);
  return url ? <a href={url} download="spliceit.jpg" className="block text-sm underline">
    <img src={url} alt={label} className="my-2 max-h-64 max-w-full rounded-lg object-contain"/>Download {label}
  </a> : null;
}
export function ImageField({label,groupId,onChange}) {
  const [busy,setBusy]=useState(false);
  async function select(e) {
    const file=e.target.files?.[0];
    e.target.value="";
    if(!file) return;
    setBusy(true);
    try {onChange(await storeImage(groupId,await compressImage(file)));}
    catch(error){toast.error(error.message);}
    finally{setBusy(false);}
  }
  return <label className="block min-w-0 text-sm font-bold">{busy ? "Uploading…" : label}
    <span className="block text-xs font-normal">Visible to all group members. Crop out private details first.</span>
    <input type="file" accept="image/png,image/jpeg,image/webp" className="mt-2 block w-full" disabled={busy} onChange={select}/>
  </label>;
}
export function WalletCodes({group}) {
  const {currentUserId,setWalletCode}=useApp();
  return <details className="my-3 rounded-xl border-2 border-ink p-3">
    <summary className="cursor-pointer font-bold">My receiving QR codes</summary>
    <div className="mt-3 grid gap-4 sm:grid-cols-2">
    {["GCash","Maya"].map(method=>{
      const file=group.wallets?.[currentUserId]?.[method];
      const update=value=>setWalletCode(group.id,method,value);
      return <div key={method}>
        <ImageField groupId={group.id} label={method+" QR"} onChange={update}/>
        {file && <><Photo groupId={group.id} label={method+" QR"} file={file}/>
          <Button size="sm" onClick={()=>update(null)}>Remove QR</Button></>}
      </div>;
    })}
    </div>
  </details>;
}
export function WalletEvidence({group,to,method,amount,proof,setProof}) {
  useEffect(()=>setProof(null),[group?.id,to,method]);
  const qr=group?.wallets?.[to]?.[method];
  return <div className="grid gap-3 rounded-xl border-2 border-dashed p-3">
    {qr ? <Photo groupId={group.id} file={qr} label={method+" QR"}/> : <p>No {method} QR shared. Ask the recipient for their details.</p>}
    <p className="text-sm">Verify the recipient and amount in {method} before sending.</p>
    <Button type="button" size="sm" onClick={async()=>{
      try {await navigator.clipboard.writeText(Number(amount).toFixed(2));toast.success("Amount copied");}
      catch {toast.error("Clipboard unavailable");}
    }} disabled={!(Number(amount)>0)}>Copy amount</Button>
    <ImageField label="Transfer proof (optional)" groupId={group?.id} onChange={setProof}/>
    {proof && <><Photo groupId={group.id} file={proof} label="transfer proof"/>
      <Button type="button" size="sm" onClick={()=>setProof(null)}>Remove proof</Button></>}
  </div>;
}
