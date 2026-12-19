import { SETUP_NOTE } from "@/lib/leader";

// Shown when the v29 tables aren't in the database yet.
export default function SetupNote({ what }: { what: string }) {
  return (
    <p className="card p-4 text-sm text-muted">
      {what} needs a database update. Run <b className="text-cream">{SETUP_NOTE}</b> in the Supabase SQL editor
      (after v28), then come back.
    </p>
  );
}
