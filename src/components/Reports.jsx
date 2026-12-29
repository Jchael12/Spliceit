import { useState } from "react";
import {createPortal} from "react-dom";
import { Button } from "@plop-ui/react";
import { useApp } from "../context/AppContext";
import { csv,download } from "../lib/export";
import {getExpenseTotal} from "../lib/balances";

export function Reports({group}) {
  const {expenses,settlements,getUser,money}=useApp();
  const [month,setMonth]=useState("");
  const matches=row=>row.groupId===group.id && (!month || row.date?.startsWith(month));
  const bills=expenses.filter(matches);
  const total=money(bills.reduce((sum,row)=>sum+getExpenseTotal(row),0));
  const person=id=>getUser(id)?.name || "Former member";
  const rows=[
    ...bills.map(e=>[e.date,e.title,person(e.paidBy),e.category,getExpenseTotal(e).toFixed(2)]),
    ...settlements.filter(matches).map(s=>[s.date,"Settlement",person(s.from),"To "+person(s.to),Number(s.amount).toFixed(2)]),
  ].sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
  rows.unshift(["Date","Entry","Paid by","Category or recipient","PHP"]);
  return <details className="my-3 rounded-xl border-2 border-ink p-3">
    <summary className="cursor-pointer font-bold">Monthly report and exports</summary>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <label>Month <input className="rounded-lg border p-2" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      <button type="button" className="underline" onClick={()=>setMonth("")}>All dates</button>
      <strong>{bills.length} expenses · {total}</strong>
      <Button size="sm" onClick={()=>download("spliceit-report.csv",csv(rows),"text/csv;charset=utf-8")}>Download CSV</Button>
      <Button size="sm" onClick={()=>window.print()}>Print or save PDF</Button>
    </div>
    <p className="mt-2 text-sm">Includes recorded settlements separately. Keep exported member data private.</p>
    {createPortal(<section className="splice-report">
      <h1>{group.name} · {month || "All dates"}</h1>
      <p>Spliceit · Total expenses {total}</p>
      <table><tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,n)=><td key={n}>{v}</td>)}</tr>)}</tbody></table>
    </section>,document.body)}
  </details>;
}

export function DataControls() {
  const {profile,groupsForUser,expenses,settlements,walletPayments,notifications,paymentIntents,activity}=useApp();
  function exportData() {
    if(!window.confirm("This file contains personal and group records. Store it privately. Continue?")) return;
    const data={exportedAt:new Date().toISOString(),profile,
      groups:groupsForUser.map(({joinCode,wallets,pendingMemberIds,...group})=>group),
      expenses:expenses.map(({receipt,...expense})=>expense),
      settlements:[...settlements,...walletPayments.filter(s=>s.review!=="confirmed")].map(({proof,...row})=>row),
      notifications,paymentIntents,activity};
    download("spliceit-records.json",JSON.stringify(data,null,2),"application/json");
  }
  return <section className="my-5 rounded-xl border-2 border-ink p-4">
    <h2 className="font-bold">Your records</h2>
    <p className="my-2 text-sm">Save a JSON copy of your current profile, group records, payments and activity. Images and join codes are excluded. Download images separately from their entries.</p>
    <div className="flex flex-wrap items-center gap-4">
      <Button size="sm" onClick={exportData}>Download my records</Button>
      <a className="underline" href="/data">Data choices</a>
      <a className="underline" href="/credits">Credits &amp; licenses</a>
    </div>
  </section>;
}
