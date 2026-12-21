import { refuseReferenceWrite, refuseScriptureLooking, referenceForAssistant, textForAssistant } from "../bibleGuard";
import type { Guard } from "../fieldKit";

// The Bible wall, in the shape the field kit wants.
export const GUARD: Guard = {
  refuseText: refuseScriptureLooking,
  refuseRef: (field, v) => refuseReferenceWrite(field as "bible_passage" | "memory_verse", v),
  mask: textForAssistant,
  maskRef: referenceForAssistant,
};
