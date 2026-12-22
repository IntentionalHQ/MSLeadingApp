"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PRACTICE_BANNER, PRACTICE_PATH } from "@/lib/practice";

// The bar on every practice page (lib/practice): says nothing is saved, and
// offers the way out.
export default function PracticeBanner() {
  const path = usePathname() || "/";
  if (path !== PRACTICE_PATH && !path.startsWith(PRACTICE_PATH + "/")) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-3 mt-2 px-3 py-2 rounded-2xl bg-amber-500 text-ink text-sm font-semibold">
      <span>🧪 {PRACTICE_BANNER}</span>
      <Link href="/" className="underline shrink-0">Leave practice</Link>
    </div>
  );
}
