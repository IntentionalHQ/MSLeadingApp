"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useMe } from "@/lib/me";
import { todayLocal } from "@/lib/dates";
import { addDays, birthdayThisWeek, daysToBirthday, niceDate, type StudentCare } from "@/lib/leader";

type Bday = { name: string; when: string; order: number };

// On Today: this week's birthdays. Hidden when there are none, for anyone who
// can't see kid care notes, and quietly before v29 has run.
export default function TodayBirthdays() {
  const { can } = useMe();
  const care = can("care");
  const [bdays, setBdays] = useState<Bday[]>([]);
  const today = todayLocal();

  useEffect(() => {
    if (!care) { setBdays([]); return; }
    let live = true;
    (async () => {
      const c = await supabase.from("student_care").select("student_id, birth_month, birth_day, student:students(name)").not("birth_month", "is", null);
      if (!live || c.error) return;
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
    })();
    return () => { live = false; };
  }, [care, today]);

  if (!care || bdays.length === 0) return null;

  return (
    <section className="card p-4 space-y-2">
      <h2>Birthdays this week</h2>
      <ul className="space-y-1">
        {bdays.map((b) => (
          <li key={b.name + b.when} className="text-sm">
            <span aria-hidden>🎂 </span><span className="font-semibold">{b.name}</span>
            <span className="text-muted"> · {b.when}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
