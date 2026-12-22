"use client";
import { useCallback, useEffect, useRef } from "react";

// A textarea that grows to fit its content (no inner scrollbar) so long
// scripts and discussion questions are readable while editing. Accepts every
// normal textarea prop; `rows` sets the minimum height.
//
// saveOnLeave: onBlur is a save. React doesn't blur a field it removes, so
// text typed and then left by Android back, a swipe back, or a screen change
// such as Lead's Next Section was lost. With this set, unsaved text is also
// handed to onBlur when the field goes away, the page is hidden, or the app
// is put away.
export default function AutoTextarea(props: React.ComponentPropsWithRef<"textarea"> & { saveOnLeave?: boolean }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const { onInput, onBlur, className = "", ref: outerRef, saveOnLeave, ...rest } = props;
  const lastEl = useRef<HTMLTextAreaElement | null>(null); // kept after React detaches the ref
  const saved = useRef<string | null>(null);             // the value onBlur last saw
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  // A caller's ref (React 19 passes it as a prop) gets the element too.
  const setRef = (el: HTMLTextAreaElement | null) => {
    ref.current = el;
    if (el) { lastEl.current = el; if (saved.current === null) saved.current = el.value; }
    if (typeof outerRef === "function") outerRef(el);
    else if (outerRef) (outerRef as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
  };

  // Full measure: collapse, read scrollHeight, set. Collapsing shortens the
  // page for a frame and the browser scrolls to compensate, so pin the scroll
  // position across it. Only used on mount and on blur.
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const x = window.scrollX, y = window.scrollY;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
    if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
  }, []);

  // While typing only ever grow. Growing never moves the caret or the page;
  // shrinking waits for blur so a backspace can't cause a jump.
  const grow = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight + 2}px`;
  }, []);

  // Fit on mount and whenever the initial value changes (e.g. section remount).
  useEffect(() => { fit(); }, [fit, props.defaultValue, props.value]);

  useEffect(() => {
    if (!saveOnLeave) return;
    const flush = () => {
      const el = lastEl.current;
      if (!el || el.value === saved.current) return;
      saved.current = el.value;
      onBlurRef.current?.({ target: el, currentTarget: el } as unknown as React.FocusEvent<HTMLTextAreaElement>);
    };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush(); // removed from the screen with text not yet saved
    };
  }, [saveOnLeave]);

  return (
    <textarea
      {...rest}
      ref={setRef}
      className={`resize-none overflow-hidden ${className}`}
      onInput={(e) => { grow(); onInput?.(e); }}
      onBlur={(e) => { fit(); saved.current = e.target.value; onBlur?.(e); }}
    />
  );
}
