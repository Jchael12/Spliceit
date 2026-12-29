import { WalletEvidence } from "./Media";
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Callout,
  Select,
  TextField,
  EmptyState,
  toast,
} from "@plop-ui/react";
import { HandCoins, Send } from "lucide-react";
import { useApp } from "../context/AppContext";
import { getGroupMemberIds } from "../lib/balances";
import { parseAmount, round2, todayISO } from "../lib/format";

const METHODS = [
  { value: "Bank transfer", label: "Bank transfer" },
  { value: "Cash", label: "Cash" },
  { value: "GCash", label: "GCash" },
  { value: "Maya", label: "Maya" },
  { value: "PayPal", label: "PayPal" },
  { value: "Other", label: "Other" },
];

export default function SettleUpForm({
  defaultGroupId,
  preset,
  settlement,
  onDone,
  availableGroups,
  submitLabel = "Record settlement",
}) {
  const {
    groupsForUser,
    users,
    currentUserId,
    recordSettlement,
    updateSettlement,
  } = useApp();
  const formGroups = availableGroups ?? groupsForUser;

  const [groupId, setGroupId] = useState(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [proof,setProof] = useState(null);
  const [method, setMethod] = useState("Bank transfer");
  const wallet = ["GCash", "Maya"].includes(method);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const nextGroupId =
      settlement?.groupId ||
      preset?.groupId ||
      defaultGroupId ||
      formGroups[0]?.id ||
      null;
    setGroupId(nextGroupId);
    setFrom(settlement?.from || preset?.from || currentUserId);
    setTo(settlement?.to || preset?.to || "");
    setAmount(
      settlement?.amount != null
        ? String(settlement.amount)
        : preset?.amount != null
          ? String(preset.amount)
          : "",
    );
    setDate(settlement?.date || todayISO());
    setMethod(settlement?.method || "Bank transfer");
    setNote(settlement?.note || "");
    setError("");
  }, [settlement?.id, preset?.groupId, defaultGroupId, formGroups[0]?.id]);

  const group = formGroups.find((item) => item.id === groupId);
  const partyIds = useMemo(
    () => (group ? getGroupMemberIds(group) : []),
    [group],
  );
  const members = useMemo(
    () => partyIds.map((id) => users.find((user) => user.id === id)).filter(Boolean),
    [partyIds, users],
  );

  useEffect(() => {
    if (!partyIds.length) return;
    setFrom((previous) =>
      partyIds.includes(previous) ? previous : partyIds[0],
    );
    setTo((previous) => {
      if (partyIds.includes(previous) && previous !== from) return previous;
      return partyIds.find((id) => id !== from) || "";
    });
    setError("");
  }, [partyIds, from]);

  const groupOptions = formGroups.map((item) => ({
    value: item.id,
    label: `${item.emoji} ${item.name}`,
  }));

  const memberOptions = members.map((member) => ({
    value: member.id,
    label: member.name,
    hint: member.id === currentUserId ? "You" : undefined,
    lead: { avatar: member.name },
  }));

  if (!formGroups.length) {
    return (
      <EmptyState>
        Create a group first, then you can record a settlement here.
      </EmptyState>
    );
  }

  const handleSubmit = (event) => {
    event.preventDefault();
    setError("");

    if (!group) {
      setError("Choose a group for this settlement.");
      return;
    }
    if (!from || !to || from === to) {
      setError("Pick two different people: one paying and one receiving.");
      return;
    }
    const numericAmount = round2(parseAmount(amount));
    if (!(numericAmount > 0)) {
      setError("Enter an amount greater than zero.");
      return;
    }

    if (wallet && (from !== currentUserId || !group.memberIds.includes(to))) {
      setError("Submit your own payment to an active group member.");
      return;
    }
    const input = {
      ...(wallet ? {proof} : {}),
      groupId: group.id,
      from,
      to,
      amount: numericAmount,
      date,
      method,
      note,
    };

    if (settlement) {
      const updated = updateSettlement(settlement.id, input);
      toast.success("Settlement updated", { burst: true });
      onDone?.(updated?.settlement ?? updated ?? { ...settlement, ...input });
      return;
    }

    const result = recordSettlement(input);
    toast.success(
      wallet ? "Awaiting recipient confirmation" : `${result.fromName} paid ${result.toName} successfully`,
      { burst: true },
    );
    onDone?.(result.settlement);
  };

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <Select
        label="Group"
        options={groupOptions}
        value={groupId}
        onValueChange={setGroupId}
        placeholder="Choose a group"
        disabled={Boolean(settlement)}
        hint={settlement ? "A payment stays with its original group." : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Who paid?"
          options={memberOptions}
          value={from}
          onValueChange={setFrom}
          placeholder="Choose a person"
          searchable={members.length > 4}
        />
        <Select
          label="Who received it?"
          options={memberOptions}
          value={to}
          onValueChange={setTo}
          placeholder="Choose a person"
          searchable={members.length > 4}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Amount"
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.00"
          required
        />
        <TextField
          label="Date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Method"
          options={settlement ? METHODS.filter(m => !["GCash","Maya"].includes(m.value)) : METHODS}
          value={method}
          onValueChange={setMethod}
        />
        <TextField
          label="Note (optional)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="What was this for?"
          maxLength={80}
        />
      </div>

      {wallet && <WalletEvidence group={group} to={to} method={method} amount={amount} proof={proof} setProof={setProof}/>}
      {error ? (
        <Callout title="Check the settlement" tone="error">
          {error}
        </Callout>
      ) : null}

      <div className="mt-1 flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="mint"
          iconLeft={<Send size={18} />}
          buddy="peek"
        >
          {wallet ? "Submit for confirmation" : submitLabel}
        </Button>
        <span className="paper-soft inline-flex items-center gap-1.5 text-[12px]">
          <HandCoins size={15} aria-hidden="true" />
          {wallet ? "Pay in your wallet first. Balances change after receipt is confirmed." : "This updates everyone's balance right away."}
        </span>
      </div>
    </form>
  );
}
