"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CueBullet, CueCard, CueDeck } from "@/lib/types";
import CueBulletView from "./CueBulletView";
import CardQuickEdit, { type CardQuickPatch } from "./CardQuickEdit";
import { CUE_COLORS, colorSolid, filledBullets } from "@/lib/cueCards";

export type PresenterMode = "cards" | "outline";

const RESUME_WINDOW_MS = 2 * 60 * 60 * 1000; // reopen within this and you're back on the card you left

// Full-screen cue card deck in two modes:
//  - cards: one card per screen, swipe up for the next card and down for the
//    previous. Native CSS scroll-snap drives the motion (the compositor, not
//    JS), `snap-always` makes a hard flick land on exactly one card, pan-y +
//    overscroll-contain stop horizontal swipes and pull-to-refresh.
//  - outline: the whole deck in one plain scroll, for reading it through
//    before speaking. Same cards, no snapping, no key stepping.
// The clock is its own component so a ticking timer never re-renders the deck.
export default function CardPresenter({
  deck, cards, backHref, since, goalMinutes, initialMode = "cards", rehearse = false, onSaveCard,
}: {
  deck: CueDeck;
  cards: CueCard[];
  backHref: string;
  since: number | null;         // epoch ms the section is planned to start (from Lead mode), null = start now
  goalMinutes: number | null;   // the countdown clock's target; null = no countdown
  initialMode?: PresenterMode;
  rehearse?: boolean;           // dry run: an Edit pill on every card; editing pauses the clock
  onSaveCard?: (cardId: string, patch: CardQuickPatch) => Promise<void>;
}) {
  const router = useRouter();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<PresenterMode>(initialMode);
  const [editing, setEditing] = useState<string | null>(null); // dry run: card id open in the quick editor
  const [mapOpen, setMapOpen] = useState(false);               // the tap-the-bar outline of the whole deck
  const mapOpenRef = useRef(false);
  mapOpenRef.current = mapOpen;
  const editingRef = useRef<string | null>(null);
  editingRef.current = editing;
  const [idx, setIdx] = useState(0);
  const idxRef = useRef(0);
  const storageKey = `cue:${deck.id}:${since ?? ""}:idx`; // `since` differs per service: the 11:00 starts at card 1
  const n = cards.length;

  const goTo = (i: number, smooth = true) => {
    const el = scroller.current;
    if (!el) return;
    const k = Math.max(0, Math.min(n - 1, i));
    el.scrollTo({ top: k * el.clientHeight, behavior: smooth ? "smooth" : "auto" });
  };

  const showCard = (i: number) => { idxRef.current = i; setIdx(i); };

  // Entering card mode (on load, or back from the outline) lands on the card
  // you were on: this session's last position, else where the outline left you.
  useEffect(() => {
    if (mode !== "cards" || n === 0) return;
    let start = idxRef.current;
    if (start === 0) {
      // Resume only within two hours (stepping out mid-message), otherwise
      // a fresh Present always starts at card 1.
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as { i: number; at: number } | null;
        if (saved && Date.now() - saved.at < RESUME_WINDOW_MS) start = saved.i || 0;
      } catch {}
    }
    // Set the card number here too: the observer's reading of this jump can land
    // inside the settling window and be ignored, which left "Card 1" showing
    // over a later card and the arrow keys going nowhere.
    if (start > 0 && start < n) { showCard(start); goTo(start, false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, deck.id, n]);

  // Which card is on screen: IntersectionObserver, never a scroll listener.
  // Runs in both modes so switching back to cards keeps your place.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const land = (i: number) => {
      if (Number.isNaN(i) || i === idxRef.current) return;
      showCard(i);
      // Reading the outline isn't presenting: only card mode saves a place to resume.
      if (mode === "cards") try { sessionStorage.setItem(storageKey, JSON.stringify({ i, at: Date.now() })); } catch {}
    };
    let settle: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver((entries) => {
      // Right after a resize the old scroll position points into a different
      // card for a moment; ignore those readings so the real card is kept, then
      // read the position once things settle (the observer won't repeat itself,
      // so a move made in that moment would otherwise be missed).
      const wait = settlingUntil.current - Date.now();
      if (wait > 0) {
        clearTimeout(settle);
        if (mode === "cards") settle = setTimeout(() => { if (el.clientHeight) land(Math.round(el.scrollTop / el.clientHeight)); }, wait + 20);
        return;
      }
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        land(Number((e.target as HTMLElement).dataset.idx));
      }
    }, { root: el, threshold: 0.6 });
    el.querySelectorAll("[data-idx]").forEach((c) => io.observe(c));
    return () => { clearTimeout(settle); io.disconnect(); };
  }, [cards, storageKey, mode]);

  // Desktop: arrow / space / page keys step one card; Escape leaves.
  // Mouse wheel: one card per flick instead of a free scroll that then snaps.
  // In outline mode the scroll is a plain scroll; only Escape applies.
  useEffect(() => {
    const stepping = mode === "cards";
    const onKey = (e: KeyboardEvent) => {
      // While the quick editor is open, keys belong to it (Escape just closes it).
      if (editingRef.current) { if (e.key === "Escape") setEditing(null); return; }
      if (mapOpenRef.current) { if (e.key === "Escape") setMapOpen(false); return; }
      if (e.key === "Escape") { router.push(backHref); return; }
      if (!stepping) return;
      if (["ArrowDown", "ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); goTo(idxRef.current + 1); }
      else if (["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); goTo(idxRef.current - 1); }
    };
    let wheelLock = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 8) return;
      // Over a bullet list that can still scroll that way, let the list scroll;
      // only step cards once it's at its end (or the wheel is elsewhere).
      const list = (e.target as HTMLElement | null)?.closest?.("ul");
      if (list && list.scrollHeight > list.clientHeight) {
        const canScroll = e.deltaY > 0
          ? list.scrollTop + list.clientHeight < list.scrollHeight - 1
          : list.scrollTop > 0;
        if (canScroll) return;
      }
      e.preventDefault();
      const now = Date.now();
      if (now - wheelLock < 450) return;
      wheelLock = now;
      goTo(idxRef.current + (e.deltaY > 0 ? 1 : -1));
    };
    const el = scroller.current;
    window.addEventListener("keydown", onKey);
    if (stepping) el?.addEventListener("wheel", onWheel, { passive: false });
    return () => { window.removeEventListener("keydown", onKey); el?.removeEventListener("wheel", onWheel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backHref, n, mode]);

  // Keep the screen awake and the page behind from scrolling.
  useEffect(() => {
    // alive: a lock granted after we left must be let go at once, or the
    // screen stays awake on whatever page comes next.
    let lock: any = null, alive = true;
    const grab = async () => { try { const l = await (navigator as any).wakeLock?.request("screen"); if (alive) lock = l; else l?.release?.(); } catch {} };
    grab();
    const onVis = () => { if (document.visibilityState === "visible") grab(); };
    document.addEventListener("visibilitychange", onVis);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { alive = false; lock?.release?.(); document.removeEventListener("visibilitychange", onVis); document.body.style.overflow = prev; };
  }, []);

  const outline = mode === "outline";

  // Phones stay upright relative to the phone body. The web can't lock
  // rotation (iPhone ignores every method), so when a phone turns landscape
  // the whole presenter counter-rotates to fill the screen as a portrait
  // box. Tablets and desktops rotate freely.
  const [lock, setLock] = useState<{ deg: 0 | 90 | -90; w: number; h: number }>({ deg: 0, w: 0, h: 0 });
  useEffect(() => {
    const update = () => {
      const phone = Math.min(window.screen.width, window.screen.height) < 600;
      const landscape = window.innerWidth > window.innerHeight;
      if (!phone || !landscape) { setLock({ deg: 0, w: 0, h: 0 }); return; }
      const type = window.screen.orientation?.type;
      const legacy = (window as any).orientation as number | undefined;
      const secondary = type ? type === "landscape-secondary" : legacy === -90;
      setLock({ deg: secondary ? 90 : -90, w: window.innerWidth, h: window.innerHeight });
    };
    update();
    window.addEventListener("resize", update);
    window.screen.orientation?.addEventListener?.("change", update);
    // Android honours this in an installed app or fullscreen; everything else ignores it.
    (window.screen.orientation as any)?.lock?.("portrait")?.catch?.(() => {});
    return () => { window.removeEventListener("resize", update); window.screen.orientation?.removeEventListener?.("change", update); };
  }, []);
  // Stay on the same card through any resize or rotation: the card height
  // changes, so the old scroll position would land in a different card.
  const settlingUntil = useRef(0);
  useEffect(() => {
    const onResize = () => {
      settlingUntil.current = Date.now() + 500;
      requestAnimationFrame(() => goTo(idxRef.current, false));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  useLayoutEffect(() => {
    if (mode !== "cards") return;
    settlingUntil.current = Date.now() + 500;
    goTo(idxRef.current, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock.deg, lock.w, lock.h]);

  const rootStyle = (lock.deg
    ? {
        position: "fixed", top: 0, left: 0,
        width: lock.h, height: lock.w,                 // a portrait box on a landscape screen
        transformOrigin: "top left",
        transform: lock.deg === -90 ? "rotate(-90deg) translateX(-100%)" : "rotate(90deg) translateY(-100%)",
        "--card-h": `${lock.w}px`,
        // Turned sideways, the box's top edge sits on the phone's left (-90°)
        // or right (90°) side, where the notch and rounded corners are.
        "--safe-top": `env(safe-area-inset-${lock.deg === -90 ? "left" : "right"}, 0px)`,
        "--safe-bottom": `env(safe-area-inset-${lock.deg === -90 ? "right" : "left"}, 0px)`,
      }
    : {
        height: "100dvh", "--card-h": "100dvh",
        // Home Screen app on an iPhone: the page runs under the status bar and
        // home bar, so the exit button and the card text keep clear of them.
        "--safe-top": "env(safe-area-inset-top, 0px)",
        "--safe-bottom": "env(safe-area-inset-bottom, 0px)",
      }) as unknown as React.CSSProperties;

  return (
    <div className="fixed inset-0 z-50 bg-ink text-cream" style={rootStyle}>
      <div
        ref={scroller}
        className={"h-full w-full overflow-y-auto overscroll-y-contain " + (outline ? "" : "snap-y snap-mandatory")}
        style={{ touchAction: lock.deg ? "auto" : "pan-y", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" } as React.CSSProperties}
      >
        {n === 0 && (
          <section className="flex flex-col items-center justify-center px-6 text-center" style={{ height: "var(--card-h)" }}>
            <div className="text-xl font-bold">This deck has no cards yet.</div>
            <div className="mt-2 text-sm text-muted">Add cards on the Cards tab, then present.</div>
          </section>
        )}

        {outline && n > 0 && (
          <header className="mx-auto w-full max-w-2xl px-5 pb-4 border-b border-line2" style={{ paddingTop: "calc(4rem + var(--safe-top))" }}>
            <div className="text-xs font-semibold uppercase tracking-widest text-muted">Outline · {n} card{n === 1 ? "" : "s"}</div>
            <h1 className="mt-1 text-2xl font-bold leading-tight">{deck.title}</h1>
            {(deck.passage || deck.subtitle) && (
              <div className="mt-1 text-sm text-muted">{[deck.passage, deck.subtitle].filter(Boolean).join(" · ")}</div>
            )}
          </header>
        )}

        {cards.map((c, i) => {
          const last = i === n - 1;
          const next = last ? null : cards[i + 1];
          return (
            <section
              key={c.id}
              data-idx={i}
              className={
                "flex flex-col mx-auto w-full max-w-2xl px-5 " +
                (outline ? "py-6 border-b border-line2 last:border-b-0" : "snap-start snap-always")
              }
              style={outline
                ? { ...(colorSolid(c.color) ? { borderLeft: `4px solid ${colorSolid(c.color)}`, paddingLeft: "1rem" } : {}),
                    ...(last ? { paddingBottom: "calc(1.5rem + var(--safe-bottom))" } : {}) }
                : { height: "var(--card-h)", paddingTop: "calc(4rem + var(--safe-top))", paddingBottom: "calc(2rem + var(--safe-bottom))" }}
            >
              {/* Dry run: open this card in the quick editor; the clock pauses while it's open. */}
              {rehearse && !outline && onSaveCard && (
                <div className="mb-2 flex justify-end">
                  <button type="button" onClick={() => setEditing(c.id)} className="btn btn-ghost !min-h-0 !px-3 !py-1 text-xs">✎ Edit this card</button>
                </div>
              )}
              {/* Section colour: a short bar above the card, so cards of one part of the message match. */}
              {!outline && colorSolid(c.color) && (
                <div className="mb-2 h-1 w-12 rounded-full" style={{ background: colorSolid(c.color)! }} aria-hidden />
              )}
              <div className="text-xs font-semibold uppercase tracking-widest text-muted">
                {outline && <span className="mr-2 text-cream">{i + 1}/{n}</span>}
                {c.scripture_ref || deck.passage}
              </div>
              <h2 className="mt-1 font-bold leading-tight" style={{ fontSize: outline ? "22px" : "clamp(22px, 6vw, 34px)" }}>{c.title || "Untitled card"}</h2>

              {/* Card mode: bullets are the flexible middle and only scroll if a card is too long. */}
              {outline ? (
                <ul className="mt-4 space-y-1.5">
                  {filledBullets(c.bullets).map((b) => <CueBulletView key={b.id} bullet={b} size="md" />)}
                </ul>
              ) : (
                <ScrollableBullets bullets={filledBullets(c.bullets)} />
              )}

              {/* The three closing blocks are colour-coded so the eye finds them at a glance:
                  blue = last point (the last thing to say on this card), purple = transition (walk into the next card),
                  green = up next (where you're walking to; read live from the deck order). */}
              {c.key_line && (
                <div className="mt-3 border-l-4 border-blue-500 pl-3">
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-blue-400">Last point</div>
                  <div className="italic leading-snug" style={{ fontSize: outline ? "17px" : "clamp(17px, 4.6vw, 23px)" }}>&ldquo;{c.key_line}&rdquo;</div>
                </div>
              )}
              {c.transition && (
                <div className="mt-3 border-l-4 border-purple-500 pl-3">
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-purple-400">{last ? "Close" : "Transition"}</div>
                  <div className="leading-snug text-cream" style={{ fontSize: outline ? "16px" : "clamp(16px, 4.3vw, 20px)" }}>{c.transition}</div>
                </div>
              )}
              {!outline && (
                <div className="mt-3 border-l-4 border-green-500 pl-3">
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-green-400">{next ? "Up next" : "End"}</div>
                  {next && (
                    <div className="font-semibold leading-snug text-cream" style={{ fontSize: "clamp(15px, 4vw, 19px)" }}>{next.title || "Untitled card"}</div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Chrome: thin progress line, exit, mode toggle, "Card 2 of 4", clock. */}
      <div className="pointer-events-none absolute inset-x-0 top-0" style={{ paddingTop: "var(--safe-top)" }}>
        {/* Progress as one segment per card, tinted with the card's section colour
            (neutral when none), passed cards filled and the current one lit. */}
        <button
          type="button"
          onClick={() => setMapOpen(true)}
          className="pointer-events-auto flex h-1 w-full gap-px bg-ink"
          style={{ boxSizing: "content-box", paddingBottom: 14, marginBottom: -14 }} // a finger-sized hit area below the 4px bar
          aria-label="Show the deck outline"
          title="Outline of the whole deck"
        >
          {cards.map((c, i) => {
            const tint = colorSolid(c.color) ?? "#F6F4EE";
            const state = outline ? "off" : i < idx ? "done" : i === idx ? "now" : "off";
            return (
              <div key={c.id} className="flex-1" style={{
                background: state === "off" ? "#262623" : tint,
                opacity: state === "done" ? 0.55 : 1,
                boxShadow: state === "now" ? `0 0 6px ${tint}` : undefined,
              }} />
            );
          })}
        </button>
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3 pt-2 text-sm">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => router.push(backHref)} className="pointer-events-auto btn btn-ghost !min-h-0 !px-3 !py-1.5 text-sm" aria-label="Exit presentation">✕</button>
            <button
              type="button"
              onClick={() => setMode(outline ? "cards" : "outline")}
              className="pointer-events-auto btn btn-ghost !min-h-0 !px-3 !py-1.5 text-sm"
              aria-pressed={outline}
              title={outline ? "Back to one card at a time" : "Read the whole deck as one outline"}
            >
              {outline ? "🃏 Cards" : "☰ Outline"}
            </button>
          </div>
          <button type="button" onClick={() => setMapOpen(true)} className="pointer-events-auto font-mono tabular-nums text-muted truncate" title="Outline of the whole deck">
            {rehearse && <span className="mr-1.5 rounded bg-amber-900/50 px-1 text-[10px] font-semibold uppercase tracking-widest text-amber-300">Dry run</span>}
            {n ? (outline ? "Outline" : `Card ${idx + 1} of ${n}`) : ""}
          </button>
          <Clocks since={since} goalMinutes={goalMinutes} paused={editing !== null} />
        </div>
        {/* Where you are and what's next, by section colour. Only when the current card has one. */}
        {!outline && n > 0 && cards[idx]?.color && (() => {
          const names = deck.section_names ?? {};
          const cur = cards[idx];
          const label = (c: CueCard) => names[c.color] || CUE_COLORS.find((x) => x.id === c.color)?.label || "";
          const nextGroup = cards.slice(idx + 1).find((c) => c.color !== cur.color);
          return (
            <div className="mx-auto flex max-w-2xl items-center gap-2 px-3 pt-1 text-xs text-muted">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorSolid(cur.color)! }} aria-hidden />
                <span className="truncate font-semibold text-cream">{label(cur)}</span>
              </span>
              <span aria-hidden>→</span>
              {nextGroup ? (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  {colorSolid(nextGroup.color) && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorSolid(nextGroup.color)! }} aria-hidden />}
                  <span className="truncate">{nextGroup.color ? label(nextGroup) : "Uncoloured cards"}</span>
                </span>
              ) : (
                <span>End</span>
              )}
            </div>
          );
        })()}
      </div>

      {/* Tap the bar: the deck's outline, titles only, grouped by section. Tap off it to close,
          tap a title to jump there. */}
      {mapOpen && (
        <div className="absolute inset-0 z-[55] flex items-end bg-black/70 sm:items-center sm:justify-center" onClick={() => setMapOpen(false)}>
          <div
            className="w-full max-h-[80%] overflow-y-auto overscroll-y-contain rounded-t-2xl border border-line2 bg-raised p-3 shadow-2xl sm:max-w-md sm:rounded-2xl"
            style={{ paddingBottom: "calc(1.5rem + var(--safe-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-semibold uppercase tracking-widest text-muted">{deck.title}</div>
              <button type="button" className="btn btn-ghost !min-h-0 !px-2.5 !py-1 text-xs" onClick={() => setMapOpen(false)}>Close</button>
            </div>
            <ol className="space-y-0.5">
              {cards.map((c, i) => {
                const names = deck.section_names ?? {};
                const startsSection = c.color && (i === 0 || cards[i - 1].color !== c.color);
                const sectionName = names[c.color] || CUE_COLORS.find((x) => x.id === c.color)?.label || "";
                const current = i === idx;
                return (
                  <li key={c.id}>
                    {startsSection && (
                      <div className={"flex items-center gap-1.5 px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted " + (i === 0 ? "" : "pt-2")}>
                        <span className="h-2 w-2 rounded-full" style={{ background: colorSolid(c.color)! }} aria-hidden />
                        {sectionName}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => { setMapOpen(false); goTo(i, false); }}
                      className={"flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm " + (current ? "bg-line2 font-semibold text-cream" : "text-cream/85 hover:bg-raised2")}
                      style={colorSolid(c.color) ? { borderLeft: `3px solid ${colorSolid(c.color)}` } : { borderLeft: "3px solid transparent" }}
                    >
                      <span className="w-5 shrink-0 font-mono text-xs text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1">{c.title || "Untitled card"}</span>
                      {current && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-widest text-cream">Now</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}

      {/* Dry run quick editor, over everything; the clock is paused while it's open. */}
      {editing && onSaveCard && (() => {
        const i = cards.findIndex((c) => c.id === editing);
        const card = cards[i];
        if (!card) return null;
        return (
          <CardQuickEdit
            key={card.id}
            card={card}
            index={i}
            total={n}
            onSave={async (patch) => { await onSaveCard(card.id, patch); setEditing(null); }}
            onCancel={() => setEditing(null)}
          />
        );
      })()}
    </div>
  );
}

// Card mode's bullet area: the flexible middle of the card, scrolling on its
// own only when there is more than fits. While there is more below, a fade
// and a "⌄ more" chip say so; both go once you reach the end.
function ScrollableBullets({ bullets }: { bullets: CueBullet[] }) {
  const ref = useRef<HTMLUListElement | null>(null);
  const [more, setMore] = useState(false);
  const check = () => {
    const el = ref.current;
    if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 8);
  };
  // Size changes (rotation, fonts loading, a resize) re-check; scrolling
  // re-checks through React's onScroll below.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bullets.length]);
  return (
    <div className="relative mt-4 min-h-0 flex-1 flex flex-col">
      <ul ref={ref} onScroll={check} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-y-contain" style={{ scrollbarWidth: "none" }}>
        {bullets.map((b) => <CueBulletView key={b.id} bullet={b} size="lg" />)}
      </ul>
      {more && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pt-10 pb-1" style={{ background: "linear-gradient(to bottom, rgba(10,10,10,0), #0A0A0A 70%)" }} aria-hidden>
          <span className="rounded-full bg-line2 px-2.5 py-0.5 text-xs font-semibold text-muted">⌄ more</span>
        </div>
      )}
    </div>
  );
}

const fmt = (secs: number) => `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

// Own component so the 1s tick only re-renders these spans, never the deck.
// Left: elapsed, always muted. Right (when there's a goal): counting down,
// green at the start, sliding through yellow to orange-red over the last
// 10%, then solid bold red once you're over.
function Clocks({ since, goalMinutes, paused = false }: { since: number | null; goalMinutes: number | null; paused?: boolean }) {
  const startRef = useRef<number>(Math.min(since ?? Infinity, Date.now())); // opened ahead of its planned time: starts now
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Paused time (the dry run's quick editor) never counts against the clocks.
  const pausedAtRef = useRef<number | null>(null);
  const pausedTotalRef = useRef(0);
  useEffect(() => {
    if (paused) pausedAtRef.current = Date.now();
    else if (pausedAtRef.current != null) { pausedTotalRef.current += Date.now() - pausedAtRef.current; pausedAtRef.current = null; }
  }, [paused]);
  const pausedNow = pausedAtRef.current != null ? now - pausedAtRef.current : 0;
  const elapsed = Math.max(0, Math.floor((now - startRef.current - pausedTotalRef.current - pausedNow) / 1000));
  const total = (goalMinutes ?? 0) * 60;

  let countdown: React.ReactNode = null;
  if (total > 0) {
    const remaining = total - elapsed;
    const over = remaining < 0;
    const f = Math.max(0, Math.min(1, remaining / total)); // 1 = all the time left, 0 = none
    const hue = Math.round(120 * f);                       // 120 green, 60 yellow, ~12 orange-red at 10%
    countdown = (
      <span
        className={"font-mono tabular-nums " + (over ? "font-bold" : "")}
        style={{ color: over ? "#ef4444" : `hsl(${hue} 85% 55%)` }}
        title={`Goal ${goalMinutes} min`}
      >
        {over ? "-" : ""}{fmt(Math.abs(remaining))}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <span className="font-mono tabular-nums text-muted" title={paused ? "Paused" : "Elapsed"}>{paused ? "⏸ " : ""}{fmt(elapsed)}</span>
      {countdown && <span className="text-tab-off" aria-hidden>·</span>}
      {countdown}
    </span>
  );
}
