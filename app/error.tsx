"use client";
import Link from "next/link";
import { useEffect } from "react";

// A page that breaks shows this inside the app, with a way back. It used to
// be a blank white "Application error" with no buttons.
export default function ErrorPage({ error }: { error: Error }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="card p-4 space-y-3">
      <p className="text-sm">Something went wrong on this page. What you already saved is safe.</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Try again</button>
        <Link href="/" className="btn btn-ghost">Back to Today</Link>
      </div>
    </div>
  );
}
