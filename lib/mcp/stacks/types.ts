import type { SupabaseClient } from "@supabase/supabase-js";

// One module per part of the app the assistant can touch (lesson plans,
// sermon series, cards, game questions). The registry in ./index.ts collects them.
export type ToolDef = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  // Tells ChatGPT (and its approval prompts) whether the tool changes data.
  readOnly: boolean;
};

export type ToolCtx = {
  db: SupabaseClient; // runs AS the signed-in admin, under RLS and the connector guard
  userId: string;     // from the verified token, never from tool arguments
  today: string;      // YYYY-MM-DD in the church's time zone
};

export type ToolResult = { ok: boolean; payload: unknown };

export type StackModule = {
  stack: string;
  tools: ToolDef[];
  // Returns null when the tool name isn't this module's.
  call: (name: string, args: unknown, ctx: ToolCtx) => Promise<ToolResult | null>;
  // What the assistant is told about this part of the app.
  guide: string;
  // Every table this module reads or writes. The database guard
  // (supabase/v29_mcp_guard.sql) must leave exactly these open to a connector token.
  tables: string[];
};

export const ok = (payload: unknown): ToolResult => ({ ok: true, payload });
export const fail = (error: string, extra: Record<string, unknown> = {}): ToolResult => ({
  ok: false,
  payload: { error, ...extra },
});

export function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
