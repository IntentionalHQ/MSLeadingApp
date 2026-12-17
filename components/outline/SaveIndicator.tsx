import type { SaveState } from "./useBlurSave";
export default function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  const text = state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save failed — retry";
  const cls = state === "error" ? "text-red-400" : "text-muted";
  return <span className={`text-xs ${cls}`} aria-live="polite">{text}</span>;
}
