import { editGuide, guideRpc, POLICY, type Proposal } from "../outlineGuide";
import { fail, ok, type ToolCtx, type ToolDef } from "./stacks/types";

const receipt = { type: "string", description: "guide_receipt from a fresh get_outline_rules for this conversation. Expires after two hours or any guide change." };
const base = { type: "integer", minimum: 1, description: "Version read before proposing this change." };
export const proposalTools: ToolDef[] = [
  {
    name: "propose_outline_rules",
    description: "Propose targeted changes only. Show the leader the reason and exact before/after passages. Ask them to approve in Settings → Outline preparation guide. A chat reply cannot approve.",
    readOnly: false,
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        guide_receipt: receipt, base, summary: { type: "string", maxLength: 240 }, reason: { type: "string", maxLength: 1200 },
        changes: {
          type: "array", minItems: 1, maxItems: 20,
          description: "Use exact unique spans from editable_text. For additions include an anchor in both strings. For removal use an empty replacement. To reorder, replace the affected block. No overlapping spans.",
          items: { type: "object", additionalProperties: false, properties: { existing: { type: "string" }, replacement: { type: "string" } }, required: ["existing", "replacement"] },
        },
      },
      required: ["guide_receipt", "base", "summary", "reason", "changes"],
    },
  },
  {
    name: "apply_outline_rules",
    description: "Apply the exact proposal after the same admin approves it in CHC Lead. Never submit new content here. Read get_outline_rules afterward and verify the saved changes with the leader.",
    readOnly: false,
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: { id: { type: "string" }, base, fingerprint: { type: "string" } },
      required: ["id", "base", "fingerprint"],
    },
  },
];

export function withGuideReceipt(tool: ToolDef): ToolDef {
  if (tool.readOnly) return tool;
  const schema = tool.inputSchema;
  return {
    ...tool,
    description: "Read get_outline_rules first. " + tool.description,
    inputSchema: {
      ...schema, properties: { ...(schema.properties as object), guide_receipt: receipt },
      required: [...(schema.required as string[]), "guide_receipt"],
    },
  };
}

export async function guideCall(name: string, args: Record<string, unknown>, ctx: ToolCtx) {
  try {
    if (name === "apply_outline_rules") {
      const saved = await guideRpc(ctx.db, "apply", args);
      const latest = await guideRpc(ctx.db, "read");
      if (saved.version !== latest.version || saved.body !== latest.body)
        return fail("The proposal was applied but the guide changed again. Read get_outline_rules.");
      return ok({ verified: true, version: saved.version, saved_at: saved.saved_at, summary: saved.summary, rules: [...POLICY, ...saved.body.split("\n")] });
    }
    if (name === "get_outline_rules") {
      const { body, ...meta } = await guideRpc(ctx.db, "read");
      return ok({ ...meta, rules: [...POLICY, ...body.split("\n")], editable_text: body });
    }
    const { guide_receipt, base, summary, reason, changes } = args;
    const guide = await guideRpc(ctx.db, "check", { guide_receipt });
    if (name !== "propose_outline_rules") return null;
    if (base !== guide.version || typeof summary !== "string" || typeof reason !== "string")
      return fail("Read the current version and provide a summary and reason.");
    const body = editGuide(guide.body, changes);
    const proposal = await guideRpc<Omit<Proposal, "body">>(ctx.db, "propose", { base, guide_receipt, summary, reason, body });
    return ok({ ...proposal, changes, review: "Settings → Outline preparation guide. Review and approve there before applying. No guide or lesson has changed." });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Guide unavailable. Read get_outline_rules again.");
  }
}
