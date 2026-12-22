import Link from "next/link";

// Shown instead of "Loading…" forever when a page's main row can't be read:
// gone (deleted, purged from the trash, a bad link) or no connection.
export type LoadFail = "" | "missing" | "error";

/** "missing" when the read answered with no row, "error" when it failed. */
export const loadFail = (error: unknown, data: unknown): LoadFail => (error && !data ? "error" : !data ? "missing" : "");

export default function LoadFailed({ kind, what, back = "/plans", backLabel = "Back to Plans" }: {
  kind: Exclude<LoadFail, "">; what: string; back?: string; backLabel?: string;
}) {
  return (
    <div className="card p-4 space-y-3" role="alert">
      <p className="text-sm">
        {kind === "missing"
          ? `This ${what} isn't here any more. It may have been deleted.`
          : `Couldn't load this ${what}. Check your connection and try again.`}
      </p>
      <div className="flex gap-2">
        {kind === "error" && <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Try again</button>}
        <Link href={back} className="btn btn-ghost">{backLabel}</Link>
      </div>
    </div>
  );
}
