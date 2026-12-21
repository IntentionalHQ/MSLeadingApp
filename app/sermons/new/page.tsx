"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useMe } from "@/lib/me";
import { isStaff } from "@/lib/features";
import { todayLocal } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import DateInput from "@/components/DateInput";
import { BOOK_LIST, addDays, niceDate, notSetUp, splitBook, sundayOnOrAfter } from "@/lib/sermons";

// New sermon series: a title, a first Sunday and how many weeks. Optionally
// pick a book and chapters, and the passages are split across the weeks as
// a first draft to fine-tune on the series page.
export default function NewSeriesPage() {
  const router = useRouter();
  const { profile } = useMe();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [start, setStart] = useState(() => sundayOnOrAfter(todayLocal()));
  const [weeks, setWeeks] = useState(6);
  const [book, setBook] = useState("");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chapters = BOOK_LIST.find((b) => b.name === book)?.chapters ?? 0;
  const n = Math.min(52, Math.max(1, Math.floor(weeks) || 1));

  const draft = useMemo(() => {
    const passages = book ? splitBook(book, from, to, n) : [];
    return Array.from({ length: n }, (_, i) => ({ week_date: addDays(start, i * 7), passage: passages[i] ?? "" }));
  }, [book, from, to, n, start]);

  if (!isStaff(profile)) {
    return (
      <div className="space-y-4">
        <PageHeader title="New series" backHref="/sermons" backLabel="Sermons" />
        <p className="card p-4 text-sm text-muted">Only admins and managers can plan a series.</p>
      </div>
    );
  }

  function pickBook(name: string) {
    setBook(name);
    setFrom(1);
    setTo(BOOK_LIST.find((b) => b.name === name)?.chapters ?? 1);
    if (name && !title.trim()) setTitle(name);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !start || busy) return;
    setBusy(true);
    setError("");
    const { data, error } = await supabase.from("sermon_series")
      .insert({ title: title.trim(), summary: summary.trim() }).select("id").single();
    if (error || !data) {
      setBusy(false);
      setError(notSetUp(error?.code) ? "Run the v28 database update in Supabase first." : "Couldn't create the series. Try again.");
      return;
    }
    const id = (data as { id: string }).id;
    const { error: wErr } = await supabase.from("sermon_weeks").insert(draft.map((d) => ({ series_id: id, ...d })));
    // The page changes straight away, so an error set here was never seen.
    if (wErr) alert("The series was made, but its weeks didn't save. Add them on the next page.");
    router.push(`/sermons/${id}`);
  }

  return (
    <form onSubmit={create} className="space-y-4">
      <PageHeader title="New series" backHref="/sermons" backLabel="Sermons" />

      <section className="card p-4 space-y-3">
        <div>
          <label htmlFor="s-title">Series title</label>
          <input id="s-title" value={title} maxLength={120} required placeholder="e.g. Philippians: Joy in Hard Places"
            onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="s-summary">What it&apos;s about (optional)</label>
          <textarea id="s-summary" value={summary} maxLength={2000} rows={2} placeholder="The big idea of the whole series"
            onChange={(e) => setSummary(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="s-start">First Sunday</label>
            <DateInput id="s-start" value={start} onChange={setStart} />
          </div>
          <div>
            <label htmlFor="s-weeks">Weeks</label>
            <input id="s-weeks" type="number" inputMode="numeric" min={1} max={52} value={weeks}
              onChange={(e) => setWeeks(Number(e.target.value))} />
          </div>
        </div>
      </section>

      <section className="card p-4 space-y-3">
        <div>
          <h2>Work through a book (optional)</h2>
          <p className="text-xs text-muted mt-1">Splits the chapters evenly across the weeks. You can change any passage after.</p>
        </div>
        <div>
          <label htmlFor="s-book">Book</label>
          <select id="s-book" value={book} onChange={(e) => pickBook(e.target.value)}>
            <option value="">None, I&apos;ll type the passages</option>
            {BOOK_LIST.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
          </select>
        </div>
        {book && chapters > 1 && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="s-from">From chapter</label>
              <select id="s-from" value={from} onChange={(e) => { const v = Number(e.target.value); setFrom(v); if (to < v) setTo(v); }}>
                {Array.from({ length: chapters }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="s-to">To chapter</label>
              <select id="s-to" value={to} onChange={(e) => setTo(Number(e.target.value))}>
                {Array.from({ length: chapters - from + 1 }, (_, i) => <option key={i} value={from + i}>{from + i}</option>)}
              </select>
            </div>
          </div>
        )}
        {book && n > to - from + 1 && (
          <p className="text-xs text-amber-300">More weeks than chapters: some weeks share a chapter. Narrow them to verses on the next page.</p>
        )}
      </section>

      <section>
        <h2 className="mb-2">Preview</h2>
        <ol className="card divide-y divide-line2">
          {draft.map((d, i) => (
            <li key={i} className="px-3 py-2 flex gap-3 text-sm">
              <span className="w-16 shrink-0 text-muted">Week {i + 1}</span>
              <span className="w-24 shrink-0">{niceDate(d.week_date)}</span>
              <span className="min-w-0 truncate text-muted">{d.passage || "Passage to pick"}</span>
            </li>
          ))}
        </ol>
      </section>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button className="btn btn-primary w-full" disabled={busy || !title.trim() || !start}>
        {busy ? "Creating…" : `Create ${n}-week series`}
      </button>
    </form>
  );
}
