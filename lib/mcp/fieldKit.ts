// Declarative field checks for the sermon, card and question tools. PURE (no
// imports): the Bible wall's checks are passed in as `guard`, so every text
// field of every table goes through them without each tool remembering to.

export type FieldSpec = {
  kind: "text" | "ref" | "enum" | "int" | "num" | "bool" | "date" | "strlist";
  label?: string;
  required?: boolean;      // must be present and non-empty when creating
  notNull?: boolean;       // the column is NOT NULL with a default: leave it out to get the default, never clear it
  emptyAs?: string;        // clearing sets this instead of null (for NOT NULL text columns)
  max?: number;            // text length / strlist item length
  values?: readonly string[];
  min?: number;            // int / num bounds, strlist item count (as maxItems below)
  maxN?: number;
  maxItems?: number;
};
export type Spec = Record<string, FieldSpec>;

export type Guard = {
  refuseText: (field: string, v: string | null | undefined) => string | null;
  refuseRef: (field: string, v: string | null | undefined) => string | null;
  mask: (v: string | null | undefined) => string | null;
  maskRef: (v: string | null | undefined) => string | null;
};

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

export function parseFields(
  raw: unknown,
  spec: Spec,
  guard: Guard,
  opts: { creating: boolean; ignore?: readonly string[] }
): Parsed<Record<string, unknown>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Expected an object.");
  const src = raw as Record<string, unknown>;
  const ignore = new Set(opts.ignore ?? []);
  for (const k of Object.keys(src)) {
    if (!(k in spec) && !ignore.has(k)) return fail(`Unknown field "${k}". Allowed: ${Object.keys(spec).join(", ")}.`);
  }
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(spec)) {
    if (!(name in src)) {
      if (opts.creating && f.required) return fail(`${name} is required.`);
      continue;
    }
    const v = src[name];
    const empty = v === null || v === "";
    if (empty) {
      if (f.required || f.notNull) return fail(`${name} can't be cleared.`);
      out[name] = f.emptyAs !== undefined ? f.emptyAs : null;
      continue;
    }
    switch (f.kind) {
      case "text":
      case "ref": {
        if (typeof v !== "string") return fail(`${name} must be text.`);
        const t = v.trim();
        const max = f.max ?? 500;
        if (t.length > max) return fail(`${name} is too long (max ${max} characters).`);
        const why = f.kind === "ref" ? guard.refuseRef(name, t) : guard.refuseText(name, t);
        if (why) return fail(why);
        out[name] = t;
        break;
      }
      case "enum":
        if (typeof v !== "string" || !f.values!.includes(v)) return fail(`${name} must be one of: ${f.values!.join(", ")}.`);
        out[name] = v;
        break;
      case "int":
        if (typeof v !== "number" || !Number.isInteger(v) || v < (f.min ?? 0) || v > (f.maxN ?? 1_000_000))
          return fail(`${name} must be a whole number from ${f.min ?? 0} to ${f.maxN ?? 1_000_000}.`);
        out[name] = v;
        break;
      case "num":
        if (typeof v !== "number" || !Number.isFinite(v) || v < (f.min ?? -1e12) || v > (f.maxN ?? 1e12))
          return fail(`${name} must be a number.`);
        out[name] = v;
        break;
      case "bool":
        if (typeof v !== "boolean") return fail(`${name} must be true or false.`);
        out[name] = v;
        break;
      case "date":
        if (typeof v !== "string" || !validDate(v.trim())) return fail(`${name} must be a real date like 2026-12-27.`);
        out[name] = v.trim();
        break;
      case "strlist": {
        if (!Array.isArray(v)) return fail(`${name} must be a list of text.`);
        if (v.length > (f.maxItems ?? 20)) return fail(`${name} can have at most ${f.maxItems ?? 20} items.`);
        const items: string[] = [];
        for (const item of v) {
          if (typeof item !== "string" || !item.trim()) return fail(`${name} items must be non-empty text.`);
          const t = item.trim();
          if (t.length > (f.max ?? 200)) return fail(`${name} items are too long (max ${f.max ?? 200} characters).`);
          const why = guard.refuseText(name, t);
          if (why) return fail(why);
          items.push(t);
        }
        out[name] = items;
        break;
      }
    }
  }
  return { ok: true, value: out };
}

/** A row as the assistant may see it: every text field through the Bible wall. */
export function shapeRow(row: Record<string, unknown>, spec: Spec, guard: Guard): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(spec)) {
    const v = row[name];
    if (v === undefined) continue;
    if (f.kind === "text") out[name] = guard.mask(v as string | null);
    else if (f.kind === "ref") out[name] = guard.maskRef(v as string | null);
    else if (f.kind === "strlist") out[name] = Array.isArray(v) ? v.map((s) => guard.mask(String(s))) : v;
    else out[name] = v;
  }
  return out;
}

/** JSON-schema properties for the tool's input, built from the spec. */
export function schemaProps(spec: Spec): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(spec)) {
    const d = f.label ?? name;
    if (f.kind === "enum") props[name] = { type: "string", enum: [...f.values!], description: d };
    else if (f.kind === "int") props[name] = { type: "integer", minimum: f.min ?? 0, maximum: f.maxN ?? 1_000_000, description: d };
    else if (f.kind === "num") props[name] = { type: "number", description: d };
    else if (f.kind === "bool") props[name] = { type: "boolean", description: d };
    else if (f.kind === "strlist") props[name] = { type: "array", maxItems: f.maxItems ?? 20, items: { type: "string" }, description: d };
    else if (f.kind === "date") props[name] = { type: "string", description: `${d} (YYYY-MM-DD)` };
    else if (f.kind === "ref") props[name] = { type: "string", description: `${d}. A reference only, like "John 3:16"; never the verse words.` };
    else props[name] = { type: "string", description: d };
  }
  return props;
}
