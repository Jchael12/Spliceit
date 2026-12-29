import { WalletEvidence } from "./Media";
import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  Button,
  Callout,
  Select,
  Tag,
  TextField,
  toast,
} from "@plop-ui/react";
import Modal from "./ui/Modal";
import { useApp } from "../context/AppContext";
import { safeHttpUrl, todayISO } from "../lib/format";

const METHODS = [
  { value: "GCash", label: "GCash" },
  { value: "Maya", label: "Maya" },
  { value: "PayPal", label: "PayPal" },
  { value: "Bank transfer", label: "Bank transfer" },
  { value: "Cash", label: "Cash" },
];

const STATUS_TONES = {
  pending: "mustard",
  paid: "mint",
  failed: "tomato",
};

export default function PaymentSheet({ open, onClose, transfer, group }) {
  const { recordSettlement, createPaymentIntent, confirmPaymentIntent, getUser, money } = useApp();
  const [proof,setProof] = useState(null);
  const [method, setMethod] = useState("GCash");
  const [note, setNote] = useState("");
  const [intent, setIntent] = useState(null);
  const [error, setError] = useState("");
  const closeTimer = useRef(null);

  useEffect(() => {
    if (!open) return;
    setProof(null);
    setMethod("GCash");
    setNote("");
    setIntent(null);
    setError("");
  }, [open, group?.id, transfer?.from, transfer?.to, transfer?.amount]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!open || !transfer || !group) return null;

  const wallet = ["GCash", "Maya"].includes(method);
  const payer = getUser(transfer.from)?.name ?? "Payer";
  const receiver = getUser(transfer.to)?.name ?? "Receiver";
  const checkoutUrl = safeHttpUrl(intent?.checkoutUrl);

  const handleSubmit = (event) => {
    event.preventDefault();
    setError("");
    try {
      if (wallet) {
        if (!group.memberIds.includes(transfer.to)) throw new Error("Choose an active recipient.");
        recordSettlement({ ...transfer, proof, groupId: group.id, method, note, date: todayISO() });
        toast.success("Awaiting recipient confirmation");
        onClose?.();
        return;
      }
      const created = createPaymentIntent({
        groupId: group.id,
        from: transfer.from,
        to: transfer.to,
        amount: transfer.amount,
        method,
        note,
      });
      setIntent(created);
      toast.success("Payment request created");
    } catch (requestError) {
      setError(requestError?.message ?? "Could not create payment request.");
    }
  };

  const handleConfirm = () => {
    setError("");
    try {
      const updated = confirmPaymentIntent(intent.id);
      if (updated) setIntent(updated);
      toast.success("Payment marked as paid", { burst: true });
      closeTimer.current = setTimeout(() => onClose?.(), 600);
    } catch (requestError) {
      setError(requestError?.message ?? "Could not confirm this payment.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Request payment"
      description={`${group.emoji} ${group.name}`}
    >
      <div className="grid gap-4">
        <Callout title={wallet ? "Confirm a transfer" : "Demo payment request"} tone="warn" buddy={false}>
          {wallet ? "Pay in your wallet first. Balances change when the recipient confirms receipt." : "No money moves here. Mark paid only after paying separately."}
        </Callout>

        <div className="paper-ink rounded-[16px] border-[2.5px] border-ink bg-[var(--plop-paper)] p-4">
          <p className="m-0 text-[14px] leading-snug">
            <strong>{payer}</strong> pays <strong>{receiver}</strong>
          </p>
          <p className="m-0 mt-1 text-[24px] font-bold">
            {money(transfer.amount)}
          </p>
        </div>

        {intent ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="paper-soft text-[12px] font-bold uppercase tracking-wide">
                Status
              </span>
              <Tag tone={STATUS_TONES[intent.status] ?? "ink"}>
                {intent.status}
              </Tag>
              <span className="paper-soft text-[12px] font-bold uppercase tracking-wide">
                Reference
              </span>
              <span className="paper-ink min-w-0 break-all text-[12px] font-bold">
                {intent.reference}
              </span>
            </div>

            {checkoutUrl ? (
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="paper-ink inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[12px] border-[2.5px] border-ink bg-[var(--plop-mint)] px-4 py-3 text-center text-[14px] font-bold shadow-[3px_4px_0_var(--plop-shadow)]"
              >
                Open {method}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : null}

            {intent.method === "Cash" ? (
              <p className="paper-soft m-0 text-[12px]">
                Pay in person, then mark as paid.
              </p>
            ) : null}

            {intent.status === "pending" ? (
              <Button
                type="button"
                variant="mint"
                className="min-h-12 w-full"
                onClick={handleConfirm}
              >
                Mark as paid
              </Button>
            ) : null}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid gap-4">
            <Select
              label="Method"
              options={METHODS}
              value={method}
              onValueChange={setMethod}
            />
            {wallet && <WalletEvidence group={group} to={transfer.to} method={method} amount={transfer.amount} proof={proof} setProof={setProof}/>}
            <TextField
              label="Note (optional)"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="What is this payment for?"
              maxLength={80}
            />

            {error ? (
              <Callout title="Check the request" tone="error">
                {error}
              </Callout>
            ) : null}

            <Button
              type="submit"
              variant="mint"
              className="min-h-12 w-full"
            >
              {wallet ? "Submit for confirmation" : "Create payment request"}
            </Button>
          </form>
        )}

        {intent && error ? (
          <Callout title="Check the request" tone="error">
            {error}
          </Callout>
        ) : null}

        <Button
          type="button"
          variant="plain"
          className="min-h-11 w-full"
          onClick={onClose}
        >
          Close
        </Button>
      </div>
    </Modal>
  );
}
