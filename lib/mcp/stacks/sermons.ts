import { parseFields, shapeRow, schemaProps, type Spec } from "../fieldKit";
import { validUuid } from "../planInput";
import { GUARD } from "./guards";
import { asObj, fail, ok, type StackModule, type ToolResult } from "./types";

// Sermon series planning (tables sermon_series + sermon_weeks). Staff-only in
// the app, so this works only because the connector is admin-only. Passages are
// REFERENCES, never Scripture wording. Nothing here deletes.

const SERIES: Spec = {
  title: { kind: "text", required: true, max: 120, label: "Series title" },
  summary: { kind: "text", max: 2000, label: "What the series is about" },
};
const WEEK: Spec = {
  week_date: { kind: "date", required: true, label: "Date of the Sunday" },
  title: { kind: "text", max: 160, label: "Week title" },
  passage: { kind: "ref", max: 80, label: "Passage" },
  big_idea: { kind: "text", max: 500, label: "The big idea" },
  speaker: { kind: "text", max: 80, label: "Speaker" },
  notes: { kind: "text", max: 4000, label: "Notes" },
};
const SERIES_COLS = "id,title,summary,created_at,updated_at";
const WEEK_COLS = "id,series_id,week_date,title,passage,big_idea,speaker,notes";

// The columns are NOT NULL default '' in the database: send '' to clear, never null.
const blank = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? "" : v]));

async function readSeries(ctx: Parameters<StackModule["call"]>[2], id: string) {
  const { data: s, error } = await ctx.db.from("sermon_series").select(SERIES_COLS).eq("id", id).maybeSingle();
  if (error) return null;
  if (!s) return null;
  const { data: w } = await ctx.db.from("sermon_weeks").select(WEEK_COLS).eq("series_id", id).order("week_date");
  const row = s as Record<string, unknown>;
  return {
    id: row.id,
    ...shapeRow(row, SERIES, GUARD),
    weeks: ((w ?? []) as Record<string, unknown>[]).map((r) => ({ id: r.id, ...shapeRow(r, WEEK, GUARD) })),
  };
}

export const SERMONS_MODULE: StackModule = {
  stack: "sermons",
  tables: ["sermon_series", "sermon_weeks"],
  guide: [
    "SERMON SERIES. A series (title, summary) has weeks: a date, title, passage (a REFERENCE like \"Romans 8:1-17\"), big idea, speaker and notes. Use it to plan months ahead.",
    "Passages are references only. Never write Scripture wording into any sermon field. You cannot delete series or weeks; fix them by editing.",
    "To plan a series: create_sermon_series with its weeks in one call, then read it back with get_sermon_series.",
  ].join("\n"),
  tools: [
    { name: "list_sermon_series", readOnly: true, description: "List sermon series with their date range and number of weeks.", inputSchema: { type: "object", properties: {} } },
    { name: "get_sermon_series", readOnly: true, description: "Read one series with all its weeks.", inputSchema: { type: "object", properties: { series_id: { type: "string" } }, required: ["series_id"] } },
    {
      name: "create_sermon_series", readOnly: false,
      description: "Create a sermon series, optionally with its weeks. The same title is not created twice.",
      inputSchema: { type: "object", properties: { ...schemaProps(SERIES), weeks: { type: "array", maxItems: 60, items: { type: "object", properties: schemaProps(WEEK), required: ["week_date"] } } }, required: ["title"] },
    },
    { name: "update_sermon_series", readOnly: false, description: "Change a series' title or summary.", inputSchema: { type: "object", properties: { series_id: { type: "string" }, ...schemaProps(SERIES) }, required: ["series_id"] } },
    { name: "add_sermon_week", readOnly: false, description: "Add a week to a series.", inputSchema: { type: "object", properties: { series_id: { type: "string" }, ...schemaProps(WEEK) }, required: ["series_id", "week_date"] } },
    { name: "update_sermon_week", readOnly: false, description: "Change one week. Send only what changes; null clears a field.", inputSchema: { type: "object", properties: { week_id: { type: "string" }, ...schemaProps(WEEK) }, required: ["week_id"] } },
  ],

  async call(name, rawArgs, ctx): Promise<ToolResult | null> {
    const args = asObj(rawArgs);

    if (name === "list_sermon_series") {
      const { data, error } = await ctx.db.from("sermon_series").select(SERIES_COLS).order("created_at", { ascending: false }).limit(50);
      if (error) return fail("Could not read the series.");
      const rows = (data ?? []) as Record<string, unknown>[];
      const stats: Record<string, { n: number; first: string; last: string }> = {};
      if (rows.length) {
        const { data: w } = await ctx.db.from("sermon_weeks").select("series_id,week_date").in("series_id", rows.map((r) => r.id as string));
        for (const x of (w ?? []) as { series_id: string; week_date: string }[]) {
          const s = (stats[x.series_id] ??= { n: 0, first: x.week_date, last: x.week_date });
          s.n += 1; if (x.week_date < s.first) s.first = x.week_date; if (x.week_date > s.last) s.last = x.week_date;
        }
      }
      return ok({ series: rows.map((r) => ({ id: r.id, ...shapeRow(r, SERIES, GUARD), weeks: stats[r.id as string]?.n ?? 0, first_week: stats[r.id as string]?.first ?? null, last_week: stats[r.id as string]?.last ?? null })) });
    }

    if (name === "get_sermon_series") {
      if (!validUuid(args.series_id)) return fail("series_id must be an id from list_sermon_series.");
      const s = await readSeries(ctx, args.series_id);
      return s ? ok(s) : fail("No series with that id.");
    }

    if (name === "create_sermon_series") {
      const f = parseFields(args, SERIES, GUARD, { creating: true, ignore: ["weeks"] });
      if (!f.ok) return fail(f.error);
      let weeks: Record<string, unknown>[] = [];
      if (args.weeks !== undefined) {
        if (!Array.isArray(args.weeks) || args.weeks.length > 60) return fail("weeks must be a list of at most 60.");
        for (let i = 0; i < args.weeks.length; i++) {
          const w = parseFields(args.weeks[i], WEEK, GUARD, { creating: true });
          if (!w.ok) return fail(`Week ${i + 1}: ${w.error}`);
          weeks.push(w.value);
        }
      }
      const { data: dup } = await ctx.db.from("sermon_series").select("id").eq("title", f.value.title as string).limit(1);
      if (dup && dup.length) return fail("A series with that title already exists. Use get_sermon_series and the edit tools.", { existing_series_id: (dup[0] as { id: string }).id });
      const { data: row, error } = await ctx.db.from("sermon_series").insert(blank(f.value)).select("id").single();
      if (error || !row) return fail("Could not create the series.");
      const id = (row as { id: string }).id;
      if (weeks.length) {
        const { error: e2 } = await ctx.db.from("sermon_weeks").insert(weeks.map((w) => ({ series_id: id, ...blank(w) })));
        if (e2) return fail("The series was created but its weeks could not be saved. Use add_sermon_week.", { series_id: id });
      }
      return ok({ created: true, series: await readSeries(ctx, id) });
    }

    if (name === "update_sermon_series") {
      if (!validUuid(args.series_id)) return fail("series_id must be an id from list_sermon_series.");
      const f = parseFields(args, SERIES, GUARD, { creating: false, ignore: ["series_id"] });
      if (!f.ok) return fail(f.error);
      if (!Object.keys(f.value).length) return fail("Nothing to change: send at least one field.");
      const { data, error } = await ctx.db.from("sermon_series").update(blank(f.value)).eq("id", args.series_id).select("id");
      if (error) return fail("Could not save that change.");
      if (!data || !data.length) return fail("No series with that id.");
      return ok({ saved: true, series: await readSeries(ctx, args.series_id) });
    }

    if (name === "add_sermon_week") {
      if (!validUuid(args.series_id)) return fail("series_id must be an id from list_sermon_series.");
      const f = parseFields(args, WEEK, GUARD, { creating: true, ignore: ["series_id"] });
      if (!f.ok) return fail(f.error);
      const { data: s } = await ctx.db.from("sermon_series").select("id").eq("id", args.series_id).maybeSingle();
      if (!s) return fail("No series with that id.");
      const { data: dup } = await ctx.db.from("sermon_weeks").select("id").eq("series_id", args.series_id).eq("week_date", f.value.week_date as string).limit(1);
      if (dup && dup.length) return fail("That series already has a week on that date. Use update_sermon_week.", { existing_week_id: (dup[0] as { id: string }).id });
      const { error } = await ctx.db.from("sermon_weeks").insert({ series_id: args.series_id, ...blank(f.value) });
      if (error) return fail("Could not add the week.");
      return ok({ added: true, series: await readSeries(ctx, args.series_id) });
    }

    if (name === "update_sermon_week") {
      if (!validUuid(args.week_id)) return fail("week_id must be an id from get_sermon_series.");
      const f = parseFields(args, WEEK, GUARD, { creating: false, ignore: ["week_id"] });
      if (!f.ok) return fail(f.error);
      if (!Object.keys(f.value).length) return fail("Nothing to change: send at least one field.");
      const { data, error } = await ctx.db.from("sermon_weeks").update(blank(f.value)).eq("id", args.week_id).select("series_id");
      if (error) return fail("Could not save that change.");
      if (!data || !data.length) return fail("No week with that id.");
      return ok({ saved: true, series: await readSeries(ctx, (data[0] as { series_id: string }).series_id) });
    }
    return null;
  },
};
