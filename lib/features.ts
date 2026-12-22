// The parts of the app an admin can mark "admin-only" in Settings.
// Admins and managers always see everything. Plain users see every part
// that isn't marked admin-only.
//
// The switches live in the feature_access table (v28, more rows in v29). Keep
// the keys and the starting values here in step with those files.
//
// Teams isn't here on purpose: every game needs it.
//
// Sermon series (v28) and the leader tools (v29: check-in, kid care notes,
// prayer requests) are also locked in the database with can_use(key). The
// others are hidden from the menus and their pages send people home; the
// older tables behind them are open to every approved leader (v23).
import type { Profile } from "@/lib/me";

export type FeatureKey =
  | "sermons" | "questions" | "games" | "cards" | "history"
  | "checkin" | "care" | "prayer";

export const FEATURES: {
  key: FeatureKey;
  label: string;
  note: string;
  adminOnly: boolean;          // starting value, until the admin flips it
  blocks: (path: string) => boolean;
}[] = [
  { key: "sermons", label: "Sermon series", note: "Series plans, dates and passages.", adminOnly: true,
    blocks: (p) => p === "/sermons" || p.startsWith("/sermons/") },
  { key: "questions", label: "Question banks", note: "Adding and editing game questions.", adminOnly: false,
    blocks: (p) => p === "/admin" || p.startsWith("/admin/") },
  // The library and its stand-alone games (/games/…); games opened from a
  // Sunday live under /itineraries/… and still run.
  { key: "games", label: "Games library", note: "The Games list. Games inside a Sunday plan still run.", adminOnly: false,
    blocks: (p) => p === "/games" || p.startsWith("/games/") },
  { key: "cards", label: "Cue card library", note: "The Cards list. Decks linked from a Sunday still open.", adminOnly: false,
    blocks: (p) => p === "/cards" },
  { key: "history", label: "History", note: "Past seasons and Sunday recaps.", adminOnly: false,
    blocks: (p) => p === "/summaries" },
  // v29 leader tools.
  { key: "checkin", label: "Check-in", note: "Who's here each Sunday, first-timers and follow-up.", adminOnly: false,
    blocks: (p) => p === "/checkin" },
  { key: "care", label: "Kid care notes", note: "Birthdays, allergies and good-to-know notes on each kid.", adminOnly: false,
    blocks: (p) => p === "/kids" || p.startsWith("/kids/") },
  { key: "prayer", label: "Prayer requests", note: "The leader team's prayer list.", adminOnly: false,
    blocks: (p) => p === "/prayer" },
];

// key → admin-only?
export type FeatureMap = Record<FeatureKey, boolean>;

export const DEFAULT_FEATURES: FeatureMap =
  Object.fromEntries(FEATURES.map((f) => [f.key, f.adminOnly])) as FeatureMap;

export const isStaff = (p: Pick<Profile, "role" | "status">) =>
  p.status === "approved" && (p.role === "admin" || p.role === "manager");

export const canUse = (p: Pick<Profile, "role" | "status">, map: FeatureMap, key: FeatureKey) =>
  isStaff(p) || !map[key];

// The feature a page belongs to, if it's one that can be switched off.
export const featureForPath = (path: string): FeatureKey | null =>
  FEATURES.find((f) => f.blocks(path))?.key ?? null;

export const ROLE_LABEL: Record<Profile["role"], string> = { admin: "Admin", manager: "Manager", user: "User" };
