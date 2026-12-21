import { parseFields, shapeRow, schemaProps, type Spec } from "../fieldKit";
import { validUuid } from "../planInput";
import { GUARD } from "./guards";
import { asObj, fail, ok, type StackModule, type ToolResult } from "./types";

// The game question banks. One generic set of tools over six banks, each
// described by a spec. Nothing is deleted: a question is retired with
// active=false (the games skip inactive ones). Every text field goes through the
// Bible wall; "reference" fields hold citations only.

const DIFF = ["easy", "medium", "hard"] as const;
const TESTAMENT = ["OT", "NT"] as const;

type Bank = {
  table: string;
  label: string;      // what the games call it
  search: string;     // the column "search" looks in
  spec: Spec;
  order: string;
};

const BANKS: Record<string, Bank> = {
  baseball: {
    table: "questions", label: "Bible Baseball questions", search: "text", order: "created_at",
    spec: {
      text: { kind: "text", required: true, max: 500, label: "The question" },
      correct_answer: { kind: "text", required: true, max: 300 },
      difficulty: { kind: "enum", values: ["single", "double", "triple", "home_run"], required: true },
      format: { kind: "enum", notNull: true, values: ["multiple_choice", "open_answer"], label: "multiple_choice needs 4 choices" },
      choices: { kind: "strlist", max: 200, maxItems: 4, label: 'Four choices prefixed "A) ", "B) ", "C) ", "D) "' },
      testament: { kind: "enum", values: TESTAMENT },
      topic: { kind: "text", max: 120 },
      source: { kind: "text", max: 200 },
      active: { kind: "bool", notNull: true },
    },
  },
  guess_the_fake: {
    table: "gtf_questions", label: "Guess the Fake rounds (3 statements, 1 lie)", search: "topic", order: "created_at",
    spec: {
      topic: { kind: "text", required: true, max: 120, label: "Topic (must be unique)" },
      difficulty: { kind: "enum", values: DIFF, notNull: true },
      testament: { kind: "enum", values: TESTAMENT },
      statement_1: { kind: "text", required: true, max: 300 },
      statement_2: { kind: "text", required: true, max: 300 },
      statement_3: { kind: "text", required: true, max: 300 },
      fake_index: { kind: "int", min: 1, maxN: 3, required: true, label: "Which statement (1-3) is the lie" },
      explanation: { kind: "text", max: 500 },
      reference: { kind: "ref", max: 80 },
      context: { kind: "text", max: 800 },
      active: { kind: "bool", notNull: true },
    },
  },
  true_false: {
    table: "tf_questions", label: "True or False statements", search: "statement", order: "created_at",
    spec: {
      statement: { kind: "text", required: true, max: 300, label: "The statement (must be unique)" },
      answer: { kind: "bool", required: true, label: "true if the statement is TRUE" },
      difficulty: { kind: "enum", values: DIFF, notNull: true },
      testament: { kind: "enum", values: TESTAMENT },
      reference: { kind: "ref", max: 80 },
      explanation: { kind: "text", max: 500 },
      active: { kind: "bool", notNull: true },
    },
  },
  verse_hunt: {
    table: "verse_hunt_prompts", label: "Verse Hunt prompts", search: "text", order: "created_at",
    spec: {
      text: { kind: "text", required: true, max: 300, label: "The prompt (must be unique)" },
      difficulty: { kind: "enum", values: DIFF, notNull: true },
      hint: { kind: "text", max: 300, label: "Hint for the judge. A reference, not verse words" },
      books: { kind: "text", max: 200, label: "Recommended books to start in" },
      active: { kind: "bool", notNull: true },
    },
  },
  charades_pictionary: {
    table: "game_prompts", label: "Pictionary / Taboo / charades prompts", search: "text", order: "created_at",
    spec: {
      text: { kind: "text", required: true, max: 120, label: 'The answer, like "Noah\'s Ark"' },
      category: { kind: "enum", notNull: true, values: ["person", "place", "object", "story", "theme", "other"] },
      difficulty: { kind: "enum", values: DIFF, notNull: true },
      banned_words: { kind: "strlist", max: 40, maxItems: 10, label: "Words you can't say (Taboo)" },
      testament: { kind: "enum", values: TESTAMENT },
      hint: { kind: "text", max: 200 },
      active: { kind: "bool", notNull: true },
    },
  },
  price_is_right: {
    table: "pir_questions", label: "Bible Price Is Right questions", search: "question", order: "created_at",
    spec: {
      question: { kind: "text", required: true, max: 400 },
      host_answer: { kind: "text", max: 300, label: 'What the host says, like "About 75 pounds"' },
      accepted_answer: { kind: "text", max: 200, label: 'Range that counts, like "70-80 lb"' },
      numeric_target: { kind: "num", label: "The number to guess" },
      unit: { kind: "text", max: 40 },
      category: { kind: "text", max: 80 },
      background: { kind: "text", max: 800 },
      reference_1: { kind: "ref", max: 80 },
      reference_2: { kind: "ref", max: 80 },
      fact_type: { kind: "text", max: 80 },
      source_url: { kind: "text", max: 300 },
      active: { kind: "bool", notNull: true },
    },
  },
};
const BANK_IDS = Object.keys(BANKS);

const bankOf = (args: Record<string, unknown>): Bank | string =>
  typeof args.bank === "string" && BANKS[args.bank] ? BANKS[args.bank] : `bank must be one of: ${BANK_IDS.join(", ")}.`;

function checkBaseball(v: Record<string, unknown>, existing?: Record<string, unknown>): string | null {
  const format = (v.format ?? existing?.format ?? "multiple_choice") as string;
  const choices = ("choices" in v ? v.choices : existing?.choices) as string[] | null | undefined;
  if (format === "multiple_choice" && (!choices || choices.length !== 4)) return "A multiple_choice question needs exactly 4 choices.";
  if (format === "open_answer" && choices && choices.length) return "An open_answer question has no choices.";
  return null;
}

export const QUESTIONS_MODULE: StackModule = {
  stack: "questions",
  tables: ["questions", "gtf_questions", "tf_questions", "verse_hunt_prompts", "game_prompts", "pir_questions"],
  guide: [
    `GAME QUESTION BANKS. Banks: ${BANK_IDS.map((b) => `${b} (${BANKS[b].label})`).join("; ")}. The games draw from these.`,
    "Use list_question_banks to see counts and the fields each bank takes, list_questions to search and read, add_question and update_question to write. You cannot delete: retire a question with update_question active=false.",
    "Write for 6th-8th graders. Keep answers unambiguous, and always check what already exists (list_questions with search) before adding, so you don't create near-duplicates.",
    "BIBLE RULE: questions may name passages by reference, but never quote Scripture wording in any field. Describe what happened in your own words (\"Jonah spent three days inside the fish\").",
  ].join("\n"),
  tools: [
    { name: "list_question_banks", readOnly: true, description: "List the six question banks with how many active and inactive questions each holds, and the fields each takes.", inputSchema: { type: "object", properties: {} } },
    {
      name: "list_questions", readOnly: true,
      description: "Read questions from one bank. search matches the main text. Returns up to 50 at a time; use offset to page.",
      inputSchema: { type: "object", properties: { bank: { type: "string", enum: BANK_IDS }, search: { type: "string" }, active: { type: "boolean", description: "Omit for both." }, limit: { type: "integer", minimum: 1, maximum: 50 }, offset: { type: "integer", minimum: 0 } }, required: ["bank"] },
    },
    {
      name: "add_question", readOnly: false,
      description: "Add one question to a bank. The bank's required fields must be given (see list_question_banks). Duplicates of unique fields are refused.",
      inputSchema: { type: "object", properties: { bank: { type: "string", enum: BANK_IDS }, fields: { type: "object", description: "The question's fields for that bank." } }, required: ["bank", "fields"] },
    },
    {
      name: "update_question", readOnly: false,
      description: "Change a question. Send only the fields that change in `fields`. Set active=false to retire it (nothing is ever deleted).",
      inputSchema: { type: "object", properties: { bank: { type: "string", enum: BANK_IDS }, question_id: { type: "string" }, fields: { type: "object" } }, required: ["bank", "question_id", "fields"] },
    },
  ],

  async call(name, rawArgs, ctx): Promise<ToolResult | null> {
    const args = asObj(rawArgs);

    if (name === "list_question_banks") {
      const banks = await Promise.all(BANK_IDS.map(async (id) => {
        const b = BANKS[id];
        const [a, i] = await Promise.all([
          ctx.db.from(b.table).select("id", { count: "exact", head: true }).eq("active", true),
          ctx.db.from(b.table).select("id", { count: "exact", head: true }).eq("active", false),
        ]);
        return {
          bank: id, about: b.label, active: a.count ?? null, inactive: i.count ?? null,
          fields: Object.fromEntries(Object.entries(b.spec).map(([k, f]) => [k, { type: f.kind, required: !!f.required, ...(f.values ? { values: f.values } : {}), ...(f.label ? { note: f.label } : {}) }])),
        };
      }));
      return ok({ banks });
    }

    if (name === "list_questions") {
      const b = bankOf(args);
      if (typeof b === "string") return fail(b);
      const limit = typeof args.limit === "number" && args.limit >= 1 && args.limit <= 50 ? Math.floor(args.limit) : 25;
      const offset = typeof args.offset === "number" && args.offset >= 0 ? Math.floor(args.offset) : 0;
      let q = ctx.db.from(b.table).select(["id", ...Object.keys(b.spec)].join(","), { count: "exact" });
      if (typeof args.active === "boolean") q = q.eq("active", args.active);
      if (typeof args.search === "string" && args.search.trim()) {
        const term = args.search.trim().slice(0, 80).replace(/[%_,()\\]/g, " ");
        q = q.ilike(b.search, `%${term}%`);
      }
      const { data, error, count } = await q.order(b.order, { ascending: false }).order("id").range(offset, offset + limit - 1);
      if (error) return fail("Could not read that bank.");
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      return ok({ bank: args.bank, total_matching: count ?? null, offset, returned: rows.length, questions: rows.map((r) => ({ id: r.id, ...shapeRow(r, b.spec, GUARD) })) });
    }

    if (name === "add_question") {
      const b = bankOf(args);
      if (typeof b === "string") return fail(b);
      const f = parseFields(args.fields, b.spec, GUARD, { creating: true });
      if (!f.ok) return fail(f.error);
      if (args.bank === "baseball") {
        const withDefault = { format: "multiple_choice", ...f.value };
        const why = checkBaseball(withDefault);
        if (why) return fail(why);
        Object.assign(f.value, { format: withDefault.format });
        if (withDefault.format === "open_answer") f.value.choices = null;
      }
      // Three banks have no unique index, so a retry would add a second copy: check first.
      const dupText = f.value[b.search];
      if (typeof dupText === "string") {
        const esc = dupText.replace(/[\\%_]/g, (c) => "\\" + c);
        const { data: dup } = await ctx.db.from(b.table).select("id").ilike(b.search, esc).limit(1);
        if (dup && dup.length) return fail("A question with exactly that text already exists. Search with list_questions and use update_question.", { existing_question_id: (dup[0] as { id: string }).id });
      }
      const { data, error } = await ctx.db.from(b.table).insert(f.value).select(["id", ...Object.keys(b.spec)].join(",")).single();
      if (error) return fail(error.code === "23505" ? "That one already exists. Search for it with list_questions." : "Could not add the question.");
      const row = data as unknown as Record<string, unknown>;
      return ok({ added: true, question: { id: row.id, ...shapeRow(row, b.spec, GUARD) } });
    }

    if (name === "update_question") {
      const b = bankOf(args);
      if (typeof b === "string") return fail(b);
      if (!validUuid(args.question_id)) return fail("question_id must be an id from list_questions.");
      const f = parseFields(args.fields, b.spec, GUARD, { creating: false });
      if (!f.ok) return fail(f.error);
      if (!Object.keys(f.value).length) return fail("Nothing to change: put at least one field in `fields`.");
      // A required column can't be cleared; parseFields already refuses null for those.
      if (args.bank === "baseball") {
        const { data: cur } = await ctx.db.from(b.table).select("format,choices").eq("id", args.question_id).maybeSingle();
        if (!cur) return fail("No question with that id in that bank.");
        const why = checkBaseball(f.value, cur as Record<string, unknown>);
        if (why) return fail(why);
        if (f.value.format === "open_answer") f.value.choices = null;
      }
      const { data, error } = await ctx.db.from(b.table).update(f.value).eq("id", args.question_id).select(["id", ...Object.keys(b.spec)].join(","));
      if (error) return fail(error.code === "23505" ? "Another question already has that value." : "Could not save that change.");
      if (!data || !data.length) return fail("No question with that id in that bank.");
      const row = data[0] as unknown as Record<string, unknown>;
      return ok({ saved: true, question: { id: row.id, ...shapeRow(row, b.spec, GUARD) } });
    }
    return null;
  },
};
