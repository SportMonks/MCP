import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { primeReferenceData, toolMap } from "./index.js";

const fetchMock = vi.fn<typeof fetch>();
const team = { type: "team", id: 14 };
const league = { type: "league", id: 8 };
const participants = [
  { id: 20, name: "Away", meta: { location: "away" } },
  { id: 14, name: "Home", meta: { location: "home" } },
];
const fixture = {
  id: 101, league: { id: 8, name: "Premier League" }, participants,
  state: { short_name: "FT" }, starting_at: "2026-03-29 12:00:00",
  scores: [
    { participant_id: 14, description: "CURRENT", score: { goals: 0 } },
    { participant_id: 20, description: "CURRENT", score: { goals: 1 } },
    { participant_id: 20, description: "1ST_HALF", score: { goals: 0 } },
  ],
};
function reply(data: unknown, more = false) {
  fetchMock.mockResolvedValueOnce(Response.json({ data, pagination: { has_more: more } }));
}
function url(n = 0) { return new URL(String(fetchMock.mock.calls[n][0])); }
async function call(args: Record<string, unknown>, tool = "get_matches") {
  return JSON.parse((await toolMap.get(tool)!.handler(args)).content[0].text);
}

beforeEach(() => {
  vi.stubEnv("SPORTMONKS_API_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock.mockReset());
  primeReferenceData([], []);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("match discovery", () => {
  it("answers the last five scores in one fixture read with no reference warm-up", async () => {
    reply(Array.from({ length: 5 }, (_, i) => ({ ...fixture, id: i + 1 })), true);
    const result = await call({ ...team, timeframe: "finished", limit: 5 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url().pathname).toMatch(/\/fixtures\/between\/.+\/14$/);
    expect(Object.fromEntries(url().searchParams)).toMatchObject({
      include: "participants;league;scores;state", per_page: "5", order: "desc", filters: "fixtureStates:5,7,8",
    });
    expect(result.data).toHaveLength(5);
    expect(result.data[0]).toMatchObject({ home_team_id: 14, away_team_id: 20, state: "FT", scores: { home: 0, away: 1 } });
    expect(result.meta).toMatchObject({ returned: 5, possibly_more: true, next_page: 2 });
  });

  it("preserves absent scores and pending games without inventing a draw", async () => {
    reply([{ ...fixture, scores: fixture.scores.slice(2) }, { ...fixture, state: { short_name: "NS" } },
      { ...fixture, scores: fixture.scores.map(s => ({ ...s, score: { goals: 0 } })) }]);
    const r = await call(league);
    expect(r.data.map((f: typeof fixture) => f.scores)).toEqual([
      { home: null, away: null }, { home: null, away: null }, { home: 0, away: 0 },
    ]);
  });

  it("allows all live matches and pages an unpaginated feed locally", async () => {
    reply([fixture, { ...fixture, id: 102 }]);
    const result = await call({ timeframe: "live", limit: 1, page: 2 });
    expect(url().pathname).toBe("/v3/football/livescores/inplay");
    expect(url().searchParams.has("filters")).toBe(false);
    expect(url().searchParams.has("per_page")).toBe(false);
    expect(url().searchParams.has("page")).toBe(false);
    expect(result.data.map((x: typeof fixture) => x.id)).toEqual([102]);
    expect(result.meta).toMatchObject({ page: 2, next_page: null, possibly_more: false });
  });

  it("filters a live team before local pagination", async () => {
    reply([{ ...fixture, id: 100, participants: [] }, fixture]);
    expect((await call({ ...team, timeframe: "live", limit: 1 })).data[0].id).toBe(101);
  });

  it("routes an explicit date without implicitly choosing a league", async () => {
    reply([fixture]);
    await call({ date: "2026-03-29", timezone: "Europe/Amsterdam", page: 2 });
    expect(url().pathname).toBe("/v3/football/fixtures/date/2026-03-29");
    expect(Object.fromEntries(url().searchParams)).toMatchObject({ timezone: "Europe/Amsterdam", page: "2" });
  });

  it("calculates tomorrow from the requested timezone even across daylight saving", async () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-03-28T23:15:00Z"));
    reply([fixture]);
    const r = await call({ ...team, timezone: "Europe/Amsterdam" });
    expect(r.meta.date_window).toEqual({ start: "2026-03-29", end: "2026-04-12" });
    expect(url().pathname).toContain("/between/2026-03-29/2026-04-12/14");
    expect(url().searchParams.get("timezone")).toBe("Europe/Amsterdam");
  });

  it("preserves the team on an explicit single date and the league filter on a range", async () => {
    reply([fixture]);
    reply([fixture]);
    await call({ ...team, date: "2026-03-29" });
    await call({ ...league, start_date: "2026-01-01", end_date: "2026-04-11", timezone: "UTC" });
    expect(url(0).pathname).toContain("/between/2026-03-29/2026-03-29/14");
    expect(url(1).searchParams.get("filters")).toBe("fixtureLeagues:8");
  });

  it("filters completed head-to-head dates in the API timezone and returns a bounded page", async () => {
    reply([{ ...fixture, starting_at: "2026-03-30 00:01:00" }, fixture]);
    const r = await call({ ...team, opponent_id: 20, date: "2026-03-29", timezone: "Europe/Amsterdam" });
    expect(url().pathname).toContain("/fixtures/head-to-head/14/20");
    expect(url().searchParams.get("timezone")).toBe("Europe/Amsterdam");
    expect(url().searchParams.has("per_page")).toBe(false);
    expect(r.data).toHaveLength(1);
    expect(r.data[0].starting_at).toBe(fixture.starting_at);
  });

  it("ignores unused null selectors on a legacy scoped request", async () => {
    reply([fixture]);
    await call({ ...team, opponent_id: null, timezone: null, date: null, start_date: null, end_date: null });
    expect(url().pathname).toMatch(/\/fixtures\/between\/.+\/14$/);
    expect(url().searchParams.has("timezone")).toBe(false);
  });

  it("keeps legacy scoped calls tolerant of extra fields and empty paging defaults", async () => {
    reply([fixture]);
    const result = await call({ ...team, season_id: 700, limit: null, page: "" });
    expect(result.data).toHaveLength(1);
    expect(url().pathname).toMatch(/\/fixtures\/between\/.+\/14$/);
    expect(url().searchParams.get("per_page")).toBe("20");
    expect(url().searchParams.has("season_id")).toBe(false);
    expect(url().searchParams.has("page")).toBe(false);
  });

  it.each([
    { timeframe: "live", team_id: 14 }, { date: "2026-03-29", league_id: 8 },
    { timeframe: "live", opponent_id: null }, { ...team, start_date: "2026-03-29", end_date: null },
    {}, { type: "team" }, { id: 4 }, { timeframe: "live", date: "2026-01-01" },
    { ...team, date: "2026-02-29" }, { ...team, date: "2026-01-01", start_date: "2026-01-01" },
    { ...team, timezone: "Atlantis/Moon" }, { ...team, start_date: "2026-01-01" },
    { ...league, start_date: "2026-01-01", end_date: "2026-04-12" },
    { ...team, start_date: "2026-01-02", end_date: "2026-01-01" },
    { ...team, opponent_id: 14 }, { ...league, opponent_id: 7 }, { ...team, opponent_id: 8, timeframe: "live" },
    { ...team, limit: 50, page: 402 }, { ...team, timezone: "CET" }, { ...team, timezone: "US/Eastern" },
    { ...team, limit: 51 }, { ...team, page: -1 }, { ...team, id: 9007199254740992 },
  ])("rejects incompatible or malformed choices before network activity %#", async args => {
    await expect(call(args)).rejects.toMatchObject({ kind: "validation_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks a missing team only on an empty result", async () => {
    reply([]); reply([]);
    await expect(call(team)).rejects.toMatchObject({ kind: "not_found" });
    expect(url(1).pathname).toBe("/v3/football/teams/14");
  });
});

describe("batched fixture details", () => {
  it("keeps requested order, preserves scores and identifies missing IDs", async () => {
    reply([{ ...fixture, id: 103 }, fixture]);
    const v = await call({ fixture_ids: [101, 102, 103], includes: ["xg"] }, "get_fixture_details");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url().pathname).toBe("/v3/football/fixtures/multi/101,102,103");
    expect(url().searchParams.get("include")).toContain("xGFixture");
    expect(v.data.map((x: typeof fixture) => x.id)).toEqual([101, 103]);
    expect(v.data[0].scores).toEqual({ home: 0, away: 1 });
    expect(v.meta).toMatchObject({ missing_ids: [102], returned: 2, partial: true });
  });

  it("returns the original single object when a legacy caller sends an unused null batch", async () => {
    reply(fixture);
    const v = await call({ fixture_id: 101, fixture_ids: null }, "get_fixture_details");
    expect(v.id).toBe(101);
    expect(url().pathname).toBe("/v3/football/fixtures/101");
  });

  it.each([{ fixture_ids: null }, { fixture_ids: [] }, { fixture_ids: [1, 1] }, { fixture_id: 1, fixture_ids: [1] },
    { fixture_ids: Array.from({ length: 11 }, (_, i) => i + 1) }])("requires one input and at most ten distinct IDs %#", async args => {
    await expect(call(args, "get_fixture_details")).rejects.toMatchObject({ kind: "validation_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it("retains historic as an unfiltered calendar window and composes league and completion filters", async () => {
  reply([fixture]); reply([fixture]);
  await call({ ...league, timeframe: "historic" });
  await call({ ...league, timeframe: "finished" });
  expect(url(0).searchParams.get("filters")).toBe("fixtureLeagues:8");
  expect(url(1).searchParams.get("filters")).toBe("fixtureLeagues:8;fixtureStates:5,7,8");
});

it.each([[26, "PEN"], [13, "TBA"], [16, "DELA"], [9, "PEN"]] as const)(
  "distinguishes pending and penalty states by ID %i even with the same label", async (id, short_name) => {
    const row = { ...fixture, state_id: id, state: { short_name } };
    reply([row]); reply(row);
    const expected = id === 9 ? { home: 0, away: 1 } : { home: null, away: null };
    expect((await call(team)).data[0]).toMatchObject({ state_id: id, scores: expected });
    expect((await call({ fixture_id: 101 }, "get_fixture_details")).scores).toEqual(expected);
  });

it("preserves current IANA names, corrects casing and explains rejected timezone parameters", async () => {
  reply([fixture]); reply([fixture]);
  await call({ ...team, timezone: "europe/amsterdam" });
  await call({ ...team, timezone: "Asia/Kolkata" });
  expect(url(0).searchParams.get("timezone")).toBe("Europe/Amsterdam");
  expect(url(1).searchParams.get("timezone")).toBe("Asia/Kolkata");
  fetchMock.mockResolvedValueOnce(Response.json({ message: "private" }, { status: 400 }));
  await expect(call({ ...team, timezone: "Europe/Amsterdam" })).rejects.toMatchObject({
    kind: "validation_error", howToFix: expect.stringContaining("UTC"), apiCode: undefined,
  });
  fetchMock.mockResolvedValueOnce(Response.json({ code: 5006, message: "private" }, { status: 400 }));
  await expect(call({ ...team, timezone: "Europe/Amsterdam" })).rejects.toMatchObject({
    kind: "validation_error", howToFix: expect.stringContaining("timezone"),
  });
});

it("uses inline lineup positions and standard types even from a cold start", async () => {
  const player = { id: 8, detailed_position_id: 77, detailedposition: { id: 77, name: "Winger" } };
  const lineups = [11, 12].map(type_id => ({ player, type_id, position: { id: 27, name: "Attacker" } }));
  reply([{ ...fixture, lineups }]);
  const r = await call({ fixture_ids: [101], includes: ["lineups"] }, "get_fixture_details");
  expect(r.data[0].lineups).toMatchObject([
    { type: "lineup", detailed_position: "Winger" }, { type: "bench", detailed_position: "Winger" },
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("limits explicit finished head-to-head queries to the same completion states", async () => {
  reply([fixture]);
  await call({ ...team, opponent_id: 20, timeframe: "finished" });
  expect(url().searchParams.get("filters")).toBe("fixtureStates:5,7,8");
});

it("never displays the only away participant as both sides", async () => {
  reply([{ ...fixture, participants: [participants[0]] }]);
  const r = await call({ timeframe: "live" });
  expect(r.data[0]).toMatchObject({
    home_team_id: null, away_team_id: 20, home_team: null, away_team: "Away", scores: { home: null, away: 1 },
  });
});

it("distinguishes no live games from a rejected account", async () => {
  reply([]);
  const r = await call({ timeframe: "live" });
  expect(r.data).toEqual([]);
  expect(r.meta.next_step).toContain("unknown");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("explains missing xG without inventing a denial, and preserves a real zero", async () => {
  reply([fixture, { ...fixture, id: 102, state_id: 1 },
    { ...fixture, id: 103, xGFixture: [{ participant_id: 14, type_id: 5304, data: { value: 0 } }] }]);
  const r = await call({ fixture_ids: [101, 102, 103], includes: ["xg"] }, "get_fixture_details");
  expect(r.data[0].xg_guidance).toContain("unknown");
  expect(r.data[1].xg_guidance).toContain("kick-off time");
  expect(r.data[2].xg[0].xg).toBe(0);
  expect(r.data[2]).not.toHaveProperty("xg_guidance");
});
