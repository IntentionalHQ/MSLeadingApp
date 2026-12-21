import { PLANS_MODULE } from "./plans";
import { SERMONS_MODULE } from "./sermons";
import { CARDS_MODULE } from "./cards";
import { QUESTIONS_MODULE } from "./questions";
import type { StackModule, ToolCtx, ToolDef, ToolResult } from "./types";

// Every part of the app the assistant can touch. Add a module here and give its
// tables a place in supabase/v29_mcp_guard.sql (scripts/test-mcp.mjs checks the two agree).
export const MODULES: StackModule[] = [PLANS_MODULE, SERMONS_MODULE, CARDS_MODULE, QUESTIONS_MODULE];

export function listTools(): ToolDef[] {
  return MODULES.flatMap((m) => m.tools);
}

export async function callTool(name: string, args: unknown, ctx: ToolCtx): Promise<ToolResult> {
  for (const m of MODULES) {
    if (!m.tools.some((t) => t.name === name)) continue;
    const out = await m.call(name, args, ctx);
    if (out) return out;
  }
  return { ok: false, payload: { error: `Unknown tool: ${name}` } };
}

export function allTables(): string[] {
  return [...new Set(MODULES.flatMap((m) => m.tables))].sort();
}
