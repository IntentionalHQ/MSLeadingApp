"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { todayLocal } from "@/lib/dates";
import EventForm, { blankEvent } from "@/components/calendar/EventForm";

function NewEvent() {
  const date = useSearchParams().get("date");
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayLocal();
  return <EventForm initial={blankEvent(day)} />;
}

export default function NewEventPage() {
  return <Suspense fallback={null}><NewEvent /></Suspense>;
}
