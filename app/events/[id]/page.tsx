"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import type { CalEvent } from "@/lib/events";
import EventForm from "@/components/calendar/EventForm";

export default function EditEventPage() {
  const { id } = useParams<{ id: string }>();
  const [ev, setEv] = useState<CalEvent | null | undefined>(undefined);
  useEffect(() => {
    supabase.from("events").select("*").eq("id", id).maybeSingle()
      .then(({ data }) => setEv((data as CalEvent) ?? null));
  }, [id]);
  if (ev === undefined) return <p className="text-muted">Loading…</p>;
  if (ev === null) return <p className="text-muted">That event isn&apos;t there any more.</p>;
  return <EventForm initial={ev} />;
}
