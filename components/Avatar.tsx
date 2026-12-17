"use client";
import { useState } from "react";
import { avatarUrl } from "@/lib/avatar";

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// A round profile picture, or the person's initials when they have no photo
// (or it won't load).
export default function Avatar({ name, path, size = 40, className = "" }: {
  name: string; path?: string | null; size?: number; className?: string;
}) {
  const url = avatarUrl(path);
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  if (url && broken !== url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" width={size} height={size} onError={() => setBroken(url)}
        className={"rounded-full object-cover bg-raised2 shrink-0 " + className} style={style} />
    );
  }
  return (
    <span aria-hidden className={"inline-flex items-center justify-center rounded-full bg-raised2 border border-line3 text-cream font-semibold shrink-0 " + className}
      style={style}>
      {initials(name)}
    </span>
  );
}
