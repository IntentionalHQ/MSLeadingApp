import { redirect } from "next/navigation";

// The calendar now lives on the Today tab.
export default function CalendarPage() {
  redirect("/");
}
