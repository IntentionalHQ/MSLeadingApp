"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { PageSkeleton } from "@/components/Skeleton";
import { useMe } from "@/lib/me";
import { todayLocal } from "@/lib/dates";
import type { Student, Team } from "@/lib/types";
import PageHeader from "@/components/PageHeader";
import AutoTextarea from "@/components/AutoTextarea";
import SetupNote from "@/components/leader/SetupNote";
import {
  MONTHS, birthdayLabel, daysToBirthday, niceDate, notSetUp,
  type Attendance, type StudentCare,
} from "@/lib/leader";

type Form = { month: string; day: string; allergies: string; notes: string };
const EMPTY: Form = { month: "", day: "", allergies: "", notes: "" };

// One kid: birthday, allergies, good-to-know notes, and when they've been here.
// Approved leaders only (the database checks), and the admin can make it
// admin-and-manager-only in Settings.
export default function KidPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useMe();
  const [kid, setKid] = useState<(Student & { team?: Team | null }) | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saved, setSaved] = useState<Form>(EMPTY);
  const [visits, setVisits] = useState<Attendance[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "setup" | "error">("loading");
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "error">("");
  const today = todayLocal();

  const load = useCallback(async () => {
    const [s, c, a] = await Promise.all([
      supabase.from("students").select("id, name, team_id, team:teams(*)").eq("id", id).maybeSingle(),
      supabase.from("student_care").select("*").eq("student_id", id).maybeSingle(),
      can("checkin")
        ? supabase.from("attendance").select("*").eq("student_id", id).order("service_date", { ascending: false })
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (s.error) { setState("error"); return; }
    if (!s.data) { setState("missing"); return; }
    if (c.error) { setState(notSetUp(c.error.code) ? "setup" : "error"); return; }
    setKid(s.data as any);
    const care = c.data as StudentCare | null;
    const f: Form = care ? {
      month: care.birth_month ? String(care.birth_month) : "", day: care.birth_day ? String(care.birth_day) : "",
      allergies: care.allergies, notes: care.notes,
    } : EMPTY;
    setForm(f); setSaved(f);
    const v = a.error || !a.data ? null : [...(a.data as Attendance[])].sort((x, y) => y.service_date.localeCompare(x.service_date));
    setVisits(v); // newest first
    setState("ok");
  }, [id, can]);

  useEffect(() => { load(); }, [load]);

  const changed = JSON.stringify(form) !== JSON.stringify(saved);
  const halfBirthday = (form.month === "") !== (form.day === "");
  const daysIn = form.month ? new Date(2024, Number(form.month), 0).getDate() : 31; // 2024: leap year, so Feb 29 is allowed

  async function save() {
    if (halfBirthday) return;
    setSaving("saving");
    const { error } = await supabase.from("student_care").upsert({
      student_id: id,
      birth_month: form.month ? Number(form.month) : null,
      birth_day: form.day ? Math.min(Number(form.day), daysIn) : null,
      allergies: form.allergies.trim().slice(0, 300),
      notes: form.notes.trim().slice(0, 1000),
    });
    if (error) { setSaving("error"); return; }
    const clean = { ...form, allergies: form.allergies.trim(), notes: form.notes.trim() };
    setForm(clean); setSaved(clean); setSaving("saved");
    setTimeout(() => setSaving(""), 2500);
  }

  if (state === "loading") return <PageSkeleton />;
  if (state === "setup") return <div className="space-y-4"><PageHeader title="Kid" backHref="/checkin" backLabel="Check-in" /><SetupNote what="Kid care notes" /></div>;
  if (state !== "ok" || !kid) return (
    <div className="space-y-4">
      <PageHeader title="Kid" backHref="/checkin" backLabel="Check-in" />
      <p className="card p-4 text-sm text-muted">{state === "missing" ? "This kid isn't on the roster any more." : "Couldn't load. Check your connection and try again."}</p>
    </div>
  );

  const next = form.month && form.day ? daysToBirthday({ birth_month: Number(form.month), birth_day: Number(form.day) }, today) : null;
  const first = visits?.length ? visits[visits.length - 1] : null;

  return (
    <div className="space-y-4">
      <PageHeader title={kid.name} backHref="/checkin" backLabel="Check-in"
        subtitle={kid.team ? `${kid.team.icon ?? ""} ${kid.team.name}`.trim() : "No team yet"} />

      <p className="text-xs text-muted">
        Only approved leaders can see this. Keep it short and practical: no medical history, family details or parent phone numbers.
      </p>

      <form className="card p-4 space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div>
          <span className="block text-[13px] text-muted mb-1">Birthday (no year)</span>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <select aria-label="Birthday month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })}>
              <option value="">Month</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select aria-label="Birthday day" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })}>
              <option value="">Day</option>
              {Array.from({ length: daysIn }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </div>
          {halfBirthday && <p className="text-xs text-amber-300 mt-1">Pick both the month and the day, or neither.</p>}
          {next !== null && !halfBirthday && (
            <p className="text-xs text-muted mt-1">
              {next === 0 ? "🎂 Today!" : next <= 7 ? `🎂 In ${next} day${next === 1 ? "" : "s"}` : `Next one ${birthdayLabel(Number(form.month), Number(form.day))}`}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="allergies">Allergies</label>
          <input id="allergies" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })}
            placeholder="e.g. Peanuts (has an EpiPen)" maxLength={300} autoComplete="off" />
          <p className="text-xs text-muted mt-1">Shows in red on the check-in list.</p>
        </div>

        <div>
          <label htmlFor="notes">Good to know</label>
          <AutoTextarea id="notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="e.g. New to church, loves soccer. Sits with Maya." maxLength={1000} />
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary flex-1" disabled={!changed || halfBirthday || saving === "saving"}>
            {saving === "saving" ? "Saving…" : "Save"}
          </button>
          {saving === "saved" && <span role="status" className="text-sm text-green-400">Saved</span>}
          {saving === "error" && <span role="alert" className="text-sm text-red-400">Couldn&apos;t save</span>}
        </div>
      </form>

      {visits && (
        <section className="space-y-2">
          <h2>Check-ins</h2>
          {visits.length === 0 ? (
            <p className="text-sm text-muted">Not checked in yet.</p>
          ) : (
            <>
              <p className="text-sm text-muted">
                {visits.length} time{visits.length === 1 ? "" : "s"} · last here {niceDate(visits[0].service_date)}
                {first ? ` · first ${niceDate(first.service_date)}` : ""}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {visits.slice(0, 16).map((v) => (
                  <li key={v.id} className="text-xs rounded-full border border-line3 px-2.5 py-1">
                    {niceDate(v.service_date, false)}{v.first_visit ? " · first" : ""}
                  </li>
                ))}
              </ul>
              {visits.find((v) => v.first_visit && v.follow_up_done_at) && (() => {
                const f = visits.find((v) => v.first_visit && v.follow_up_done_at)!;
                return <p className="text-xs text-muted">Followed up by {f.follow_up_by_name || "someone"}{f.follow_up_note ? `: ${f.follow_up_note}` : ""}</p>;
              })()}
            </>
          )}
        </section>
      )}
    </div>
  );
}
