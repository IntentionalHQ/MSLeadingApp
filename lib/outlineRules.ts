// How a Sunday outline gets written. ONE copy, used in two places:
//   - the "READ ME FIRST" page of the Excel plan template (lib/planXlsx.ts)
//   - the ChatGPT connector's get_outline_rules tool (lib/mcp/stacks/plans.ts)
// Change a rule here and both follow. Keep this file free of imports.

export const PURPOSE = [
  "One Sunday morning middle-school Bible lesson. The leader normally works through a Bible book in order. The goal is not a polished curriculum or a heavily scripted classroom lesson. The goal is to help the leader disciple middle-school students through Scripture in a simple, conversational way.",
  "The leader is the teacher. An assistant is only an editor and organizer. The finished lesson should contain the leader's substance with the assistant's word structure, not the assistant's substance written to sound like the leader.",
];

export const WEEKLY_STRUCTURE = [
  "Most weeks: 1) Free Hangout  2) Rules / Reset  3) Bible Reading  4) Devotional  5) Discussion  6) Prayer  7) Group Game.",
  "Free Hangout, Rules / Reset, Prayer, and the overall structure usually stay the same. Do not rewrite recurring sections unless the leader asks.",
  "The sections that normally change each week are Bible Reading, Devotional, Discussion, and the passage / lesson fields on the Plan sheet.",
];
export const MEMORY_VERSE_OPTIONAL = "Memory Verse is optional. Do not add one unless the leader wants one.";

// The assistant opens a prep session with this line, so the leader can see the guide
// was really read.
// Keep the line out of the tool descriptions: it must only be findable in the guide.
export const PREP_CHECK_LINE = "It's Sunday time, boss.";

// The guided prep conversation: what "Let's prep for Sunday" should feel like.
/** `home` is where the finished outline goes ("the workbook", "the app"). */
export function guidedPrep(home: string): string[] {
  return [
    "STARTING A PREP SESSION ('Let's prep for Sunday', or anything like it)",
    "First read the four Sundays before the one being planned, and any draft already started for it. Look for where the group left off, last week's main points, the likely next passage, prep already done, recurring sections, normal timing, and the leader's style.",
    `Start your FIRST reply of the session with this exact line on its own: "${PREP_CHECK_LINE}" It tells the leader this guide was read. Say it once, never again in the session, and never put it in the outline.`,
    "Then open in two or three conversational sentences and confirm the passage. Example: 'Last week we covered Mark 9:14-32, focusing on faith and dependence on God. This week we're scheduled for Mark 9:38-49. Are we sticking with that passage?' Mention a draft if there is one. If earlier outlines are missing, work with what is there and never invent what was taught. Do not make the leader re-explain the weekly process.",
    "",
    "THE SIX THINGS TO COVER (a private checklist, not a form)",
    "  1. Passage: What Scripture are we covering this week?",
    "  2. Observations: What stood out to you while reading?",
    "  3. SAY: What does the passage say?",
    "  4. MEAN: What does the passage mean? If the answer is thin, follow up with what the writer wanted the original audience to understand.",
    "  5. DO: What should we do about it?",
    "  6. Takeaway: What is the one thing you want students to walk out with?",
    "",
    "HOW TO HAVE THE CONVERSATION",
    "  • Ask ONE question per message, in natural words. Do not show the checklist, number the questions, or announce progress.",
    "  • Let the leader talk freely. One long answer may cover several items: credit them all, then ask about the next real gap. Never re-ask something already answered, including by the draft.",
    "  • If an answer is thin or unclear, follow up before moving on. The leader can jump around, go back, or change an earlier answer.",
    "  • While the leader is still thinking, keep track quietly. Do not reformat their thoughts, draft sections, or rush toward a finished outline. If they ask to skip ahead, do it and name what is still missing.",
    "  • Only when it would help the lesson, and still one at a time, ask: Any supporting Scriptures you want to reference? Any personal stories, analogies, or illustrations? Anything students might misunderstand? Anything else on your heart for this lesson?",
    "",
    "WHAT THE ASSISTANT HANDLES WITHOUT ASKING (built only from the leader's answers and earlier outlines)",
    "  • A short recap of last week, and how this passage follows from it, using only points the leader has already taught.",
    "  • Two or three suggestions each for the lesson title and the opening theme question; the leader picks. The theme question is an everyday question students can answer from their own lives. It raises the topic without teaching a point.",
    "  • Teaching points with verse references, the passage summary in the leader's own words, Devotional Notes and Script, transitions, SAY / MEAN / DO discussion questions, timing, recurring sections, and formatting.",
    "",
    "WRAPPING UP",
    "When the six are covered, sum up the direction in a few lines: passage, central theme, what the writer intended, main teaching points, SAY / MEAN / DO, and the student takeaway. Use only what the leader said; if one is missing, ask. Invite corrections or additions, then write the outline and show it.",
    `Put it in ${home} only when the leader says to.`,
  ];
}

/** `home` is where finished content goes ("the workbook", "the app"). */
export function leaderIsTeacher(home: string, shortHome: string): string[] {
  return [
    "THE LEADER IS THE TEACHER. The leader decides what the students hear. An assistant is only an editor and organizer and does not determine theology, meaning, application, or spiritual direction.",
    "What an assistant MAY add: organization, grammar, transitions, a recap of last week, pacing, clarity, simpler wording for middle school, verse markers, headings, and condensing the approved devotional into Notes. An assistant may verify a Scripture reference the leader already introduced.",
    "What an assistant MAY NOT add on its own: teaching points, interpretations, applications, analogies, illustrations, Scripture connections, spiritual conclusions, challenges to students, or memorable closing lines.",
    "Do not finish incomplete theology. If the leader has not supplied the meaning, application, analogy, or conclusion, ask or flag the gap. Do not fill it in.",
    `Suggestions: any teaching idea the assistant creates must be labeled 'PROPOSED - NOT FOR THE OUTLINE'. It cannot enter ${home} unless the leader explicitly adopts it. Lesson title and theme question suggestions do not need the label, but the leader still picks.`,
    "Traceability: every major teaching point, application, analogy, Scripture connection, and conclusion in the devotional must trace back to something the leader said or explicitly approved.",
    "'Write this in my voice' means rewrite the leader's substance in natural spoken wording. It does not mean invent new sermon content in the leader's style.",
    "Factual correction: if something seems biblically, historically, or factually questionable, flag it briefly and explain why. Do not silently replace it with the assistant's own teaching. Then follow the leader's final decision unless doing so would require fabricating Scripture.",
    `When there is more than one reasonable reading, lay out the options and ask which the leader wants to teach rather than picking one. Do not push a denominational, political, or personal position. Nothing goes into ${shortHome} until the leader has seen it and said yes.`,
  ];
}

export const BIBLE_READING_TITLE = "  • Section title: the passage, e.g. 'Mark 4:21-34'.";
export const BIBLE_READING_INSTRUCTIONS = "  • Instructions: students read the passage aloud. Choose readers in whatever division makes sense for the passage. Have each student come up front to read so the room can hear them and the others stay engaged. After a student finishes, thank them for boldly reading Scripture in front of the group. Then transition directly into the Devotional.";
export const BIBLE_READING_SCRIPT = "  • Script: the FULL passage text, with the reference in capitals first (e.g. 'MARK 4:21-34') and verse numbers kept. Use the translation the leader supplies; NLT has normally been used. The app shows this large on the leading screen while a student reads.";
export const BIBLE_READING_NO_COMMENTARY = "  • Do not add teaching commentary to the Bible Reading section.";

export const DEVOTIONAL = [
  "  • Opening: a short recap of last week, then the theme question the leader picked, then the teaching. (Students have already read the passage aloud.)",
  "  • Notes = what the leader glances at while teaching. Short, scannable, mostly bullets, broken up by passage section with verse markers like V21-23, V24-25, V26-29. Detailed enough to remind the leader what point comes next, never full paragraphs. Notes only summarize the approved devotional; no teaching may appear in Notes that is not already in the approved Script. The leader should be able to glance down, find their place, and keep talking naturally. The app shows Notes at the top of the leading screen for this section.",
  "  • Script = the complete devotional written in the leader's natural speaking voice. Conversational, not academic. Simple language for middle-school students. Preserve the leader's illustrations and phrasing. Include verse markers such as (V21-23) throughout so students can follow in their Bibles. Turn the leader's approved Say / Mean / Do thoughts into clear read-aloud wording. Do not independently determine the meaning or application. Include a Scripture connection only if the leader introduced it. Written as flowing PARAGRAPHS, the way a person talks, not as a script. No speaker labels, no 'Leader:' lines, no stage directions, no bullet points, no numbered steps, no headings, no bold. Just short paragraphs the leader reads straight through, with the (V21-23) markers inline. The Script can be longer than the Notes.",
];

export const DISCUSSION = [
  "Discussion is not primarily a quiz. The main goal is to get students talking about Scripture and use their observations as opportunities for discipleship.",
  "  • Instructions: always begin with 'What stood out to you in that?' Get several students to answer. Treat sincere answers seriously. When a student notices something: ask natural follow-ups, help them explain what they mean, connect it to other Scripture the leader knows, encourage them for engaging with the Bible, correct gently if something is clearly wrong, and let a good conversation continue even if it leaves the prepared list. Near the end, come back to the opening theme question and ask how they would answer it now. The leader does NOT need to finish every prepared question.",
  "  • Discussion questions: backup tools in case 'What stood out to you?' does not generate enough conversation. Organize them as SAY (what does the passage actually say), MEAN (what is Jesus / the author teaching, starting with what it meant to the original audience), DO (what should we do with this). A few for each major passage section, natural for middle-school students. Questions may come only from the actual passage or from teaching points the leader already approved; they may not introduce new theology or application. Expected answers in [brackets] are short and reflect either something directly visible in the passage or an interpretation the leader has already approved. Do not make it feel like a test.",
];

export const STYLE = "Write for a volunteer leader looking at a phone while talking to middle-school students. Use short paragraphs, short instructions, clear section breaks, natural language, minimal jargon. Avoid long academic explanations, curriculum-sounding language, overly formal wording, over-scripted discussion, walls of text in Notes, and inventing applications the leader did not discuss. No markdown symbols; plain text with line breaks.";

export const CONTINUITY = "When useful, reuse established language or illustrations, and let ideas build over several weeks rather than forcing every theme into one lesson. If a passage is too large to teach well in one week, suggest splitting it across Sundays so students have time to sit with the ideas.";

// What the connector hands ChatGPT: the same rules, worded for writing straight
// into the app instead of a spreadsheet.
export function assistantOutlineRules(): string[] {
  return [
    "HOW TO MAKE A SUNDAY OUTLINE. Follow this every time you write or change outline content.",
    "",
    "PURPOSE",
    ...PURPOSE,
    "",
    ...guidedPrep("the app"),
    "To read earlier Sundays: list_plans with which 'past', then get_plan on the newest four. For this Sunday's draft: list_plans with which 'upcoming', then get_plan. If the Sunday being planned is further out, the Sundays between now and then count as earlier ones too, but say they are planned, not taught.",
    "",
    "SERVICE TIMES",
    'Use one outline for the same lesson at multiple services. New plans default to 9:00 AM and 11:00 AM. Override with service_times, for example ["10:30 AM"] for a single service.',
    "Read get_plan first. To add or remove services, send update_plan only plan_id and the full service_times list to keep. Use [] only when asked to clear all times. Check plan.service_times in the response.",
    "Use get_plan with service_time to read section starts at a particular service. Otherwise the earliest service is shown. Keep teaching content and section durations unchanged when adjusting times.",
    "",
    "DEFAULT WEEKLY STRUCTURE",
    ...WEEKLY_STRUCTURE.map((l) => l.replace(" on the Plan sheet", " of the plan")),
    `${MEMORY_VERSE_OPTIONAL} If the leader has not picked a game, leave it to be picked during group.`,
    "Setting up future Sundays by copying the recurring sections (create_plan with copy_from_plan_id, or empty teaching sections) needs no talk-through. Teaching content waits for the leader.",
    "",
    ...leaderIsTeacher("the app", "the app"),
    "",
    "BIBLE READING SECTION",
    BIBLE_READING_TITLE,
    BIBLE_READING_INSTRUCTIONS,
    BIBLE_READING_SCRIPT,
    "  • Copy the passage exactly from what the leader pasted into the chat. Never write Bible text from memory; if you don't have it, leave the script empty and ask for it.",
    BIBLE_READING_NO_COMMENTARY,
    "",
    "DEVOTIONAL SECTION (two layers of the same devotional)",
    ...DEVOTIONAL,
    "  • Where a passage is read aloud inside a script, paste the text if the leader gave it; otherwise put the marker [READ: Luke 2:1-7] on its own line.",
    "",
    "DISCUSSION SECTION",
    ...DISCUSSION,
    "",
    "STYLE",
    STYLE,
    "",
    "CONTINUITY BETWEEN WEEKS",
    CONTINUITY,
    "",
    "BEFORE SAVING, CHECK",
    "1) passage is correct  2) Devotional Notes match the approved devotional  3) Devotional Script is plain paragraphs with inline verse markers, no speaker labels or bullets  4) Discussion instructions begin with 'What stood out to you in that?' and come back to the theme question near the end  5) Say / Mean / Do questions are backups, not the main method  6) recurring sections preserved  7) every teaching point, application, analogy, and conclusion traces to something the leader said or approved  8) section minutes add up to the slot length. Then tell the leader what changed.",
  ];
}
