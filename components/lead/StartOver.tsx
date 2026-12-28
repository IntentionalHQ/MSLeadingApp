"use client";
// "Start from the top": back to section 1 with a fresh clock, for running the
// same Sunday again. Asks once, saying what it clears and what it keeps.
import { useId, useRef } from "react";

export default function StartOver({ onConfirm, className = "btn btn-ghost", practice = false, warning, note }: {
  onConfirm: () => void;
  className?: string;
  practice?: boolean;
  warning?: string; // something they'd lose by going ahead
  note?: string;    // something else it does
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const title = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const close = () => sheet.current?.close();
  const ask = () => {
    sheet.current?.showModal();
    cancel.current?.focus(); // so a stray Enter doesn't start over
  };
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={ask}>
        <span aria-hidden>↺</span> Start from the top
      </button>
      <dialog ref={sheet} aria-labelledby={title} onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        className="!m-auto text-left w-[calc(100%-2rem)] max-w-sm max-h-[85dvh] overflow-y-auto rounded-[20px] border border-line2 bg-raised text-cream p-0 backdrop:bg-black/70">
        <div className="p-5 space-y-3">
          <h2 id={title}>Start from the top?</h2>
          <p className="text-sm">
            Goes back to section 1 and restarts the clock{practice ? "" : " for everyone leading this Sunday"}.
          </p>
          <p className="text-sm text-muted">Your plan, notes and scores stay as they are.{practice ? "" : " Recaps already saved stay in History."}</p>
          {note && <p className="text-sm text-muted">{note}</p>}
          {warning && <p role="alert" className="text-sm text-amber-400">{warning}</p>}
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn btn-danger btn-lg" onClick={() => { close(); onConfirm(); }}>Yes, start over</button>
            <button ref={cancel} type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
