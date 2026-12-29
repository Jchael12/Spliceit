import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

const duration = 3000;

export default function HoldToDelete({ enabled, busy, onComplete }) {
  const hold = useRef(null);
  const [progress, setProgress] = useState(0);

  function cancel() {
    if (!hold.current) return;
    cancelAnimationFrame(hold.current.frame);
    hold.current = null;
    setProgress(0);
  }

  useEffect(() => {
    if (!enabled || busy) cancel();
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      cancel();
    };
  }, [enabled, busy]);

  function begin(input) {
    if (!enabled || busy || hold.current) return;
    const start = performance.now();
    const action = { input };
    hold.current = action;
    function tick() {
      if (hold.current !== action) return;
      const fraction = Math.min(1, (performance.now() - start) / duration);
      setProgress(fraction);
      if (fraction < 1) action.frame = requestAnimationFrame(tick);
      else {
        hold.current = null;
        setProgress(0);
        onComplete();
      }
    }
    tick();
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        className="hold-delete"
        aria-label="Hold to delete"
        aria-describedby="hold-instructions"
        aria-busy={busy}
        disabled={!enabled || busy}
        onContextMenu={event => event.preventDefault()}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || hold.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          begin(event.pointerId);
        }}
        onPointerMove={event => {
          if (hold.current?.input !== event.pointerId) return;
          const box = event.currentTarget.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right ||
              event.clientY < box.top || event.clientY > box.bottom) cancel();
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onBlur={cancel}
        onKeyDown={event => {
          if (event.key === "Escape") cancel();
          if (event.key !== " " && event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) begin(event.key);
        }}
        onKeyUp={event => { if (hold.current?.input === event.key) cancel(); }}
      >
        <span aria-hidden="true" className="hold-fill" style={{transform: `scaleX(${busy ? 1 : progress})`}} />
        <Trash2 size={18} aria-hidden="true" />
        {busy ? "Deleting account…" : progress ? `Keep holding · ${Math.ceil((1-progress)*3)}s` : "Hold to delete"}
      </button>
      <p id="hold-instructions" className="paper-soft mt-3 text-[13px]">
        Hold for 3 seconds to permanently delete your account. Release early to cancel.
        With a keyboard, hold Space or Enter.
      </p>
    </div>
  );
}
