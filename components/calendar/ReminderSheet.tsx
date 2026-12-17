"use client";
// Schedule a message the bot posts into the group chat (v24 bot_reminders).
// The database checks every minute and posts anything due, so this works
// with every phone closed.
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import type { BotReminder, ReminderRepeat } from "@/lib/types";
import { niceDay, ymd } from "@/lib/calendar";
import { formatClock, parseClock } from "@/lib/dates";
import DateInput from "@/components/DateInput";
import Sheet from "./Sheet";
import { NOT_READY, missingTable } from "./EventSheet";

export type ReminderPreset = { body: string; day: string; time: string; eventId: string | null };

const REPEAT_LABEL: Record<ReminderRepeat, string> = { none: "Once", daily: "Every day", weekly: "Every week" };
export const repeatLabel = (r: ReminderRepeat) => REPEAT_LABEL[r];

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function ReminderSheet({ reminder, preset, onClose, onSaved }: {
  reminder?: BotReminder;
  preset: ReminderPreset;
  onClose: () => void;
  onSaved: () => void;
}) {
  const at = reminder ? new Date(reminder.send_at) : null;
  const [body, setBody] = useState(reminder?.body ?? preset.body);
  const [date, setDate] = useState(at ? ymd(at) : preset.day);
  const [time, setTime] = useState(at ? hhmm(at) : preset.time);
  const [repeat, setRepeat] = useState<ReminderRepeat>(reminder?.repeat ?? "none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askDelete, setAskDelete] = useState(false);

  const when = date && time ? new Date(`${date}T${time}`) : null;
  const clock = parseClock(time);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || !when) return;
    if (when.getTime() <= Date.now()) { setError("Pick a time that hasn't happened yet."); return; }
    setBusy(true);
    setError("");
    const row = {
      body: body.trim(), send_at: when.toISOString(), repeat, done: false,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York",
    };
    const { error } = reminder
      ? await supabase.from("bot_reminders").update(row).eq("id", reminder.id)
      : await supabase.from("bot_reminders").insert({ ...row, event_id: preset.eventId });
    setBusy(false);
    if (error) { setError(missingTable(error) ? NOT_READY : "Couldn't save. Check your connection and try again."); return; }
    onSaved();
  }

  async function remove() {
    if (!reminder) return;
    setBusy(true);
    const { error } = await supabase.from("bot_reminders").delete().eq("id", reminder.id);
    setBusy(false);
    if (error) { setError("Couldn't delete. Try again."); return; }
    onSaved();
  }

  return (
    <Sheet title={reminder ? "Edit bot reminder" : "New bot reminder"} onClose={onClose} layer={10}>
      <form onSubmit={save} className="space-y-3">
        <div>
          <label htmlFor="rm-body">The bot will post</label>
          <textarea id="rm-body" value={body} rows={3} maxLength={2000} required autoFocus={!reminder}
            onChange={(e) => setBody(e.target.value)} placeholder="Reminder: leaders meeting tonight at 7" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="rm-date">Day</label>
            <DateInput id="rm-date" value={date} onChange={setDate} />
          </div>
          <div>
            <label htmlFor="rm-time">Time</label>
            <input id="rm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div>
          <label htmlFor="rm-repeat">Repeat</label>
          <select id="rm-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as ReminderRepeat)}>
            {(Object.keys(REPEAT_LABEL) as ReminderRepeat[]).map((r) => <option key={r} value={r}>{REPEAT_LABEL[r]}</option>)}
          </select>
        </div>
        {when && clock !== null && (
          <p className="text-xs text-muted">
            Posts in MS School Leading as 🤖 CHC Bot on {niceDay(date)} at {formatClock(clock)}
            {repeat === "daily" ? ", then every day" : repeat === "weekly" ? `, then every ${when.toLocaleDateString(undefined, { weekday: "long" })}` : ""}.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy || !body.trim() || !when}>
          {busy ? "Saving…" : reminder ? "Save" : "Schedule it"}
        </button>
      </form>

      {reminder && (askDelete ? (
        <div className="space-y-2 rounded-lg border border-red-900 p-3">
          <p className="text-sm">Delete this reminder? {reminder.repeat !== "none" && "It stops repeating too."}</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-danger flex-1" disabled={busy} onClick={remove}>Yes, delete</button>
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setAskDelete(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost w-full text-red-300" onClick={() => setAskDelete(true)}>Delete reminder</button>
      ))}
    </Sheet>
  );
}
