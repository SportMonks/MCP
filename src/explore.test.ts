import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { primeReferenceData, toolMap, getPrompt } from "./index.js";

const fetchMock = vi.fn<typeof fetch>();
function reply(data: unknown, has_more = false) {
  fetchMock.mockResolvedValueOnce(Response.json({ data, pagination: { has_more } }));
}
function url(n = 0) { return new URL(String(fetchMock.mock.calls[n][0])); }
async function call(name: string, args: Record<string, unknown>) {
  const { content } = await toolMap.get(name)!.handler(args);
  expect(content[0].text).not.toContain("\n");
  return JSON.parse(content[0].text);
}

beforeEach(() => {
  vi.stubEnv("SPORTMONKS_API_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock.mockReset());
  primeReferenceData([], []);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("focused lookups", () => {
  it.each([
    ["get_player", { id: -1 }], ["get_standings", { id: 8, season_id: 0 }],
    ["get_standings", { id: 8, includes: ["fake"] }], ["get_squad", {}],
    ["get_topscorers", { season_id: 8, type: "goals", limit: -1 }],
    ["get_season_stats", { entity_type: "team", entity_id: 8, season_id: 42, stat_types: [] }],
    ["get_match_facts", { fixture_id: 1, basis: "h2h", category: ["statistic_comparisons"] }],
  ] as const)("validates %s before downloading reference data %#", async (name, args) => {
    await expect(call(name, args)).rejects.toMatchObject({ kind: "validation_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses a complete domestic relation without another team lookup", async () => {
    reply({ id: 3, name: "Player", teams: [
      { team_id: 2, team: { id: 2, type: "national", name: "National" } },
      { team_id: 14, team: { id: 14, type: "domestic", name: "Club" } },
    ] });
    expect((await call("get_player", { id: 3 })).current_team).toEqual({ id: 14, name: "Club" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retrieves a missing position name from types only, retries after a failure, and reuses it", async () => {
    const row = { player: { id: 8, position_id: 24 } };
    reply([row]);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(call("get_totw", { league_id: 3 })).rejects.toMatchObject({ kind: "upstream_error" });
    reply([row]); reply([{ id: 24, name: "Goalkeeper" }]); reply([row]);
    for (let i = 0; i < 2; i++) {
      expect((await call("get_totw", { league_id: 3 })).players[0].position).toBe("Goalkeeper");
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(url(1).pathname).toBe("/v3/core/types");
    expect(url(3).pathname).toBe("/v3/core/types");
  });

  it("loads states only when omitted and never caches live scores", async () => {
    const fixture = { id: 8, state_id: 2, participants: [{ id: 1, meta: { location: "home" } }] };
    for (let goals = 0; goals < 2; goals++) {
      reply([{ ...fixture, scores: [{ description: "CURRENT", participant_id: 1, score: { goals } }] }]);
      if (!goals) reply([{ id: 2, short_name: "LIVE" }]);
      const r = await call("get_matches", { timeframe: "live" });
      expect(r.data[0]).toMatchObject({ scores: { home: goals }, state: "LIVE" });
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(url(1).pathname).toBe("/v3/football/states");
  });

  it("puts exact names before the cutoff and exposes both countries for clarification", async () => {
    const similar = Array.from({ length: 28 }, (_, index) => ({ id: index + 100, name: "A Super League " + index }));
    reply([...similar, { id: 1, name: "Super League", country: { name: "Switzerland" } },
      { id: 2, name: "Super League", country: { name: "Greece" } }]);
    const v = await call("search", { type: "league", query: "super LEAGUE" });
    expect(v.data).toHaveLength(25);
    expect(v.data.slice(0, 2).map((row: { country: string }) => row.country)).toEqual(["Switzerland", "Greece"]);
    expect(v.meta).toMatchObject({ ambiguous_league: true, possibly_more: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("season tables", () => {
  it("reads form and rule labels directly and makes no assumption from table position", async () => {
    reply([{ league_id: 8, position: 1, form: [{ form: "W", sort_order: 2 }, { form: "L", sort_order: 1 }] },
      { league_id: 8, position: 18, rule: { type_id: 10, type: { name: "Relegation" } } }]);
    const r = await call("get_standings", { id: 8, season_id: 44, includes: ["form", "rule"] });
    expect(r.meta.season_id).toBe(44);
    expect(r.data[0]).toMatchObject({ form: [{ result: "L" }, { result: "W" }], rule: null });
    expect(r.data[1].rule.name).toBe("Relegation");
    expect(url().pathname).toBe("/v3/football/standings/seasons/44");
    expect(url().searchParams.get("include")).toContain("form;rule.type");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a season belonging to another league, even with no rows", async () => {
    reply([{ league_id: 3, position: 10 }]);
    const args = { id: 8, season_id: 44 };
    await expect(call("get_standings", args)).rejects.toMatchObject({ kind: "validation_error" });
    reply([]); reply({ id: 44, league_id: 3 });
    await expect(call("get_standings", args)).rejects.toMatchObject({ kind: "validation_error" });
    expect(url(2).pathname).toBe("/v3/football/seasons/44");
  });

  it("distinguishes an unknown league from no standings", async () => {
    reply([]); reply({});
    await expect(call("get_standings", { id: 99 })).rejects.toMatchObject({ kind: "not_found" });
  });

  it("uses a league's already known current season on prompt fallback", async () => {
    reply({ id: 8, name: "Premier League", currentseason: { id: 44 } });
    reply([]); reply([]); reply([{ position: 1, participant: { name: "Club" } }]);
    await getPrompt("league_overview", { league_id: "8" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(url(3).pathname).toBe("/v3/football/standings/seasons/44");
  });
});

it("walks all Match Facts pages once per request with independent scopes and no cross-call reuse", async () => {
  for (const token of ["account-a", "account-b"]) {
    vi.stubEnv("SPORTMONKS_API_TOKEN", token);
    reply([{ basis: "h2h", scope: "all_matches", natural_language: "Cup" }], true);
    reply([{ basis: "team", scope: "league_matches", natural_language: "Team" }]);
    const r = await call("get_match_facts", { fixture_id: 5, basis: "both" });
    expect(r.h2h).toMatchObject({ meta: { returned: 1, scope: "all_matches" }, data: [{ natural_language: "Cup" }] });
    expect(r.team).toMatchObject({ meta: { returned: 1, scope: "league_matches" }, data: [{ natural_language: "Team" }] });
  }
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(fetchMock.mock.calls.map(([, opts]) => new Headers(opts?.headers).get("Authorization")))
    .toEqual(["account-a", "account-a", "account-b", "account-b"]);
});

it("keeps split-stage leaders apart and returns only the latest five form entries", async () => {
  const form = Array.from({ length: 10 }, (_, i) => ({ form: "W", sort_order: 10 - i }));
  reply([[20, 2], [15, 2], [20, 1], [15, 1]].map(([stage_id, position]) => ({
    stage_id, position, league_id: 8, stage: { id: stage_id, name: "Stage " + stage_id }, form,
  })));
  const r = await call("get_standings", { id: 8, season_id: 44, includes: ["form"] });
  expect(r.data.map((row: {stage:{id:number};position:number}) => [row.stage.id, row.position]))
    .toEqual([[15, 1], [15, 2], [20, 1], [20, 2]]);
  expect(r.data[0].form.map((entry: {sort_order:number}) => entry.sort_order)).toEqual([6, 7, 8, 9, 10]);
});

it("matches accents like the API for ranking and ambiguity", async () => {
  const similar = Array.from({ length: 28 }, (_, i) => ({ id: i + 100, name: "A Sao Paulo " + i }));
  reply([...similar, { id: 1, name: "São Paulo" }]);
  expect((await call("search", { type: "team", query: "Sao Paulo" })).data[0].id).toBe(1);
  reply([{ id: 2, name: "Primera División" }, { id: 3, name: "Primera Division" }]);
  expect((await call("search", { type: "league", query: "Primera Division" })).meta.ambiguous_league).toBe(true);
});

it.each([["Brondby", "Brøndby"], ["Wisla Plock", "Wisła Płock"], ["Kasimpasa", "Kasımpaşa"]])(
  "ranks the exact transliteration of %s before the cap", async (query, name) => {
    reply([...Array.from({ length: 28 }, (_, i) => ({ id: i + 1, name: "A " + query })), { id: 99, name }]);
    expect((await call("search", { type: "team", query })).data[0].id).toBe(99);
  });

it.each(["team_overview", "league_overview"])("keeps every split table identified in %s", async prompt => {
  const stage = (id: number, name: string) => ({
    stage: { id, name }, participant_id: 14, participant: { id: 14, name: "Club" }, position: 1,
    group: { id, name: "Group " + id }, points: 15 + id,
  });
  const fixtures = [{ id: 70, league: { id: 8, name: "League" } }];
  if (prompt === "team_overview") {
    reply({ id: 14, name: "Club" }); reply(fixtures); reply([]);
    reply({ id: 8, name: "League", currentseason: { id: 44 } });
  } else {
    reply({ id: 8, name: "League", currentseason: { id: 44 } }); reply([]); reply(fixtures);
  }
  reply([stage(2, "Championship"), stage(1, "Regular")]);
  const result = await getPrompt(prompt, { team_id: "14", league_id: "8" });
  expect(result.messages[0].content.text).toMatch(/Regular \/ Group 1.*Pts:16.*Championship \/ Group 2.*Pts:17/s);
});
