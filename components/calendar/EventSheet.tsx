"use client";
// Add or edit a plain calendar event (v24 calendar_events).
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import type { CalendarEvent } from "@/lib/types";
import DateInput from "@/components/DateInput";
import Sheet from "./Sheet";

export default function EventSheet({ event, day, onClose, onSaved }: {
  event?: CalendarEvent;
  day: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(event?.event_date ?? day);
  const [start, setStart] = useState(event?.start_time ?? "");
  const [end, setEnd] = useState(event?.end_time ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askDelete, setAskDelete] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date) return;
    if (start && end && end <= start) { setError("The end time is before the start time."); return; }
    setBusy(true);
    setError("");
    const row = {
      title: title.trim(), event_date: date,
      start_time: start || null, end_time: start ? end || null : null,
      location: location.trim() || null, notes: notes.trim() || null,
    };
    const { error } = event
      ? await supabase.from("calendar_events").update(row).eq("id", event.id)
      : await supabase.from("calendar_events").insert(row);
    setBusy(false);
    if (error) { setError(missingTable(error) ? NOT_READY : "Couldn't save. Check your connection and try again."); return; }
    onSaved();
  }

  async function remove() {
    if (!event) return;
    setBusy(true);
    const { error } = await supabase.from("calendar_events").delete().eq("id", event.id);
    setBusy(false);
    if (error) { setError("Couldn't delete. Try again."); return; }
    onSaved();
  }

  return (
    <Sheet title={event ? "Edit event" : "New event"} onClose={onClose} layer={10}>
      <form onSubmit={save} className="space-y-3">
        <div>
          <label htmlFor="ev-title">What</label>
          <input id="ev-title" value={title} maxLength={120} required autoFocus={!event}
            onChange={(e) => setTitle(e.target.value)} placeholder="Leaders meeting, lock-in, game night…" />
        </div>
        <div>
          <label htmlFor="ev-date">Day</label>
          <DateInput id="ev-date" value={date} onChange={setDate} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="ev-start">Starts</label>
            <input id="ev-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ev-end">Ends</label>
            <input id="ev-end" type="time" value={end} disabled={!start} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted -mt-1">Leave the times blank for an all-day event.</p>
        <div>
          <label htmlFor="ev-where">Where</label>
          <input id="ev-where" value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} placeholder="Optional" />
        </div>
        <div>
          <label htmlFor="ev-notes">Notes</label>
          <textarea id="ev-notes" value={notes} rows={3} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy || !title.trim() || !date}>
          {busy ? "Saving…" : event ? "Save" : "Add event"}
        </button>
      </form>

      {event && (askDelete ? (
        <div className="space-y-2 rounded-lg border border-red-900 p-3">
          <p className="text-sm">Delete “{event.title}”? Any bot reminders for it are deleted too.</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-danger flex-1" disabled={busy} onClick={remove}>Yes, delete</button>
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setAskDelete(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost w-full text-red-300" onClick={() => setAskDelete(true)}>Delete event</button>
      ))}
    </Sheet>
  );
}

export const NOT_READY = "Events and reminders aren't switched on in the database yet (v24).";
export const missingTable = (e: { code?: string }) => e.code === "PGRST205" || e.code === "42P01";
