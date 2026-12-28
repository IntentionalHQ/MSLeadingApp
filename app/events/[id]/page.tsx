"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { PageSkeleton } from "@/components/Skeleton";
import type { CalEvent } from "@/lib/events";
import LoadFailed from "@/components/LoadFailed";
import EventForm from "@/components/calendar/EventForm";

export default function EditEventPage() {
  const { id } = useParams<{ id: string }>();
  const [ev, setEv] = useState<CalEvent | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    supabase.from("events").select("*").eq("id", id).maybeSingle()
      .then(({ data, error }) => { if (error) setFailed(true); else setEv((data as CalEvent) ?? null); });
  }, [id]);
  if (failed) return <LoadFailed kind="error" what="event" back="/" backLabel="Back to Today" />;
  if (ev === undefined) return <PageSkeleton />;
  if (ev === null) return <p className="text-muted">That event isn&apos;t there any more.</p>;
  return <EventForm initial={ev} />;
}
