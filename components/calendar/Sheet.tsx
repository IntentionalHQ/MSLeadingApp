"use client";
import { useEffect, useRef } from "react";

const open: object[] = []; // sheets on screen, bottom to top

// Bottom sheet on phones, centred box on wider screens. Escape or tapping
// the dark backdrop closes it. `layer` lifts a form above the day sheet.
export default function Sheet({ title, onClose, children, layer = 0 }: {
  title: React.ReactNode; onClose: () => void; children: React.ReactNode; layer?: number;
}) {
  // Escape closes only the sheet on top (a form open over the day sheet).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = {};
    open.push(me);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && open[open.length - 1] === me) close.current(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(me), 1);
    };
  }, []);
  return (
    <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 50 + layer }}
      role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
      <button type="button" className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Close" />
      <div className="relative w-full max-w-lg card rounded-b-none sm:rounded-b-xl p-4 pb-[max(16px,env(safe-area-inset-bottom))] space-y-3 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="btn btn-ghost !min-h-[40px] !px-3" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
