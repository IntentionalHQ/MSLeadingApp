"use client";
// A button that opens a small sheet saying what it does, and does it on yes.
import { useId, useRef } from "react";

export default function AskFirst({ label, title, yes, onConfirm, className = "btn btn-ghost", children }: {
  label: React.ReactNode;
  title: string;
  yes: string;
  onConfirm: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const close = () => sheet.current?.close();
  const ask = () => {
    sheet.current?.showModal();
    cancel.current?.focus(); // so a stray Enter doesn't go ahead
  };
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={ask}>{label}</button>
      <dialog ref={sheet} aria-labelledby={titleId} onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        className="!m-auto text-left w-[calc(100%-2rem)] max-w-sm max-h-[85dvh] overflow-y-auto rounded-[20px] border border-line2 bg-raised text-cream p-0 backdrop:bg-black/70">
        <div className="p-5 space-y-3">
          <h2 id={titleId}>{title}</h2>
          {children}
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn btn-danger btn-lg" onClick={() => { close(); onConfirm(); }}>{yes}</button>
            <button ref={cancel} type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
