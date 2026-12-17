// Which kind of screen chrome (header + bottom tabs) a page gets.
//  full  – normal screens: header with the house mark and your initials, tabs at the bottom
//  focus – leading, verse check and games in progress: only a slim score strip, no tabs
//  bare  – the cue card presenter: nothing at all
//  chat  – chat draws its own header; tabs stay at the bottom
export type Chrome = "full" | "focus" | "bare" | "chat";

export function chromeFor(path: string): Chrome {
  if (path.endsWith("/present")) return "bare";
  if (path === "/chat") return "chat";
  if (
    path.includes("/lead") ||
    path.includes("/games/") ||
    path.includes("/baseball") ||
    /^\/itineraries\/[^/]+\/verse$/.test(path)
  ) return "focus";
  return "full";
}
