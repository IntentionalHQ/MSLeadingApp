import Link from "next/link";

// Every sub-page's header: optional back link, title, optional subtitle and
// an optional row of buttons (`right`).
//
// Titles wrap instead of being cut off with "…": a Sunday or deck name is
// often the only thing that tells two screens apart. On phones the buttons
// sit under the title; from tablet width up they sit beside it, but never
// take more than ~60% of the row, so a long button row (the outline editor)
// can't squeeze the title down to a few letters.
export default function PageHeader({
  title, subtitle, backHref, backLabel = "Back", right,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3 mb-1">
      <div className="min-w-0 sm:flex-1">
        {backHref && (
          <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-muted hover:text-cream mb-1">
            <span aria-hidden>←</span>{backLabel}
          </Link>
        )}
        <h1 className="leading-tight break-words [overflow-wrap:anywhere]">{title}</h1>
        {subtitle && <div className="text-xs text-muted mt-1 break-words">{subtitle}</div>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:max-w-[60%]">{right}</div>}
    </div>
  );
}
