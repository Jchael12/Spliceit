import { useEffect, useState } from "react";
import { Button, toast } from "@plop-ui/react";
import { apiRequest } from "../lib/api";
import { useApp } from "../context/AppContext";

export default function Invitations() {
  const {pullGroups} = useApp();
  const [rows,setRows] = useState([]);
  const [error,setError] = useState(false);
  useEffect(() => {
    const load = () => apiRequest("/invitations").then(data => {
      setRows(data.invitations);
      setError(false);
    }).catch(() => setError(true));
    load();
    const timer = setInterval(load,30000);
    return () => clearInterval(timer);
  },[]);
  async function answer(id,accept) {
    try {
      await apiRequest("/invitations",{method:"POST",body:JSON.stringify({id,accept})});
      setRows(old => old.filter(row => row.id !== id));
      if (accept) await pullGroups();
      toast.success(accept ? "Invitation accepted" : "Invitation declined");
    } catch (error) { toast.error(error.message); }
  }
  return <>
    {error && <p role="status">Cannot load invitations. Retrying shortly.</p>}
    {rows.map(row => <div key={row.id} className="my-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-ink p-4">
      <strong>Invitation to {row.name}</strong>
      <Button size="sm" variant="mint" onClick={() => answer(row.id,true)}>Accept</Button>
      <Button size="sm" onClick={() => answer(row.id,false)}>Decline</Button>
    </div>)}
  </>;
}
