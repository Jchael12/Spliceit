import { useEffect } from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@plop-ui/react";
import { useApp } from "../../context/AppContext";

const UNDO_TIMEOUT_MS = 8000;

export default function UndoBar() {
  const { undo, undoDelete, dismissUndo } = useApp();

  useEffect(() => {
    if (!undo) return undefined;
    const timer = window.setTimeout(dismissUndo, UNDO_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [dismissUndo, undo]);

  if (!undo) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(76px_+_env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-[14px] border-[2.5px] border-ink bg-[var(--plop-paper)] px-3 py-2.5 shadow-[4px_5px_0_var(--plop-shadow)] lg:inset-x-auto lg:bottom-6 lg:right-6 lg:ml-auto lg:w-[380px]"
    >
      <span className="paper-ink min-w-0 flex-1 text-[13px] font-bold leading-snug">
        {undo.message}
      </span>
      <Button
        variant="mustard"
        size="sm"
        iconLeft={<RotateCcw size={15} strokeWidth={2.4} />}
        onClick={undoDelete}
      >
        Undo
      </Button>
      <button
        type="button"
        onClick={dismissUndo}
        aria-label="Dismiss undo"
        className="paper-soft grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-dashed border-[var(--plop-periwinkle)]"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
