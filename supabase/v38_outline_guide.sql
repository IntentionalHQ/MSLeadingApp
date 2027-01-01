-- One shared CHC preparation guide. Requires v22. No writes to lessons or accounts.
-- Private tables have no API grants. Only the narrow RPC below is exposed.
begin;
create schema if not exists outline_guide;
revoke all on schema outline_guide from public, anon, authenticated;
create table if not exists outline_guide.versions (
  version integer primary key,
  body text not null check (length(body) between 1 and 60000 and btrim(body) <> ''),
  summary text not null check (length(summary) between 1 and 240),
  saved_at timestamptz not null default clock_timestamp(),
  author uuid
);
create table if not exists outline_guide.proposals (
  id uuid primary key default gen_random_uuid(),
  author uuid not null, client text not null,
  base integer not null references outline_guide.versions,
  body text not null, summary text not null, reason text not null,
  fingerprint text not null,
  expires_at timestamptz not null default (clock_timestamp() + interval '24 hours'),
  state text not null default 'pending' check (state in ('pending','approved','denied','applied'))
);
create table if not exists outline_guide.reads (
  receipt uuid primary key default gen_random_uuid(),
  author uuid not null, client text not null, version integer not null,
  expires_at timestamptz not null default (clock_timestamp() + interval '2 hours')
);
revoke all on all tables in schema outline_guide from public, anon, authenticated;

-- Snapshot of assistantOutlineRules() for new installations. Re-running cannot reset edits.
insert into outline_guide.versions(version,summary,body)
values (1,'Eight-step Sunday preparation guide',$seed$HOW TO MAKE A SUNDAY OUTLINE. Follow this every time you write or change outline content.

PURPOSE
One Sunday morning middle-school Bible lesson. The leader normally works through a Bible book in order. The goal is not a polished curriculum or a heavily scripted classroom lesson. The goal is to help the leader disciple middle-school students through Scripture in a simple, conversational way.
The leader is the teacher. An assistant is only an editor and organizer. The finished lesson should contain the leader's substance with the assistant's word structure, not the assistant's substance written to sound like the leader.

STARTING A PREP SESSION ('Let's prep for Sunday', or anything like it)
Start your FIRST reply of the session with this exact line on its own: "It's Sunday time, boss." Say it once, never in the outline.
Keep this sequence private. Talk naturally and ask at most one useful question per message. Credit everything the leader or draft already supplied across steps. Follow their train of thought, accept revisions and return only to real gaps. Never make them repeat the process.

  1. Review and confirm Scripture
Before replying, read the four preceding Sundays and the upcoming draft. Check the final verse covered against the proposed starting verse. Flag gaps or overlaps and confirm the intended passage without assuming a skip was deliberate. Mention any missing outlines. Never invent what was taught.
Check the draft for the full passage and verse range. Preserve matching saved Scripture in place. Ask only for missing leader-supplied text or clarification of a mismatch. Never overwrite existing text to fill a gap.

  2. Recap last week
Ask what the leader wants students to remember. Use the previous outline for context and continuity. Keep the recap brief and let the leader choose the emphasis.

  3. Retell this week’s passage
Invite the leader to tell the story in their own words. Organize that account with inline verse references as a separate summary after the reading. Keep interpretation and teaching in the later points.

  4. Develop the teaching
Give the leader room to talk through observations, interpretations, Scripture connections, illustrations and applications. Wait until they indicate they are finished before organizing or drafting. Offer no unsolicited teaching ideas or interpretations.
Only if still unclear, ask naturally, ‘What did the author want the original audience to understand?’ Ask other follow-ups one at a time only where needed.

  5. Establish the central theme
Draw the common thread from the leader’s teaching. Invite them to confirm or revise the theme, lesson title, opening question and takeaway. Make the question one students can answer from everyday life without giving away the teaching.

  6. Organize the devotional
Follow the flow of December 27, 2026, ‘Do You Believe God Is Still at Work?’ Use its structure only. The five points, seven backup questions and 70 minutes were specific to that Sunday. Adapt counts and timing to this lesson.
Give each point its own devotional section with a descriptive title and Scripture references. Carry the thought naturally into the next point. Preserve the leader’s humor, language, illustrations and supporting Scripture. Pair each spoken script with short bullet notes drawn only from that script.
Show the recap, opening, retelling and each teaching point for review. Save only explicitly approved sections in the app and read them back before moving on. If a save fails, pause and tell the leader what remains unsaved.

  7. Prepare discussion
Only after devotional approval and saving, develop the discussion opener and SAY / MEAN / DO backups as described below. Show them with short expected answers for leader approval before saving.

  8. Review the whole Sunday
Read back the saved outline and compare it with the approved content. Check section minutes against the slot, recurring sections against the prior outline, and both 9:00 AM and 11:00 AM on this one plan unless the leader requested different services. Flag discrepancies before changing anything. Summarize what was saved and what is missing. Ask for explicit final approval. Only the leader marks it ready in CHC Lead.
To read earlier Sundays: list_plans with which 'past', then get_plan on the newest four. For this Sunday's draft: list_plans with which 'upcoming', then get_plan. If the Sunday being planned is further out, the Sundays between now and then count as earlier ones too, but say they are planned, not taught.

SERVICE TIMES
Use one outline for the same lesson at multiple services. New plans default to 9:00 AM and 11:00 AM. Override with service_times, for example ["10:30 AM"] for a single service.
Read get_plan first. To add or remove services, send update_plan only plan_id and the full service_times list to keep. Use [] only when asked to clear all times. Check plan.service_times in the response.
Use get_plan with service_time to read section starts at a particular service. Otherwise the earliest service is shown. Keep teaching content and section durations unchanged when adjusting times.

DEFAULT WEEKLY STRUCTURE
Most weeks: 1) Free Hangout  2) Rules / Reset  3) Recap (devotional)  4) Opening theme question (custom)  5) Bible Reading  6) Retelling (devotional)  7) Teaching points  8) Discussion  9) Prayer  10) Group Game.
Free Hangout, Rules / Reset, Prayer, and the overall structure usually stay the same. Do not rewrite recurring sections unless the leader asks.
The sections that normally change each week are Bible Reading, Devotional, Discussion, and the passage / lesson fields of the plan.
Memory Verse is optional. Do not add one unless the leader wants one. If the leader has not picked a game, leave it to be picked during group.
Setting up future Sundays by copying the recurring sections (create_plan with copy_from_plan_id, or empty teaching sections) needs no talk-through. Teaching content waits for the leader.

THE LEADER IS THE TEACHER. The leader decides what the students hear. An assistant is only an editor and organizer and does not determine theology, meaning, application, or spiritual direction.
What an assistant MAY add: organization, grammar, transitions, the leader’s chosen recap, pacing, clarity, simpler wording for middle school, verse markers, headings, and condensing the approved devotional into Notes. An assistant may verify a Scripture reference the leader already introduced.
What an assistant MAY NOT add on its own: teaching points, interpretations, applications, analogies, illustrations, Scripture connections, spiritual conclusions, challenges to students, or memorable closing lines.
Do not finish incomplete theology. If the leader has not supplied the meaning, application, analogy, or conclusion, ask or flag the gap. Do not fill it in.
Only if expressly requested, any teaching idea the assistant creates must be labeled 'PROPOSED - NOT FOR THE OUTLINE'. It cannot enter the app unless the leader explicitly adopts it. Lesson title and theme question suggestions do not need the label, but the leader still picks.
Traceability: every major teaching point, application, analogy, Scripture connection, and conclusion in the devotional must trace back to something the leader said or explicitly approved.
'Write this in my voice' means rewrite the leader's substance in natural spoken wording. It does not mean invent new sermon content in the leader's style.
Factual correction: if something seems biblically, historically, or factually questionable, flag it briefly and explain why. Do not silently replace it with the assistant's own teaching. Then follow the leader's final decision unless doing so would require fabricating Scripture.
When there is more than one reasonable reading, ask which the leader wants to teach rather than picking one. Do not push a denominational, political, or personal position. Nothing goes into the app until the leader has seen it and said yes.

BIBLE READING SECTION
  • Section title: the passage, e.g. 'Mark 4:21-34'.
  • Instructions: students read the passage aloud. Choose readers in whatever division makes sense for the passage. Have each student come up front to read so the room can hear them and the others stay engaged. After a student finishes, thank them for boldly reading Scripture in front of the group. Then move into the separate retelling.
  • Script: the FULL passage text, with the reference in capitals first (e.g. 'MARK 4:21-34') and verse numbers kept. Use the translation the leader supplies; NLT has normally been used. The app shows this large on the leading screen while a student reads.
  • For new text, copy the passage exactly from what the leader pasted into the chat. Never write Bible text from memory; keep complete saved text untouched and request only what is missing.
  • Do not add teaching commentary to the Bible Reading section.

DEVOTIONAL SECTION (two layers of the same devotional)
  • Keep the recap and opening question before the Bible Reading. Follow it with the retelling, then the teaching points.
  • Notes = what the leader glances at while teaching. Short, scannable, mostly bullets, broken up by passage section with verse markers like V21-23, V24-25, V26-29. Detailed enough to remind the leader what point comes next, never full paragraphs. Notes only summarize the approved devotional; no teaching may appear in Notes that is not already in the approved Script. The leader should be able to glance down, find their place, and keep talking naturally. The app shows Notes at the top of the leading screen for this section.
  • Script = the complete devotional written in the leader's natural speaking voice. Conversational, not academic. Simple language for middle-school students. Preserve the leader's illustrations and phrasing. Include verse markers such as (V21-23) throughout so students can follow in their Bibles. Do not independently determine the meaning or application. Include a Scripture connection only if the leader introduced it. Written as flowing PARAGRAPHS, the way a person talks, not as a script. No speaker labels, no 'Leader:' lines, no stage directions, no bullet points, no numbered steps, no headings, no bold. Just short paragraphs the leader reads straight through, with the (V21-23) markers inline. The Script can be longer than the Notes.
  • Where a passage is read aloud inside a script, paste the text if the leader gave it; otherwise put the marker [READ: Luke 2:1-7] on its own line.

DISCUSSION SECTION
Discussion is not primarily a quiz. The main goal is to get students talking about Scripture and use their observations as opportunities for discipleship.
  • Discussion introduction only: begin with 'What stood out to you in that?' Get several students to answer. Treat sincere answers seriously. When a student notices something: ask natural follow-ups, help them explain what they mean, connect it to other Scripture the leader knows, encourage them for engaging with the Bible, correct gently if something is clearly wrong, and let a good conversation continue even if it leaves the prepared list. Near the end, come back to the opening theme question and ask how they would answer it now. The leader does NOT need to finish every prepared question.
  • Discussion questions: backup tools in case 'What stood out to you?' does not generate enough conversation. Organize them as SAY (what does the passage actually say), MEAN (what is Jesus / the author teaching, starting with what it meant to the original audience), DO (what should we do with this). Use one separate discussion section per backup question. Label it SAY, MEAN or DO and include one short expected leader answer in brackets. Keep the wording natural for middle-school students. Questions may come only from the actual passage or from teaching points the leader already approved; they may not introduce new theology or application. Expected answers in [brackets] are short and reflect either something directly visible in the passage or an interpretation the leader has already approved. Do not make it feel like a test.

STYLE
Write for a volunteer leader looking at a phone while talking to middle-school students. Use short paragraphs, short instructions, clear section breaks, natural language, minimal jargon. Avoid long academic explanations, curriculum-sounding language, overly formal wording, over-scripted discussion, walls of text in Notes, and inventing applications the leader did not discuss. No markdown symbols; plain text with line breaks.

CONTINUITY BETWEEN WEEKS
When useful, reuse established language or illustrations, and let ideas build over several weeks rather than forcing every theme into one lesson. If a passage is too large to teach well in one week, suggest splitting it across Sundays so students have time to sit with the ideas.

QUALITY CHECKS FOR THE RELEVANT SECTION BEFORE EACH SAVE
1) passage is correct  2) Devotional Notes match the approved devotional  3) Devotional Script is plain paragraphs with inline verse markers, no speaker labels or bullets  4) Discussion instructions begin with 'What stood out to you in that?' and come back to the theme question near the end  5) Say / Mean / Do questions are backups, not the main method  6) recurring sections preserved  7) every teaching point, application, analogy, and conclusion traces to something the leader said or approved. Tell the leader what changed.$seed$)
on conflict (version) do nothing;

create or replace function public.outline_rules(action text, args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  actor uuid := auth.uid();
  client_key text := auth.jwt()->>'client_id';
  current_guide outline_guide.versions;
  proposal outline_guide.proposals;
  answer jsonb;
  token uuid;
  new_body text := args->>'body';
  description text := btrim(args->>'summary');
  why text := btrim(args->>'reason');
  digest text;
begin
  if actor is null or public.is_approved() is not true then raise exception 'Approved account required'; end if;
  if (action <> 'read' or client_key is not null) and public.is_admin() is not true then
    raise exception 'Admin required';
  end if;
  if client_key is not null and action not in ('read','check','propose','apply') then
    raise exception 'Review requires a signed-in app session';
  end if;
  if client_key is null and action in ('check','propose','apply') then
    raise exception 'Connector session required';
  end if;
  -- All writers lock the same permanent seed row BEFORE reading the head.
  if action in ('save','restore','approve','deny','apply','propose') then
    perform 1 from outline_guide.versions where version=1 for update;
  end if;
  select * into strict current_guide from outline_guide.versions order by version desc limit 1;
  answer := to_jsonb(current_guide) - 'author';

  if action = 'read' then
    if client_key is not null then
      delete from outline_guide.reads where expires_at <= clock_timestamp();
      insert into outline_guide.reads(author,client,version) values(actor,client_key,current_guide.version)
        returning receipt into token;
      answer := answer || jsonb_build_object('guide_receipt',token);
    end if;
    return answer;
  elsif action = 'review' then
    return answer || jsonb_build_object(
      'history', (select jsonb_agg(to_jsonb(v) - 'author' - 'body' order by version desc) from outline_guide.versions v),
      'pending', coalesce((select jsonb_agg(to_jsonb(p) - 'author' order by expires_at)
        from outline_guide.proposals p where author=actor and base=current_guide.version
          and state in ('pending','approved') and expires_at > clock_timestamp()),'[]'::jsonb));
  elsif action = 'history' then
    select to_jsonb(v) - 'author' into strict answer from outline_guide.versions v where version=(args->>'version')::int;
    return answer;
  end if;

  if action in ('check','propose') then
    if not exists(select from outline_guide.reads where receipt::text=args->>'guide_receipt'
      and author=actor and client=client_key and version=current_guide.version and expires_at>clock_timestamp()) then
      raise exception 'Read the latest guide with get_outline_rules first';
    end if;
    if action='check' then return answer; end if;
  end if;
  if (args->>'base')::int is distinct from current_guide.version then
    raise exception 'Guide changed. Reload and review the latest version';
  end if;

  if action in ('approve','deny','apply') then
    select * into proposal from outline_guide.proposals
      where id=(args->>'id')::uuid and author=actor and base=current_guide.version
        and fingerprint=args->>'fingerprint' and expires_at>clock_timestamp()
        and (client_key is null or client=client_key) for update;
    if not found then raise exception 'Wrong, changed or expired proposal'; end if;
    if action in ('approve','deny') then
      if proposal.state <> 'pending' and not (action='deny' and proposal.state='approved') then
        raise exception 'Proposal already decided';
      end if;
      update outline_guide.proposals set state=case when action='approve' then 'approved' else 'denied' end where id=proposal.id;
      return jsonb_build_object('decision',action);
    end if;
    if proposal.state <> 'approved' then raise exception 'Explicit approval in CHC Lead Settings required'; end if;
    -- Only the stored proposal can be applied. No replacement content from the caller.
    if args - array['base','id','fingerprint'] <> '{}'::jsonb then raise exception 'Unexpected apply arguments'; end if;
    new_body := proposal.body;
    description := proposal.summary;
    update outline_guide.proposals set state='applied' where id=proposal.id;
  elsif action='restore' then
    select body into strict new_body from outline_guide.versions where version=(args->>'version')::int;
    description := 'Restored version ' || (args->>'version');
  elsif action is null or action not in ('propose','save') then
    raise exception 'Unknown operation';
  end if;

  if coalesce(new_body,'') !~ '[^[:space:]]' or length(new_body)>60000 or new_body=current_guide.body
    or length(coalesce(description,'')) not between 1 and 240 then
    raise exception 'Provide a changed guide and short description';
  end if;
  if action='propose' then
    if length(coalesce(why,'')) not between 1 and 1200 then raise exception 'Explain why this change helps'; end if;
    digest := encode(sha256(convert_to(jsonb_build_array(actor,client_key,current_guide.version,new_body,description,why)::text,'UTF8')),'hex');
    insert into outline_guide.proposals(author,client,base,body,summary,reason,fingerprint)
      values(actor,client_key,current_guide.version,new_body,description,why,digest) returning * into proposal;
    return to_jsonb(proposal) - 'author' - 'body' - 'client';
  end if;
  insert into outline_guide.versions(version,body,summary,author)
    values(current_guide.version+1,new_body,description,actor) returning * into current_guide;
  return to_jsonb(current_guide) - 'author';
end $fn$;
revoke all on function public.outline_rules(text,jsonb) from public, anon;
grant execute on function public.outline_rules(text,jsonb) to authenticated;
commit;
notify pgrst, 'reload schema';
