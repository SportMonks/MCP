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
  it("preserves absent scores and pending games without inventing a draw", async () => {
    reply({ id: 8, name: "Premier League" });
    reply([{ ...fixture, scores: fixture.scores.slice(2) }, { ...fixture, state: { short_name: "NS" } },
      { ...fixture, scores: fixture.scores.map(s => ({ ...s, score: { goals: 0 } })) }]);
    const r = await call(league);
    expect(r.data.map((f: typeof fixture) => f.scores)).toEqual([
      { home: null, away: null }, { home: null, away: null }, { home: 0, away: 0 },
    ]);
  });
});

it.each([[26, "PEN"], [13, "TBA"], [16, "DELA"], [9, "PEN"]] as const)(
  "distinguishes pending and penalty states by ID %i even with the same label", async (id, short_name) => {
    const row = { ...fixture, state_id: id, state: { short_name } };
    reply({ id: 14, name: "Home" });
    reply([row]); reply(row);
    const expected = id === 9 ? { home: 0, away: 1 } : { home: null, away: null };
    expect((await call(team)).data[0]).toMatchObject({ state_id: id, scores: expected });
    expect((await call({ fixture_id: 101 }, "get_fixture_details")).scores).toEqual(expected);
  });
