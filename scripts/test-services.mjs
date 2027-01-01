// Tests for the service clock. Run: npm run test:services
// Pure rules only (lib/services.ts): no network, no database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) && ctx.parentURL && fs.existsSync(new URL(spec + ".ts", ctx.parentURL))) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  },
});
const s = await import("../lib/services.ts");

const DAY = "2026-12-27";
const t = (clock, day = DAY) => new Date(`${day}T${clock}:00`).getTime();
const iso = (clock, day) => new Date(t(clock, day)).toISOString();
const plan = (more = ["11:00 AM"], extra = {}) => ({ scheduled_date: DAY, start_time: "9:00 AM", more_times: more, slot_minutes: 60, ...extra });
const secs = [10, 20, 30].map((duration_minutes) => ({ duration_minutes })); // 9:00, 9:10, 9:30, ends 10:00
const moment = (clock, { it = plan(), marks = [], here = {}, day } = {}) => s.momentAt(s.servicesOf(it, secs, marks, here), t(clock, day));
const at = (...a) => { const m = moment(...a); return `${m.phase} ${m.service?.label ?? ""}`.trim(); };

test("times: sorted, tidied, repeats dropped, bad ones refused", () => {
  assert.deepEqual(s.tidyTimes(["11", " 9:00am ", "", "9:00 AM"]), { start_time: "9:00 AM", more_times: ["11:00 AM"] });
  assert.deepEqual(s.tidyTimes(["", " "]), { start_time: null, more_times: [] });
  assert.equal(s.tidyTimes(["9:00 AM", "later"]), null);
  assert.equal(s.timesLabel(plan()), "9:00 AM and 11:00 AM");
  assert.equal(s.timesLabel(plan(["11:00 AM", "6:00 PM"])), "9:00 AM, 11:00 AM and 6:00 PM");
  assert.equal(s.timesLabel({ start_time: "9:00 AM" }), "9:00 AM"); // before v37 there is no more_times
  assert.equal(s.timesLabel({ start_time: null, more_times: null }), "");
});

test("a whole Sunday nobody taps End on", () => {
  assert.equal(at("08:59"), "before 9:00 AM");
  assert.equal(at("09:00"), "live 9:00 AM");
  assert.equal(at("09:59"), "live 9:00 AM");
  assert.equal(at("10:00"), "over 9:00 AM");
  assert.equal(at("10:44"), "over 9:00 AM");
  assert.equal(at("10:45"), "before 11:00 AM"); // handed over 15 minutes before
  assert.equal(at("11:00"), "live 11:00 AM");
  assert.equal(at("12:59"), "over 11:00 AM");
  assert.equal(at("13:00"), "done 11:00 AM");   // never perpetual overtime
  assert.equal(at("09:00", { day: "2026-12-30" }), "done 11:00 AM");
  assert.equal(at("09:00", { day: "2026-12-23" }), "before 9:00 AM");
});

test("no date or no time: no clock", () => {
  assert.equal(at("09:00", { it: plan([], { start_time: null }) }), "none");
  assert.equal(at("09:00", { it: plan([], { scheduled_date: null }) }), "none");
});

test("services close together, far apart, and overlapping", () => {
  assert.equal(at("10:04", { it: plan(["10:10 AM"]) }), "before 10:10 AM"); // not cut short: ends at 10:00
  assert.equal(at("09:58", { it: plan(["10:10 AM"]) }), "live 9:00 AM");
  assert.equal(at("09:50", { it: plan(["9:45 AM"]) }), "live 9:45 AM");
  assert.equal(at("10:59", { it: plan(["6:00 PM"]) }), "over 9:00 AM");
  assert.equal(at("11:00", { it: plan(["6:00 PM"]) }), "before 6:00 PM");  // an hour over, not all afternoon
});

test("ending a service moves everyone on, and reopening brings it back", () => {
  const row = (ended_at) => [{ id: "r1", created_at: iso("10:05"), service_start: iso("09:00"), ended_at }];
  assert.equal(at("10:06", { marks: row(iso("10:05")) }), "before 11:00 AM");
  assert.equal(at("10:06", { marks: row(null) }), "over 9:00 AM");
  assert.equal(moment("10:06", { marks: row(null) }).service.recapId, "r1");
  assert.equal(at("09:50", { marks: row(iso("09:40")) }), "before 11:00 AM"); // ended early
  assert.equal(at("10:06", { here: { [iso("09:00")]: iso("10:05") } }), "before 11:00 AM"); // recap still unsent
  const last = [{ id: "r2", created_at: iso("11:55"), service_start: iso("11:00"), ended_at: iso("11:55") }];
  assert.equal(at("11:56", { marks: last }), "done 11:00 AM");
});

test("Postgres writes the same moment differently", () => {
  const marks = [{ id: "r1", created_at: iso("10:05"), service_start: iso("09:00").replace(".000Z", "+00:00"), ended_at: iso("10:05").replace(".000Z", "+00:00") }];
  assert.equal(at("10:06", { marks }), "before 11:00 AM");
});

test("recaps from before services were kept, or whose time was edited, still count", () => {
  const old = (clock, day) => ({ id: clock, created_at: iso(clock, day) });
  assert.deepEqual(s.servicesOf(plan(), secs, [old("12:01"), old("10:01")]).map((x) => x.recapId), ["10:01", "12:01"]);
  assert.deepEqual(s.servicesOf(plan(), secs, [old("20:00", "2026-12-26")]).map((x) => x.recapId), [null, null]); // the night before
  assert.deepEqual(s.servicesOf(plan(), secs, [old("20:00", "2026-12-28")]).map((x) => x.recapId), [null, "20:00"]); // written up on Monday
  const moved = [{ id: "m", created_at: iso("10:05"), service_start: iso("08:50"), ended_at: iso("10:05") }];
  assert.equal(at("10:06", { marks: moved }), "before 11:00 AM");
});

test("points belong to the service they were scored in", () => {
  const ended = [{ id: "r1", created_at: iso("10:05"), service_start: iso("09:00"), ended_at: iso("10:05") }];
  const [a, b] = s.servicesOf(plan(), secs, ended);
  const whose = (clock) => [a, b].filter((x) => t(clock) >= x.open && t(clock) < x.close).map((x) => x.label).join();
  assert.equal(whose("08:30"), "9:00 AM");
  assert.equal(whose("10:04"), "9:00 AM");
  assert.equal(whose("10:06"), "11:00 AM");
  assert.equal(whose("12:59"), "11:00 AM");
  assert.equal(whose("13:01"), ""); // after the cutoff: nobody's
  const untouched = s.servicesOf(plan(), secs);
  assert.equal(untouched[0].close, untouched[1].open); // no gap, no overlap
});

test("pace: every phone against the plan for its own page", () => {
  const pace = (clock, i, o) => { const p = s.paceAt(moment(clock, o), secs, i, t(clock)); return p && `${p.kind} ${p.ms / 60000}`; };
  assert.equal(pace("08:35", 2), "before 25");
  assert.equal(pace("09:12", 1), "on 18");
  assert.equal(pace("09:12", 2), "ahead 18");
  assert.equal(pace("09:12", 0), "behind 2");
  assert.equal(pace("10:04", 0), "over 4"); // whatever page you're on
  assert.equal(pace("10:04", 2), "over 4");
  assert.equal(pace("14:00", 0), null);
});

test("a plan with no minutes uses its slot, then an hour", () => {
  const len = (it) => { const [x] = s.servicesOf(it, []); return (x.end - x.start) / 60000; };
  assert.equal(len(plan([], { slot_minutes: 45 })), 45);
  assert.equal(len(plan([], { slot_minutes: null })), 60);
});

test("spreadsheet: several service times survive the round trip", async () => {
  const x = await import("../lib/planXlsx.ts");
  const it = { ...plan(), id: "p", title: "Sunday", is_template: false };
  const back = await x.parseTemplate(await x.buildTemplate(it, [], [], [], {version:1, body:"Fixture"}));
  assert.deepEqual([back.itinerary.start_time, back.itinerary.more_times], ["9:00 AM", ["11:00 AM"]]);
  const one = await x.parseTemplate(await x.buildTemplate({ ...it, more_times: [] }, [], [], [], {version:1, body:"Fixture"}));
  assert.deepEqual([one.itinerary.start_time, one.itinerary.more_times], ["9:00 AM", []]);
});
