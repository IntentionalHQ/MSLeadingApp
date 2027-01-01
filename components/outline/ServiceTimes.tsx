"use client";
// Keep native picker values in local HH:mm. No date or timezone conversion.
import { useState } from "react";
import { startMinutes, tidyTimes } from "@/lib/services";
import { formatClock, parseClock } from "@/lib/dates";

export type Times = { start_time: string | null; more_times: string[] };

function pickerRows(value: { start_time: string | null; more_times?: string[] | null }) {
  const times = startMinutes(value).map((m) =>
    String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0")
  );
  return times.length ? times : [""];
}

export default function ServiceTimes({ value, onChange, onInvalid }: {
  value: { start_time: string | null; more_times?: string[] | null };
  onChange: (t: Times) => void;
  onInvalid?: (bad: boolean) => void; // a box holds something that isn't a time
}) {
  const [rows, setRows] = useState(() => pickerRows(value));
  const [bad, setBad] = useState(false);
  const flag = (b: boolean) => { setBad(b); onInvalid?.(b); };

  const commit = (typed: string[]) => {
    const tidy = tidyTimes(typed);
    if (!tidy) { flag(true); return; }
    flag(false);
    const next = pickerRows(tidy);
    setRows(next);
    if (next.join() !== pickerRows(value).join()) onChange(tidy);
  };

  return (
    <div>
      <label htmlFor="service-time-0">{rows.length > 1 ? "Service times" : "Start time"}</label>
      <div className="space-y-2">
        {rows.map((t, i) => (
          <div key={i} className="flex gap-2">
            <input id={`service-time-${i}`} type="time" step={60} value={t} aria-label={`Service ${i + 1} start time`}
              className="min-w-0 flex-1" autoFocus={i > 0 && t === ""}
              onChange={(e) => { setRows(rows.map((r, j) => (j === i ? e.target.value : r))); flag(false); }}
              onBlur={(e) => {
                // A partially entered native time also has value "". Don't erase a saved start.
                if (e.currentTarget.validity.badInput) {
                  setRows(pickerRows(value));
                  flag(true);
                  return;
                }
                commit(rows);
              }} />
            {(rows.length > 1 || t) && (
              // Mouse down would leave the box first, and tidying could move this button away.
              <button type="button" className="btn btn-ghost !px-4 shrink-0" aria-label={`Remove ${t ? formatClock(parseClock(t)!) : "this time"}`}
                onPointerDown={(e) => e.preventDefault()} onClick={() => commit(rows.filter((_, j) => j !== i))}>✕</button>
            )}
          </div>
        ))}
      </div>
      {bad && <div role="alert" className="text-xs text-red-400 mt-1">Enter a complete time. The previous times were kept.</div>}
      {rows[0].trim() !== "" && rows.every((r) => r.trim()) && !bad && (
        <button type="button" className="text-sm text-muted underline min-h-[44px]" onClick={() => setRows([...rows, ""])}>+ Add another service</button>
      )}
    </div>
  );
}
