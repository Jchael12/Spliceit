import { Photo } from "./Media";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button, toast } from "@plop-ui/react";
import Modal from "./ui/Modal";
import { useApp } from "../context/AppContext";

export function Invite({ code }) {
  const [open, setOpen] = useState(false);
  const url = new URL("/groups", location.origin);
  url.searchParams.set("join", code);
  const link = url.href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Invite link copied");
    } catch {
      toast.error("Select the link below and copy it manually.");
    }
  }
  return <>
    <Button size="sm" variant="mint" onClick={() => setOpen(true)}>Invite via QR</Button>
    <Modal open={open} title="Invite to group" onClose={() => setOpen(false)}>
      <div className="grid justify-items-center gap-4">
        <QRCodeSVG value={link} marginSize={4} size={200} title="Scan to join" />
        <p>Anyone with this link can join and see shared expenses.</p>
        <input className="w-full rounded border p-2" readOnly aria-label="Invite link"
          value={link} onFocus={event => event.target.select()} />
        <Button onClick={copy}>Copy link</Button>
      </div>
    </Modal>
  </>;
}

export function PaymentInbox({ groupId }) {
  const { walletPayments, reviewPayment, getUser, currentUserId, money, groups } = useApp();
  const rows = walletPayments.filter(s => (!groupId || s.groupId === groupId) &&
    [s.from, s.to].includes(currentUserId) && (s.review !== "confirmed" || s.proof));
  if (!rows.length) return null;
  return <section className="mb-4 grid gap-3 rounded-2xl border-2 border-ink p-4">
    <h2 className="font-bold">Wallet payments</h2>
    {rows.map(s => <div key={s.id} className="grid gap-2">
      <strong>{groups.find(g => g.id === s.groupId)?.name} · {s.method} · {money(s.amount)}</strong>
      <p>{getUser(s.from)?.name} → {getUser(s.to)?.name} · {s.date} · {s.review}</p>
      {s.proof && <Photo groupId={s.groupId} file={s.proof} label="transfer proof"/>}
      {s.note && <p className="break-words">{s.note}</p>}
      {s.review === "pending" && (s.to === currentUserId ?
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="mint" onClick={() => {
            if (window.confirm("Have you verified receipt in your wallet? This updates balances.")) reviewPayment(s.id, "confirmed");
          }}>Confirm receipt</Button>
          <Button size="sm" onClick={() => reviewPayment(s.id, "disputed")}>Dispute</Button>
        </div> :
        <Button size="sm" onClick={() => reviewPayment(s.id, "cancelled")}>Cancel submission</Button>)}
    </div>)}
  </section>;
}
