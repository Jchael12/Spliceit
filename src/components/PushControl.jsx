import {useEffect,useState} from "react";
import {Button,toast} from "@plop-ui/react";
import {apiRequest,getToken} from "../lib/api";

export default function PushControl() {
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    navigator.serviceWorker?.getRegistration().then(reg=>reg?.pushManager?.getSubscription())
      .then(s=>setEnabled(Boolean(s))).catch(()=>{});
  },[]);
  if(getToken()!=="cookie" || !("PushManager" in window)) return null;
  async function toggle() {
    setBusy(true);
    try {
      const reg=await navigator.serviceWorker.ready;
      const manager=reg.pushManager;
      if(enabled) {
        await apiRequest("/push",{method:"DELETE"});
        await (await manager.getSubscription())?.unsubscribe();
      } else {
        if(await Notification.requestPermission()!=="granted") throw new Error("Enable notifications in your browser.");
        const {key}=await apiRequest("/push");
        const subscription=await manager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        try {await apiRequest("/push",{method:"POST",body:JSON.stringify(subscription)});}
        catch(error){await subscription.unsubscribe();throw error;}
      }
      setEnabled(!enabled);
      toast.success(enabled?"Push disabled":"Payment reminders enabled");
    } catch(error){toast.error(error.message);}
    finally{setBusy(false);}
  }
  return <div className="mt-3 grid gap-2">
    <p className="text-sm">Receive private payment reminders even when the site is closed. Enabling replaces your previous device.</p>
    <Button type="button" size="sm" disabled={busy} onClick={toggle}>{enabled?"Disable push":"Enable reminder push"}</Button>
  </div>;
}
