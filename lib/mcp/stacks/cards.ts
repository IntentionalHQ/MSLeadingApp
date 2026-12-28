import { parseFields, shapeRow, schemaProps, type Spec } from "../fieldKit";
import { validUuid } from "../planInput";
import { asObj, fail, ok, type StackModule, type ToolCtx, type ToolResult } from "./types";

// Cue card decks (tables cue_decks + cue_cards): stage-ready speaking cards.
// A deck may be linked to a "Cue Cards" section of a lesson plan.
// Nothing here deletes or trashes.

const SYMBOLS = ["star", "arrow", "search", "hammer", "bang", "question", "quote"] as const;
const COLORS = ["yellow", "green", "blue", "pink", "purple", "orange"] as const;

// The app itself sets no lengths, so these are only runaway guards: anything a
// leader could have typed in the app must fit, or it couldn't be edited here.
const MAX_BULLETS = 50;
const MAX_CARDS = 100;
const MAX_BULLET_CHARS = 20000; // a whole pasted passage can sit in one bullet

const DECK: Spec = {
  title: { kind: "text", required: true, max: 300, label: "Deck title" },
  passage: { kind: "ref", max: 200, label: 'Passage, like "Mark 5:21-43"' },
  subtitle: { kind: "text", max: 300, label: 'Like "Youth Group Message · 15-20 min"' },
  notes: { kind: "text", max: 20000, label: "Notes about the whole message" },
  goal_minutes: { kind: "int", min: 1, maxN: 600, label: "Goal time: minutes the speaker counts down from" },
};
const CARD: Spec = {
  title: { kind: "text", max: 300, emptyAs: "", label: "Card title: a headline readable at a glance" },
  scripture_ref: { kind: "ref", max: 200, label: "Reference for this card" },
  key_line: { kind: "text", max: 1000, label: 'The card\'s "Last point" (that is its name in the app): the last thing to say on this card' },
  transition: { kind: "text", max: 1000, label: 'The "Transition" to the next card (the "Closing" on the last card)' },
  notes: { kind: "text", max: 20000, label: "In-depth notes, never presented" },
  color: { kind: "enum", values: COLORS, label: "Section colour that groups cards" },
};
const PRESENTED = ["title", "scripture_ref", "bullets", "key_line", "transition"];

const DECK_COLS = "id,title,passage,subtitle,notes,goal_minutes,section_names,created_at,updated_at,deleted_at";
const CARD_COLS = "id,deck_id,position,title,scripture_ref,bullets,key_line,transition,notes,notes_stale,color";

type Bullet = { id: string; text: string; symbols: string[]; color: string };

// `existing` = the card's saved bullets. A bullet sent with one of their ids
// keeps whatever it leaves out, so a long passage never has to be retyped.
function parseBullets(raw: unknown, existing: Bullet[] = []): { ok: true; value: Bullet[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "bullets must be a list." };
  if (raw.length > MAX_BULLETS) return { ok: false, error: `A card can have at most ${MAX_BULLETS} bullets.` };
  const out: Bullet[] = [];
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i] as Record<string, unknown>;
    if (!b || typeof b !== "object") return { ok: false, error: `Bullet ${i + 1} needs text.` };
    const kept = b.id === undefined ? undefined : existing.find((x) => x.id === b.id);
    if (b.id !== undefined && !kept) return { ok: false, error: `Bullet ${i + 1}: no bullet with that id on this card. Use ids from get_card_deck, or leave id out for a new bullet.` };
    if (kept && out.some((x) => x.id === kept.id)) return { ok: false, error: `Bullet ${i + 1} repeats an id.` };
    const rawText = b.text === undefined ? kept?.text : b.text;
    if (typeof rawText !== "string" || !rawText.trim()) return { ok: false, error: `Bullet ${i + 1} needs text.` };
    const text = b.text === undefined ? rawText : rawText.trim();
    if (text.length > MAX_BULLET_CHARS) return { ok: false, error: `Bullet ${i + 1} is too long (max ${MAX_BULLET_CHARS} characters).` };
    const symbols = b.symbols === undefined ? kept?.symbols ?? [] : b.symbols;
    if (!Array.isArray(symbols) || symbols.some((s) => !(SYMBOLS as readonly string[]).includes(s as string))) return { ok: false, error: `Bullet ${i + 1}: symbols must be from ${SYMBOLS.join(", ")}.` };
    const color = b.color === undefined ? kept?.color ?? "" : b.color === null ? "" : b.color;
    if (color !== "" && !(COLORS as readonly string[]).includes(color as string)) return { ok: false, error: `Bullet ${i + 1}: color must be one of ${COLORS.join(", ")}.` };
    out.push({ id: kept?.id ?? crypto.randomUUID(), text, symbols: symbols as string[], color: color as string });
  }
  return { ok: true, value: out };
}

function shapeBullets(raw: unknown): Bullet[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((b: Record<string, unknown>) => ({
    id: typeof b?.id === "string" ? b.id : "",
    text: typeof b?.text === "string" ? b.text : "",
    symbols: Array.isArray(b?.symbols) ? b.symbols : [],
    color: typeof b?.color === "string" ? b.color : "",
  }));
}
// Section names: one per colour ({ yellow: "Opening" }), shown while presenting.
// Only the colours sent change; null or "" removes a name.
function mergeSectionNames(raw: unknown, current: unknown): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: 'section_names must be an object like {"yellow": "Opening"}.' };
  const next: Record<string, string> = { ...(asObj(current) as Record<string, string>) };
  for (const [color, v] of Object.entries(raw)) {
    if (!(COLORS as readonly string[]).includes(color)) return { ok: false, error: `section_names: colors are ${COLORS.join(", ")}.` };
    if (v === null || (typeof v === "string" && !v.trim())) { delete next[color]; continue; }
    if (typeof v !== "string" || v.trim().length > 100) return { ok: false, error: `section_names: the name for ${color} must be text of at most 100 characters.` };
    next[color] = v.trim();
  }
  return { ok: true, value: next };
}

const shapeCard = (c: Record<string, unknown>) => ({
  id: c.id, position: c.position, ...shapeRow(c, CARD), bullets: shapeBullets(c.bullets), notes_out_of_date: !!c.notes_stale,
});

async function readDeck(ctx: ToolCtx, id: string) {
  const { data: d } = await ctx.db.from("cue_decks").select(DECK_COLS).eq("id", id).is("deleted_at", null).maybeSingle();
  if (!d) return null;
  const { data: cards } = await ctx.db.from("cue_cards").select(CARD_COLS).eq("deck_id", id).order("position");
  const row = d as Record<string, unknown>;
  return { id: row.id, ...shapeRow(row, DECK), section_names: asObj(row.section_names), updated_at: row.updated_at, cards: ((cards ?? []) as Record<string, unknown>[]).map(shapeCard) };
}
const touch = (ctx: ToolCtx, id: string) => ctx.db.from("cue_decks").update({ updated_at: new Date().toISOString() }).eq("id", id);

type CardInput = { fields: Record<string, unknown>; bullets?: Bullet[] };
function parseCard(raw: unknown, existing?: Bullet[]): { ok: true; value: CardInput } | { ok: false; error: string } {
  const f = parseFields(raw, CARD, { creating: false, ignore: ["bullets", "deck_id", "card_id", "position", "notes_still_good"] });
  if (!f.ok) return f;
  const r = raw as Record<string, unknown>;
  let bullets: Bullet[] | undefined;
  if (r.bullets !== undefined) {
    const b = parseBullets(r.bullets, existing);
    if (!b.ok) return b;
    bullets = b.value;
  }
  return { ok: true, value: { fields: f.value, bullets } };
}
const cardRow = (deckId: string, position: number, c: CardInput) => ({
  deck_id: deckId, position, title: "", bullets: c.bullets ?? [], ...c.fields, notes_stale: false,
});
const bulletProps = { text: { type: "string" }, symbols: { type: "array", items: { type: "string", enum: [...SYMBOLS] } }, color: { type: ["string", "null"], enum: [...COLORS, null], description: "Highlight colour; null for none." } };
const cardProps = { ...schemaProps(CARD), bullets: { type: "array", maxItems: MAX_BULLETS, description: "Speaking bullets.", items: { type: "object", properties: bulletProps, required: ["text"] } } };
const cardEditProps = {
  ...schemaProps(CARD, { clearable: true }),
  bullets: {
    type: "array", maxItems: MAX_BULLETS,
    description: "The card's full bullet list, in order; a bullet left out is removed. To keep a bullet, send its id from get_card_deck: anything you leave out (text, symbols, color) stays exactly as saved. Always keep Scripture bullets this way instead of retyping them. No id = a new bullet, which needs text.",
    items: { type: "object", properties: { id: { type: "string", description: "An existing bullet of this card." }, ...bulletProps } },
  },
  notes_still_good: { type: "boolean", description: "true clears the \"Card changed. Are the notes still good?\" warning without touching the notes. Only when the leader says the notes are still right." },
};
const sectionNamesProp = {
  type: "object", additionalProperties: false,
  description: 'Section names: what each card colour stands for in this deck, like {"yellow": "Opening"}, shown while presenting. Only the colours you send change; null removes a name.',
  properties: Object.fromEntries(COLORS.map((c) => [c, { type: ["string", "null"] }])),
};

export const CARDS_MODULE: StackModule = {
  stack: "cards",
  tables: ["cue_decks", "cue_cards"],
  guide: [
    "CUE CARDS. A deck is a set of stage-ready speaking cards for a message. Each card has a title, a reference, short bullets (each can carry symbols such as star = main idea, arrow = action item, quote = hard line, and a highlight colour), a \"Last point\" (field key_line), a transition to the next card, and private notes. A \"Cue Cards\" section of a lesson plan can be linked to a deck with link_deck_to_section.",
    "Write bullets as short speaking prompts, not paragraphs: the speaker glances at them on stage. Group a message into sections with the card `color`, and name each section with the deck's `section_names`.",
    "You cannot delete decks or cards. Only put Bible wording on a card if the leader gave you the text; never write it from memory.",
    "Editing a card's spoken parts marks its notes as out of date (notes_out_of_date), the same as in the app. If the leader says the notes are still right, send notes_still_good: true.",
    "If the leader has the deck open in the app while you edit it, tell them to reload it before typing there.",
  ].join("\n"),
  tools: [
    { name: "list_card_decks", readOnly: true, description: "List cue card decks (newest first).", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50 } } } },
    { name: "get_card_deck", readOnly: true, description: "Read one deck with all its cards.", inputSchema: { type: "object", properties: { deck_id: { type: "string" } }, required: ["deck_id"] } },
    {
      name: "create_card_deck", readOnly: false,
      description: "Create a deck, optionally with its cards in order. The same title is not created twice.",
      inputSchema: { type: "object", properties: { ...schemaProps(DECK), section_names: sectionNamesProp, cards: { type: "array", maxItems: MAX_CARDS, items: { type: "object", properties: cardProps } } }, required: ["title"] },
    },
    { name: "update_card_deck", readOnly: false, description: "Change a deck's own fields, including its section names and goal time. Send only what changes; null clears.", inputSchema: { type: "object", properties: { deck_id: { type: "string" }, ...schemaProps(DECK, { clearable: true }), section_names: sectionNamesProp }, required: ["deck_id"] } },
    { name: "add_card", readOnly: false, description: "Add a card to a deck. position is 0-based; omit to add at the end.", inputSchema: { type: "object", properties: { deck_id: { type: "string" }, position: { type: "integer", minimum: 0 }, ...cardProps }, required: ["deck_id"] } },
    { name: "update_card", readOnly: false, description: "Change one card. Send only what changes; null clears a field. The \"Last point\" is key_line.", inputSchema: { type: "object", properties: { card_id: { type: "string" }, ...cardEditProps }, required: ["card_id"] } },
    { name: "reorder_cards", readOnly: false, description: "Set the card order. card_ids must list EVERY card of the deck exactly once.", inputSchema: { type: "object", properties: { deck_id: { type: "string" }, card_ids: { type: "array", items: { type: "string" } } }, required: ["deck_id", "card_ids"] } },
    { name: "link_deck_to_section", readOnly: false, description: "Link a deck to a lesson plan section of type cue_cards (or clear the link with deck_id null).", inputSchema: { type: "object", properties: { section_id: { type: "string" }, deck_id: { type: ["string", "null"] } }, required: ["section_id", "deck_id"] } },
  ],

  async call(name, rawArgs, ctx): Promise<ToolResult | null> {
    const args = asObj(rawArgs);

    if (name === "list_card_decks") {
      const limit = typeof args.limit === "number" && args.limit >= 1 && args.limit <= 50 ? Math.floor(args.limit) : 25;
      const { data, error } = await ctx.db.from("cue_decks").select(DECK_COLS).is("deleted_at", null).order("updated_at", { ascending: false }).limit(limit);
      if (error) return fail("Could not read the decks.");
      const decks = (data ?? []) as Record<string, unknown>[];
      const counts: Record<string, number> = {};
      if (decks.length) {
        const { data: c } = await ctx.db.from("cue_cards").select("deck_id").in("deck_id", decks.map((d) => d.id as string));
        for (const x of (c ?? []) as { deck_id: string }[]) counts[x.deck_id] = (counts[x.deck_id] ?? 0) + 1;
      }
      return ok({ decks: decks.map((d) => ({ id: d.id, title: d.title, passage: d.passage, subtitle: d.subtitle, cards: counts[d.id as string] ?? 0, updated_at: d.updated_at })) });
    }

    if (name === "get_card_deck") {
      if (!validUuid(args.deck_id)) return fail("deck_id must be an id from list_card_decks.");
      const d = await readDeck(ctx, args.deck_id);
      return d ? ok(d) : fail("No deck with that id (it may be in the trash).");
    }

    if (name === "create_card_deck") {
      const f = parseFields(args, DECK, { creating: true, ignore: ["cards", "section_names"] });
      if (!f.ok) return fail(f.error);
      if (args.section_names !== undefined) {
        const names = mergeSectionNames(args.section_names, {});
        if (!names.ok) return fail(names.error);
        f.value.section_names = names.value;
      }
      const cards: CardInput[] = [];
      if (args.cards !== undefined) {
        if (!Array.isArray(args.cards) || args.cards.length > MAX_CARDS) return fail(`cards must be a list of at most ${MAX_CARDS}.`);
        for (let i = 0; i < args.cards.length; i++) {
          const c = parseCard(args.cards[i]);
          if (!c.ok) return fail(`Card ${i + 1}: ${c.error}`);
          cards.push(c.value);
        }
      }
      const { data: dup } = await ctx.db.from("cue_decks").select("id").is("deleted_at", null).eq("title", f.value.title as string).limit(1);
      if (dup && dup.length) return fail("A deck with that title already exists. Use get_card_deck and the edit tools.", { existing_deck_id: (dup[0] as { id: string }).id });
      const { data: row, error } = await ctx.db.from("cue_decks").insert(f.value).select("id").single();
      if (error || !row) return fail("Could not create the deck.");
      const id = (row as { id: string }).id;
      if (cards.length) {
        const { error: e2 } = await ctx.db.from("cue_cards").insert(cards.map((c, i) => cardRow(id, i, c)));
        if (e2) return fail("The deck was created but its cards could not be saved. Use add_card.", { deck_id: id });
      }
      return ok({ created: true, deck: await readDeck(ctx, id) });
    }

    if (name === "update_card_deck") {
      if (!validUuid(args.deck_id)) return fail("deck_id must be an id from list_card_decks.");
      const f = parseFields(args, DECK, { creating: false, ignore: ["deck_id", "section_names"] });
      if (!f.ok) return fail(f.error);
      if (args.section_names !== undefined) {
        const { data: cur, error: readErr } = await ctx.db.from("cue_decks").select("section_names").eq("id", args.deck_id).is("deleted_at", null).maybeSingle();
        if (readErr) return fail("Could not read the deck's section names. Nothing was changed.");
        if (!cur) return fail("No deck with that id (it may be in the trash).");
        const names = mergeSectionNames(args.section_names, (cur as { section_names: unknown }).section_names);
        if (!names.ok) return fail(names.error);
        f.value.section_names = names.value;
      }
      if (!Object.keys(f.value).length) return fail("Nothing to change: send at least one field.");
      const { data, error } = await ctx.db.from("cue_decks").update({ ...f.value, updated_at: new Date().toISOString() }).eq("id", args.deck_id).is("deleted_at", null).select("id");
      if (error) return fail("Could not save that change.");
      if (!data || !data.length) return fail("No deck with that id (it may be in the trash).");
      return ok({ saved: true, deck: await readDeck(ctx, args.deck_id) });
    }

    if (name === "add_card") {
      if (!validUuid(args.deck_id)) return fail("deck_id must be an id from list_card_decks.");
      const c = parseCard(args);
      if (!c.ok) return fail(c.error);
      const deck = await readDeck(ctx, args.deck_id);
      if (!deck) return fail("No deck with that id (it may be in the trash).");
      if (deck.cards.length >= MAX_CARDS) return fail(`A deck can have at most ${MAX_CARDS} cards.`);
      const { data: ins, error } = await ctx.db.from("cue_cards").insert(cardRow(args.deck_id, deck.cards.length, c.value)).select("id").single();
      if (error || !ins) return fail("Could not add the card.");
      const newId = (ins as { id: string }).id;
      const at = typeof args.position === "number" && Number.isInteger(args.position) && args.position >= 0 ? Math.min(args.position, deck.cards.length) : deck.cards.length;
      const order = deck.cards.map((x) => x.id as string);
      order.splice(at, 0, newId);
      const placed = await Promise.all(order.map((id, i) => ctx.db.from("cue_cards").update({ position: i }).eq("id", id).select("id")));
      if (placed.some((r) => r.error || !r.data || r.data.length !== 1)) return fail("The card was added but the order could not be saved. Call get_card_deck, then reorder_cards.", { added_card_id: newId });
      await touch(ctx, args.deck_id);
      return ok({ added_card_id: newId, deck: await readDeck(ctx, args.deck_id) });
    }

    if (name === "update_card") {
      if (!validUuid(args.card_id)) return fail("card_id must be an id from get_card_deck.");
      if (args.notes_still_good !== undefined && typeof args.notes_still_good !== "boolean") return fail("notes_still_good must be true or false.");
      const { data: cur } = await ctx.db.from("cue_cards").select("id,deck_id,notes,bullets").eq("id", args.card_id).maybeSingle();
      if (!cur) return fail("No card with that id.");
      const row = cur as { id: string; deck_id: string; notes: string | null; bullets: unknown };
      const c = parseCard(args, shapeBullets(row.bullets));
      if (!c.ok) return fail(c.error);
      const deck = await readDeck(ctx, row.deck_id);
      if (!deck) return fail("That card's deck is in the trash.");
      const patch: Record<string, unknown> = { ...c.value.fields };
      if (c.value.bullets) patch.bullets = c.value.bullets;
      if (!Object.keys(patch).length && args.notes_still_good !== true) return fail("Nothing to change: send at least one field.");
      // Same rule as the app: new notes are fresh; changing what's spoken makes old notes stale.
      if ("notes" in patch || args.notes_still_good === true) patch.notes_stale = false;
      else if (row.notes?.trim() && PRESENTED.some((k) => k in patch)) patch.notes_stale = true;
      const { error } = await ctx.db.from("cue_cards").update(patch).eq("id", row.id);
      if (error) return fail("Could not save that change.");
      await touch(ctx, row.deck_id);
      return ok({ saved: true, deck: await readDeck(ctx, row.deck_id) });
    }

    if (name === "reorder_cards") {
      if (!validUuid(args.deck_id)) return fail("deck_id must be an id from list_card_decks.");
      const deck = await readDeck(ctx, args.deck_id);
      if (!deck) return fail("No deck with that id (it may be in the trash).");
      const ids = args.card_ids;
      const have = new Set(deck.cards.map((x) => x.id as string));
      if (!Array.isArray(ids) || ids.some((i) => !validUuid(i)) || ids.length !== have.size || new Set(ids).size !== ids.length || ids.some((i: string) => !have.has(i)))
        return fail("card_ids must list every card of this deck exactly once.");
      const moved = await Promise.all((ids as string[]).map((id, i) => ctx.db.from("cue_cards").update({ position: i }).eq("id", id).select("id")));
      if (moved.some((r) => r.error || !r.data || r.data.length !== 1)) return fail("Could not save the new order. Call get_card_deck to see what is saved.");
      await touch(ctx, args.deck_id);
      return ok({ saved: true, deck: await readDeck(ctx, args.deck_id) });
    }

    if (name === "link_deck_to_section") {
      if (!validUuid(args.section_id)) return fail("section_id must be an id from get_plan.");
      const deckId = args.deck_id;
      if (deckId !== null && !validUuid(deckId)) return fail("deck_id must be an id from list_card_decks, or null to unlink.");
      const { data: sec } = await ctx.db.from("itinerary_sections").select("id,section_type,itinerary_id").eq("id", args.section_id).maybeSingle();
      if (!sec) return fail("No section with that id.");
      if ((sec as { section_type: string }).section_type !== "cue_cards") return fail("Only a section of type cue_cards can hold a deck.");
      if (deckId) {
        const { data: d } = await ctx.db.from("cue_decks").select("id").eq("id", deckId).is("deleted_at", null).maybeSingle();
        if (!d) return fail("No deck with that id (it may be in the trash).");
      }
      const { data: upd, error } = await ctx.db.from("itinerary_sections").update({ cue_deck_id: deckId }).eq("id", args.section_id).select("id");
      if (error || !upd || !upd.length) return fail("Could not link that (templates and trashed plans can't be edited here).");
      // Like every plan edit: a plan a leader marked ready goes back to draft.
      const { data: demoted } = await ctx.db.from("itineraries").update({ status: "draft" }).eq("id", (sec as { itinerary_id: string }).itinerary_id).eq("status", "ready").select("id");
      return ok({ linked: deckId !== null, section_id: args.section_id, deck_id: deckId, put_plan_back_to_draft: !!demoted?.length });
    }
    return null;
  },
};
