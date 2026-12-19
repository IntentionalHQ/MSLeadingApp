"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useMe } from "@/lib/me";
import { todayLocal } from "@/lib/dates";
import { addDays, birthdayThisWeek, daysToBirthday, niceDate, type StudentCare } from "@/lib/leader";

type Bday = { name: string; when: string; order: number };

// On Today: how many kids are checked in, a way into Check-in, and this
// week's birthdays. Hidden for anyone who can see neither, and quietly
// hidden before v29 has run.
export default function TodayKids() {
  const { can } = useMe();
  const checkin = can("checkin");
  const care = can("care");
  const [here, setHere] = useState<number | null>(null);
  const [firsts, setFirsts] = useState(0);
  const [bdays, setBdays] = useState<Bday[]>([]);
  const [ready, setReady] = useState(false);
  const today = todayLocal();

  useEffect(() => {
    let live = true;
    (async () => {
      const [a, c] = await Promise.all([
        checkin ? supabase.from("attendance").select("first_visit").eq("service_date", today) : null,
        care ? supabase.from("student_care").select("student_id, birth_month, birth_day, student:students(name)").not("birth_month", "is", null) : null,
      ]);
      if (!live) return;
      if (a && !a.error) {
        setHere(a.data.length);
        setFirsts(a.data.filter((r: { first_visit: boolean }) => r.first_visit).length);
      }
      if (c && !c.error) {
        const list: Bday[] = [];
        for (const r of (c.data ?? []) as unknown as (StudentCare & { student: { name: string } | null })[]) {
          if (!r.student || !birthdayThisWeek(r, today)) continue;
          const ahead = daysToBirthday(r, today) ?? 0;
          // Ahead within the week, or earlier this week (shown as already passed).
          const passed = ahead > 6;
          const when = passed ? "earlier this week" : ahead === 0 ? "today!" : niceDate(addDays(today, ahead));
          list.push({ name: r.student.name, when, order: passed ? -1 : ahead });
        }
        setBdays(list.sort((x, y) => x.order - y.order));
      }
      setReady(true);
    })();
    return () => { live = false; };
  }, [checkin, care, today]);

  if (!ready || (!checkin && bdays.length === 0) || (here === null && bdays.length === 0)) return null;

  return (
    <section className="card p-4 space-y-3">
      {checkin && here !== null && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2>Kids</h2>
            <p className="text-sm text-muted">
              {here === 0 ? "Nobody checked in yet today." : `${here} checked in today${firsts ? ` · ${firsts} first time${firsts === 1 ? "" : "s"}` : ""}`}
            </p>
          </div>
          <Link href="/checkin" className="btn btn-primary shrink-0">Check in</Link>
        </div>
      )}
      {bdays.length > 0 && (
        <ul className={checkin && here !== null ? "pt-3 border-t border-line2 space-y-1" : "space-y-1"} aria-label="Birthdays this week">
          {bdays.map((b) => (
            <li key={b.name + b.when} className="text-sm">
              <span aria-hidden>🎂 </span><span className="font-semibold">{b.name}</span>
              <span className="text-muted"> · {b.when}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
