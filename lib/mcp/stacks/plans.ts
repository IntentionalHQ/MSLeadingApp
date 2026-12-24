import {
  SECTION_TYPES, parsePlanFields, parseSectionFields, parseSectionList, parseClockMin, formatClockMin, validUuid,
  type PlanFields, type SectionFields,
} from "../planInput";
import { assistantOutlineRules } from "../../outlineRules";
import {
  refuseReferenceWrite, refuseSectionWrite, referenceForAssistant, sectionTextForAssistant, textForAssistant,
  VERSE_TEXT_SECTION_TYPES,
} from "../bibleGuard";
import { asObj, fail, ok, type StackModule, type ToolCtx, type ToolResult } from "./types";

// Lesson plans = "Sundays" in the app (tables itineraries + itinerary_sections).
//
// RULES (docs: the connector plan in CONNECTOR.md)
//   - Nothing is ever deleted. The database refuses a delete from a connector token too.
//   - A plan the assistant creates is always a DRAFT. It never marks one "ready":
//     only a leader does that after reading it. Changing a "ready" plan puts it back to draft.
//   - Scripture wording never passes through here (lib/mcp/bibleGuard.ts).
//   - Cue card decks are not made here; a Cue Cards section is just a timed slot until
//     the cards module links a deck.

type PlanRow = {
  id: string; title: string; lesson_title: string | null; bible_passage: string | null;
  memory_verse: string | null; scheduled_date: string | null; is_template: boolean;
  start_time: string | null; slot_minutes: number | null; status: string | null; deleted_at: string | null;
};
type SectionRow = {
  id: string; itinerary_id: string; position: number; title: string; section_type: string;
  duration_minutes: number | null; instructions: string | null; script: string | null;
  discussion_questions: string | null; notes: string | null; cue_deck_id: string | null;
  chosen_game: string | null; completed: boolean;
};

const PLAN_COLS =
  "id,title,lesson_title,bible_passage,memory_verse,scheduled_date,is_template,start_time,slot_minutes,status,deleted_at";
const SECTION_COLS =
  "id,itinerary_id,position,title,section_type,duration_minutes,instructions,script,discussion_questions,notes,cue_deck_id,chosen_game,completed";

function shapeSections(plan: PlanRow, sections: SectionRow[]) {
  let cursor = parseClockMin(plan.start_time);
  return sections.map((s) => {
    const start = cursor;
    if (cursor !== null) cursor += s.duration_minutes ?? 0;
    return {
      id: s.id,
      position: s.position,
      title: textForAssistant(s.title) ?? "",
      section_type: s.section_type,
      starts_at: start === null ? null : formatClockMin(start),
      duration_minutes: s.duration_minutes,
      instructions: sectionTextForAssistant(s.section_type, "instructions", s.instructions),
      script: sectionTextForAssistant(s.section_type, "script", s.script),
      discussion_questions: sectionTextForAssistant(s.section_type, "discussion_questions", s.discussion_questions),
      notes: sectionTextForAssistant(s.section_type, "notes", s.notes),
      card_deck_id: s.cue_deck_id,
      game: s.chosen_game,
    };
  });
}

function shapePlan(plan: PlanRow, sections: SectionRow[]) {
  const total = sections.reduce((n, s) => n + (s.duration_minutes ?? 0), 0);
  return {
    id: plan.id,
    title: textForAssistant(plan.title) ?? "",
    lesson_title: textForAssistant(plan.lesson_title),
    bible_passage: referenceForAssistant(plan.bible_passage),
    memory_verse: referenceForAssistant(plan.memory_verse),
    scheduled_date: plan.scheduled_date,
    start_time: plan.start_time,
    slot_minutes: plan.slot_minutes,
    status: plan.status ?? "none",
    is_template: plan.is_template,
    total_minutes: total,
    sections: shapeSections(plan, sections),
  };
}

async function loadPlan(
  ctx: ToolCtx, id: string, opts: { forEdit?: boolean } = {}
): Promise<{ plan: PlanRow; sections: SectionRow[] } | ToolResult> {
  if (!validUuid(id)) return fail("plan_id must be an id from list_plans.");
  const { data: plan, error } = await ctx.db.from("itineraries").select(PLAN_COLS).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) return fail("Could not read that plan.");
  if (!plan) return fail("No plan with that id (it may be in the trash).");
  if (opts.forEdit && (plan as PlanRow).is_template) {
    return fail("That is a template. Templates are edited in the app; use copy_from_plan_id in create_plan to start a new plan from it.");
  }
  const { data: secs, error: e2 } = await ctx.db.from("itinerary_sections").select(SECTION_COLS).eq("itinerary_id", id).order("position");
  if (e2) return fail("Could not read that plan's sections.");
  return { plan: plan as PlanRow, sections: (secs ?? []) as SectionRow[] };
}
const isResult = (v: unknown): v is ToolResult => !!v && typeof v === "object" && "ok" in (v as object) && "payload" in (v as object);

// Editing a plan a leader marked "ready" puts it back to draft, so nothing the
// assistant changed is presented as checked.
async function demoteIfReady(ctx: ToolCtx, plan: PlanRow): Promise<boolean> {
  if (plan.status !== "ready") return false;
  await ctx.db.from("itineraries").update({ status: "draft" }).eq("id", plan.id);
  return true;
}

function sectionInsertRow(planId: string, position: number, f: SectionFields) {
  const type = f.section_type ?? "custom";
  return {
    itinerary_id: planId,
    position,
    title: f.title ?? "New Section",
    section_type: type,
    duration_minutes: f.duration_minutes ?? null,
    instructions: f.instructions ?? null,
    script: f.script ?? null,
    discussion_questions: f.discussion_questions ?? null,
    notes: f.notes ?? null,
    chosen_game: type === "group_game" ? "pick_at_time" : null,
    completed: false,
  };
}

async function renumber(ctx: ToolCtx, ordered: { id: string; position: number }[]): Promise<boolean> {
  const changed = ordered.map((s, i) => ({ id: s.id, from: s.position, to: i })).filter((s) => s.from !== s.to);
  const results = await Promise.all(changed.map((s) => ctx.db.from("itinerary_sections").update({ position: s.to }).eq("id", s.id).select("id")));
  return results.every((r) => !r.error && !!r.data && r.data.length === 1);
}

const refuseRef = refuseReferenceWrite;
const refuseText = refuseSectionWrite;

// ChatGPT tends to skip the general instructions, so the rules that matter most
// are repeated on the tools and fields that write an outline.
const FOLLOW_RULES =
  "Call get_outline_rules first and follow it. The leader is the teacher: never add teaching points, applications, analogies or illustrations they did not give or approve, and save teaching content only after they say yes.";

const SECTION_PROPS = {
  title: { type: "string", description: "Section title (defaults to the type's usual name)." },
  section_type: { type: "string", enum: [...SECTION_TYPES], description: "What kind of part of the morning this is." },
  duration_minutes: { type: "integer", minimum: 1, maximum: 240, description: "Minutes. Defaults by type." },
  instructions: { type: "string", description: "What the leader does. Short, plain sentences; never quote Scripture. On a discussion section, begin with 'What stood out to you in that?'" },
  script: { type: "string", description: "Words the leader says. A devotional script is flowing paragraphs in the leader's own voice, built only from what they said or approved, with verse markers like (V21-23); no headings, bullets or speaker labels. NOT allowed on memory_verse, memory_verse_check or bible_reading sections. Never write 'Read Luke 2:1-7' as a sentence: where a passage is read aloud, put the marker [READ: Luke 2:1-7] on its own line." },
  discussion_questions: { type: "string", description: "Backup questions, one per line, grouped SAY / MEAN / DO by passage section, each with a short expected answer in [brackets]. Only from the passage or points the leader approved." },
  notes: { type: "string", description: "Leader's glance notes. On a devotional: short bullets by passage section with verse markers, only summarizing the approved script." },
};
const PLAN_PROPS = {
  title: { type: "string", description: 'Plan title, like "Sunday Dec 28".' },
  lesson_title: { type: "string" },
  bible_passage: { type: "string", description: 'A reference only, like "Luke 15:11-32". Never the verse words.' },
  memory_verse: { type: "string", description: 'A reference only, like "John 3:16". Never the verse words.' },
  scheduled_date: { type: "string", description: "YYYY-MM-DD." },
  start_time: { type: "string", description: 'Like "10:30 AM".' },
  slot_minutes: { type: "integer", minimum: 1, maximum: 300, description: "Length of the whole group slot." },
};

export const PLANS_MODULE: StackModule = {
  stack: "plans",
  tables: ["itineraries", "itinerary_sections"],
  guide: [
    "LESSON PLANS (the app calls them Sundays or Plans). A plan is a title, date, lesson, a Bible passage and memory verse (references only), and an ordered list of timed sections.",
    `Section types: ${SECTION_TYPES.join(", ")}. A typical morning: free_hangout, rules, bible_reading, devotional, discussion, prayer, group_game.`,
    "MAKING AN OUTLINE: before writing or changing outline content, call get_outline_rules and follow it. The leader is the teacher; you only organize what they give you.",
    "Plans you create are always DRAFTS; a leader marks them ready. Editing a ready plan puts it back to draft. You cannot delete plans or sections: if one is wrong, fix it with update_section, or tell the user to remove it in the app.",
    "BIBLE RULE (hard): never write or quote Scripture wording anywhere. Name passages by reference (\"John 3:16\") and describe them in your own words. memory_verse, memory_verse_check and bible_reading sections cannot take a script, and their scripts are hidden from you.",
    "WRITING A DEVOTIONAL: put the words the leader says in the section's `script`, and short glance notes in `notes`. Wherever Scripture should be READ ALOUD, do NOT write the verses; write a marker on its own line like [READ: Luke 2:1-7] so the leader can paste in their own translation when they proofread. Do not supply your own meaning or application; ask the leader for it.",
    "The audience is middle school students (6th-8th grade), led by volunteer leaders. Keep language simple, give each section a sensible duration, and make the total fit the plan's slot.",
    "Before changing a plan, call get_plan so you work from what is really saved. Prefer create_plan with all sections at once; use update_plan, add_section, update_section and reorder_sections for edits.",
  ].join("\n"),
  tools: [
    {
      name: "get_outline_rules",
      description: "The leader's rules for making a Sunday outline (same as the Excel template's READ ME FIRST page). Call this BEFORE planning, writing or changing any outline content.",
      readOnly: true,
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "list_plans",
      description: "List lesson plans (Sundays). which: upcoming (default), past, templates or all. Returns ids, titles, dates, status and total minutes.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: {
          which: { type: "string", enum: ["upcoming", "past", "templates", "all"] },
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
      },
    },
    {
      name: "get_plan",
      description: "Read one lesson plan with all its sections, start times and totals. Scripture wording is always hidden.",
      readOnly: true,
      inputSchema: { type: "object", properties: { plan_id: { type: "string" } }, required: ["plan_id"] },
    },
    {
      name: "create_plan",
      description:
        "Create a new lesson plan as a DRAFT, with its sections in order. Give `sections`, or `copy_from_plan_id` to start from an earlier plan or template (sections are copied, uncompleted). A plan with the same title and date will not be created twice. " + FOLLOW_RULES,
      readOnly: false,
      inputSchema: {
        type: "object",
        properties: {
          ...PLAN_PROPS,
          sections: { type: "array", maxItems: 30, items: { type: "object", properties: SECTION_PROPS } },
          copy_from_plan_id: { type: "string" },
        },
        required: ["title"],
      },
    },
    {
      name: "update_plan",
      description: "Change a plan's own fields (title, lesson, passage, memory verse reference, date, start time, slot). Send only what changes; null clears a field. Cannot change status or delete.",
      readOnly: false,
      inputSchema: { type: "object", properties: { plan_id: { type: "string" }, ...PLAN_PROPS }, required: ["plan_id"] },
    },
    {
      name: "add_section",
      description: "Add a section to a plan. position is 0-based; omit it to add at the end. " + FOLLOW_RULES,
      readOnly: false,
      inputSchema: {
        type: "object",
        properties: { plan_id: { type: "string" }, position: { type: "integer", minimum: 0 }, ...SECTION_PROPS },
        required: ["plan_id"],
      },
    },
    {
      name: "update_section",
      description: "Change one section. Send only what changes; null clears a text field. " + FOLLOW_RULES,
      readOnly: false,
      inputSchema: { type: "object", properties: { section_id: { type: "string" }, ...SECTION_PROPS }, required: ["section_id"] },
    },
    {
      name: "reorder_sections",
      description: "Set the order of a plan's sections. section_ids must list EVERY section of the plan exactly once, in the new order.",
      readOnly: false,
      inputSchema: {
        type: "object",
        properties: { plan_id: { type: "string" }, section_ids: { type: "array", items: { type: "string" } } },
        required: ["plan_id", "section_ids"],
      },
    },
  ],

  async call(name, rawArgs, ctx): Promise<ToolResult | null> {
    const args = asObj(rawArgs);

    if (name === "get_outline_rules") return ok({ rules: assistantOutlineRules() });

    if (name === "list_plans") {
      const which = typeof args.which === "string" ? args.which : "upcoming";
      if (!["upcoming", "past", "templates", "all"].includes(which)) return fail("which must be upcoming, past, templates or all.");
      const limit = typeof args.limit === "number" && args.limit >= 1 && args.limit <= 50 ? Math.floor(args.limit) : 20;
      let q = ctx.db.from("itineraries").select(PLAN_COLS).is("deleted_at", null);
      if (which === "templates") q = q.eq("is_template", true).order("created_at", { ascending: false });
      else {
        if (which !== "all") q = q.eq("is_template", false);
        if (which === "upcoming") q = q.gte("scheduled_date", ctx.today).order("scheduled_date", { ascending: true });
        else q = q.order("scheduled_date", { ascending: false, nullsFirst: false });
      }
      const { data, error } = await q.limit(limit);
      if (error) return fail("Could not read the plans.");
      const plans = (data ?? []) as PlanRow[];
      const mins: Record<string, { n: number; total: number }> = {};
      if (plans.length) {
        const { data: secs } = await ctx.db.from("itinerary_sections").select("itinerary_id,duration_minutes").in("itinerary_id", plans.map((p) => p.id));
        for (const s of (secs ?? []) as { itinerary_id: string; duration_minutes: number | null }[]) {
          const m = (mins[s.itinerary_id] ??= { n: 0, total: 0 });
          m.n += 1; m.total += s.duration_minutes ?? 0;
        }
      }
      return ok({
        today: ctx.today,
        plans: plans.map((p) => ({
          id: p.id, title: textForAssistant(p.title) ?? "", lesson_title: textForAssistant(p.lesson_title),
          bible_passage: referenceForAssistant(p.bible_passage),
          scheduled_date: p.scheduled_date, status: p.status ?? "none", is_template: p.is_template,
          sections: mins[p.id]?.n ?? 0, total_minutes: mins[p.id]?.total ?? 0,
        })),
      });
    }

    if (name === "get_plan") {
      const loaded = await loadPlan(ctx, String(args.plan_id ?? ""));
      if (isResult(loaded)) return loaded;
      return ok(shapePlan(loaded.plan, loaded.sections));
    }

    if (name === "create_plan") {
      const f = parsePlanFields(args, refuseRef, { titleRequired: true });
      if (!f.ok) return fail(f.error);
      let sections: SectionFields[] = [];
      if ("sections" in args && args.sections !== undefined) {
        const s = parseSectionList(args.sections, refuseText);
        if (!s.ok) return fail(s.error);
        sections = s.value;
      }
      const copyFrom = args.copy_from_plan_id;
      if (copyFrom !== undefined && sections.length) return fail("Give either sections or copy_from_plan_id, not both.");
      if (copyFrom !== undefined && !validUuid(copyFrom)) return fail("copy_from_plan_id must be an id from list_plans.");

      // Retry guard: the same title on the same date is the same plan.
      let dup = ctx.db.from("itineraries").select("id").is("deleted_at", null).eq("is_template", false).eq("title", f.value.title!);
      dup = f.value.scheduled_date ? dup.eq("scheduled_date", f.value.scheduled_date) : dup.is("scheduled_date", null);
      const { data: existing } = await dup.limit(1);
      if (existing && existing.length) {
        return fail("A plan with that title and date already exists. Use get_plan and the edit tools on it instead.", { existing_plan_id: (existing[0] as { id: string }).id });
      }

      let copied: SectionRow[] = [];
      if (copyFrom) {
        const src = await loadPlan(ctx, copyFrom as string);
        if (isResult(src)) return src;
        copied = src.sections;
      }

      const { data: row, error } = await ctx.db.from("itineraries").insert({
        title: f.value.title,
        lesson_title: f.value.lesson_title ?? null,
        bible_passage: f.value.bible_passage ?? null,
        memory_verse: f.value.memory_verse ?? null,
        scheduled_date: f.value.scheduled_date ?? null,
        start_time: f.value.start_time ?? null,
        slot_minutes: f.value.slot_minutes ?? null,
        is_template: false,
        status: "draft",
      }).select(PLAN_COLS).single();
      if (error || !row) return fail("Could not create the plan.");
      const plan = row as PlanRow;

      let rows: Record<string, unknown>[] = [];
      if (copied.length) {
        rows = copied.map((s, i) => ({
          itinerary_id: plan.id, position: i, title: s.title, section_type: s.section_type,
          duration_minutes: s.duration_minutes, instructions: s.instructions, script: s.script,
          discussion_questions: s.discussion_questions, notes: s.notes, chosen_game: s.chosen_game,
          cue_deck_id: s.cue_deck_id, completed: false,
        }));
      } else rows = sections.map((s, i) => sectionInsertRow(plan.id, i, s));

      if (rows.length) {
        const { error: e2 } = await ctx.db.from("itinerary_sections").insert(rows);
        if (e2) {
          return fail("The plan was created but its sections could not be saved. Use add_section to add them.", { plan_id: plan.id });
        }
      }
      const reread = await loadPlan(ctx, plan.id);
      if (isResult(reread)) return ok({ created: true, plan_id: plan.id });
      return ok({ created: true, status: "draft", plan: shapePlan(reread.plan, reread.sections) });
    }

    if (name === "update_plan") {
      const loaded = await loadPlan(ctx, String(args.plan_id ?? ""), { forEdit: true });
      if (isResult(loaded)) return loaded;
      const f = parsePlanFields(args, refuseRef, { titleRequired: false });
      if (!f.ok) return fail(f.error);
      const patch: PlanFields = f.value;
      if (Object.keys(patch).length === 0) return fail("Nothing to change: send at least one field.");
      // A ready plan goes back to draft IN THE SAME WRITE: the database refuses any connector edit that leaves it ready.
      const demoted = loaded.plan.status === "ready";
      const { data: upd, error } = await ctx.db.from("itineraries").update(demoted ? { ...patch, status: "draft" } : patch).eq("id", loaded.plan.id).select("id");
      if (error || !upd || upd.length !== 1) return fail("Could not save that change.");
      const re = await loadPlan(ctx, loaded.plan.id);
      if (isResult(re)) return re;
      return ok({ saved: true, put_back_to_draft: demoted, plan: shapePlan(re.plan, re.sections) });
    }

    if (name === "add_section") {
      const loaded = await loadPlan(ctx, String(args.plan_id ?? ""), { forEdit: true });
      if (isResult(loaded)) return loaded;
      const f = parseSectionFields(args, refuseText, { creating: true });
      if (!f.ok) return fail(f.error);
      if (loaded.sections.length >= 30) return fail("A plan can have at most 30 sections.");
      const at = typeof args.position === "number" && Number.isInteger(args.position) && args.position >= 0
        ? Math.min(args.position, loaded.sections.length) : loaded.sections.length;
      const { data: ins, error } = await ctx.db.from("itinerary_sections")
        .insert(sectionInsertRow(loaded.plan.id, loaded.sections.length, f.value)).select("id").single();
      if (error || !ins) return fail("Could not add the section.");
      const newId = (ins as { id: string }).id;
      const order = loaded.sections.map((s) => ({ id: s.id, position: s.position }));
      order.splice(at, 0, { id: newId, position: loaded.sections.length });
      if (!(await renumber(ctx, order))) return fail("The section was added but the order could not be saved. Call get_plan, then reorder_sections.", { added_section_id: newId });
      const demoted = await demoteIfReady(ctx, loaded.plan);
      const re = await loadPlan(ctx, loaded.plan.id);
      if (isResult(re)) return re;
      return ok({ added_section_id: newId, put_back_to_draft: demoted, plan: shapePlan(re.plan, re.sections) });
    }

    if (name === "update_section") {
      const sid = args.section_id;
      if (!validUuid(sid)) return fail("section_id must be an id from get_plan.");
      const { data: cur } = await ctx.db.from("itinerary_sections").select(SECTION_COLS).eq("id", sid).maybeSingle();
      if (!cur) return fail("No section with that id.");
      const section = cur as SectionRow;
      const loaded = await loadPlan(ctx, section.itinerary_id, { forEdit: true });
      if (isResult(loaded)) return loaded; // the plan is in the trash, or unreadable
      const f = parseSectionFields(args, refuseText, { creating: false, existingType: section.section_type as (typeof SECTION_TYPES)[number] });
      if (!f.ok) return fail(f.error);
      const patch: Record<string, unknown> = { ...f.value };
      // The script of a verse-type section is hidden because of its TYPE. Changing the type away would
      // unhide whatever verse wording a leader stored there, so that change is refused while a script exists.
      if (patch.section_type && !VERSE_TEXT_SECTION_TYPES.includes(patch.section_type as string)
          && VERSE_TEXT_SECTION_TYPES.includes(section.section_type) && section.script?.trim()) {
        return fail("This section holds a script the assistant can't see. Its type can only be changed in the app.");
      }
      if (patch.section_type === "group_game" && !section.chosen_game) patch.chosen_game = "pick_at_time";
      if (Object.keys(patch).length === 0) return fail("Nothing to change: send at least one field.");
      const { error } = await ctx.db.from("itinerary_sections").update(patch).eq("id", section.id);
      if (error) return fail("Could not save that change.");
      const demoted = await demoteIfReady(ctx, loaded.plan);
      const re = await loadPlan(ctx, loaded.plan.id);
      if (isResult(re)) return re;
      return ok({ saved: true, put_back_to_draft: demoted, plan: shapePlan(re.plan, re.sections) });
    }

    if (name === "reorder_sections") {
      const loaded = await loadPlan(ctx, String(args.plan_id ?? ""), { forEdit: true });
      if (isResult(loaded)) return loaded;
      const ids = args.section_ids;
      if (!Array.isArray(ids) || ids.some((i) => !validUuid(i))) return fail("section_ids must be a list of section ids from get_plan.");
      const have = new Set(loaded.sections.map((s) => s.id));
      if (ids.length !== have.size || new Set(ids).size !== ids.length || ids.some((i: string) => !have.has(i))) {
        return fail("section_ids must list every section of this plan exactly once.");
      }
      const byId = new Map(loaded.sections.map((s) => [s.id, s]));
      if (!(await renumber(ctx, (ids as string[]).map((id) => ({ id, position: byId.get(id)!.position }))))) return fail("Could not save the new order. Call get_plan to see what is saved.");
      const demoted = await demoteIfReady(ctx, loaded.plan);
      const re = await loadPlan(ctx, loaded.plan.id);
      if (isResult(re)) return re;
      return ok({ saved: true, put_back_to_draft: demoted, plan: shapePlan(re.plan, re.sections) });
    }

    return null;
  },
};
