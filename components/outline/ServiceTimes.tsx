"use client";
// The start time(s) of a Sunday: one plan can run at several services. Typed
// freely, then tidied when the box is left ("11, 9:00am" → 9:00 AM, 11:00 AM).
import { useState } from "react";
import { startMinutes, tidyTimes } from "@/lib/services";
import { formatClock } from "@/lib/dates";

export type Times = { start_time: string | null; more_times: string[] };

export default function ServiceTimes({ value, onChange, onInvalid }: {
  value: { start_time: string | null; more_times?: string[] | null };
  onChange: (t: Times) => void;
  onInvalid?: (bad: boolean) => void; // a box holds something that isn't a time
}) {
  const [rows, setRows] = useState<string[]>(() => {
    const times = startMinutes(value).map(formatClock);
    return times.length ? times : [""];
  });
  const [bad, setBad] = useState(false);
  const flag = (b: boolean) => { setBad(b); onInvalid?.(b); };

  const commit = (typed: string[]) => {
    const tidy = tidyTimes(typed);
    if (!tidy) { flag(true); return; }
    flag(false);
    const times = [tidy.start_time, ...tidy.more_times].filter((t): t is string => !!t);
    setRows(times.length ? times : [""]);
    if (times.join() !== startMinutes(value).map(formatClock).join()) onChange(tidy);
  };

  return (
    <div>
      <label htmlFor="service-time-0">{rows.length > 1 ? "Service times" : "Start time"}</label>
      <div className="space-y-2">
        {rows.map((t, i) => (
          <div key={i} className="flex gap-2">
            <input id={`service-time-${i}`} value={t} placeholder={i ? "11:00 AM" : "9:00 AM"} aria-label={i ? `Service ${i + 1} start time` : undefined}
              className="min-w-0 flex-1" autoFocus={i > 0 && t === ""}
              onChange={(e) => { setRows(rows.map((r, j) => (j === i ? e.target.value : r))); flag(false); }}
              onBlur={() => commit(rows)} />
            {rows.length > 1 && (
              // Mouse down would leave the box first, and tidying could move this button away.
              <button type="button" className="btn btn-ghost !px-4 shrink-0" aria-label={`Remove ${t || "this time"}`}
                onPointerDown={(e) => e.preventDefault()} onClick={() => commit(rows.filter((_, j) => j !== i))}>✕</button>
            )}
          </div>
        ))}
      </div>
      {bad && <div role="alert" className="text-xs text-red-400 mt-1">Use a time like 10:30 AM</div>}
      {rows[0].trim() !== "" && rows.every((r) => r.trim()) && !bad && (
        <button type="button" className="text-sm text-muted underline min-h-[44px]" onClick={() => setRows([...rows, ""])}>+ Add another service</button>
      )}
    </div>
  );
}
