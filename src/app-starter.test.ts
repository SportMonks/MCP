import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appStarterTool } from "./app-starter.js";

const fetchMock = vi.fn<typeof fetch>();

async function starter(args: Record<string, unknown> = {}) {
  const result = await appStarterTool.handler(args);
  return JSON.parse(result.content[0].text);
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock.mockReset());
  vi.stubEnv("SPORTMONKS_API_TOKEN", "test-football-grant");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const cases = [
  ["odds_predictions", "include=participants;odds.market;odds.bookmaker;predictions.type", "14 days"],
  ["historical", "include=participants;scores;state", "5 years ago"],
  ["schedules", "include=participants;league;scores;state", "60 days ahead"],
  ["livescores", "filters=fixtureLeagues:8,9", "15-30 seconds"],
  ["xg", "include=xGFixture.type;participants;scores;state", "90 days ago"],
  ["statistics", "filters=teamstatisticSeasons:700", "GET /teams/seasons/700"],
  ["standings", "include=participant;details.type;form;rule.type", "GET /standings/seasons/700"],
] as const;

describe("onboarding using explicit choices", () => {
  it.each(cases.flatMap(row => (["create", "extend"] as const).map(mode => [mode, ...row] as const)))(
    "%s renders the %s recipe offline", async (mode, interest, query, rule) => {
      const choices = {
        interest, team_id: 44,
        ...(["statistics", "standings"].includes(interest) && { season_id: 700 }),
        ...(interest === "livescores" && { league_ids: [8, 9] }),
      };
      const result = await starter({ mode, ...choices });
      expect(result).toMatchObject({ status: "ready", mode, source: "explicit", choices });
      expect(result.prompt).toContain(query);
      expect(result.prompt).toContain(rule);
      expect(result.prompt).toContain("team ID 44");
      expect(result.prompt).toContain("SPORTMONKS_API_TOKEN");
      expect(result.prompt).toContain("Authorization");
      expect(result.prompt).toContain("without a Bearer prefix");
      expect(result.prompt).toContain(mode === "create" ? "#010028" : "existing app");
      expect(result.prompt).not.toMatch(/[{}]|api_token=|test-football-grant|npx/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([50, 51, 100])("respects the API filter limit for %i leagues in both live score variants", async length => {
    const league_ids = Array.from({ length }, (_, i) => i + 1);
    for (const mode of ["create", "extend"]) {
      for (const team_id of [undefined, 44]) {
        const { prompt, choices } = await starter({ mode, interest: "livescores", team_id, league_ids });
        expect(choices.league_ids).toEqual(league_ids);
        expect(prompt).not.toMatch(/[{}]|undefined/);
        const filters = [...prompt.matchAll(/filters=fixtureLeagues:([\d,]+)/g)].map(m => m[1].split(",").map(Number));
        expect(filters).toHaveLength(Math.ceil(length / 50));
        expect(prompt.match(/GET \/livescores\/inplay/g)).toHaveLength(filters.length);
        for (const group of filters) expect(group.length).toBeLessThanOrEqual(50);
        expect(filters.flat()).toEqual(league_ids);
        if (length > 50) {
          expect(prompt).not.toContain(league_ids.join(","));
          expect(prompt).toContain("partial results");
        }
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["create", "extend"])("builds a league-only %s request without a token", async mode => {
    vi.stubEnv("SPORTMONKS_API_TOKEN", undefined);
    const result = await starter({ mode, interest: "livescores", league_ids: [8, 9] });
    expect(result.choices).toEqual({ interest: "livescores", league_ids: [8, 9] });
    expect(result.prompt).toContain("filters=fixtureLeagues:8,9");
    expect(result.prompt).not.toMatch(/team_id|pinned|undefined|[{}]/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("distinguishes extending a project from creating one", async () => {
    const result = await starter({ mode: "extend", team_id: 44, interest: "xg" });
    expect(result.prompt).toContain("Add Expected Goals (xG) for team 44");
    expect(result.prompt).toContain("existing app");
    expect(result.prompt).not.toContain("#010028");
    expect(result.prompt).not.toMatch(/[{}]/);
  });

  it.each([
    ["odds_predictions", "filters=markets:1", "FULLTIME_RESULT_PROBABILITY"],
    ["odds_predictions", "Exclude stopped rows", "compare value numerically"],
    ["xg", "EXPECTED_GOALS (type 5304)", "participant_id to 44"],
    ["xg", "Keep finished fixtures only", "Read data.value"],
    ["statistics", "BALL_POSSESSION from value.average", "Zero or unreported"],
    ["livescores", "events.type", "client poll your backend"],
  ])("pins the correct data selection for %s", async (interest, field, guidance) => {
    const args = { interest, team_id: 44, season_id: interest === "statistics" ? 7 : undefined,
      league_ids: interest === "livescores" ? [8] : undefined };
    const result = await starter(args);
    expect(result.prompt).toContain(field);
    expect(result.prompt).toContain(guidance);
  });

  it.each([
    [{}, ["interest"]],
    [{ team_id: 44 }, ["interest"]],
    [{ interest: "historical" }, ["team_id"]],
    [{ interest: "statistics", team_id: 44 }, ["season_id"]],
    [{ interest: "standings", team_id: 44 }, ["season_id"]],
    [{ interest: "livescores", team_id: 44 }, ["league_ids"]],
    [{ interest: "livescores" }, ["league_ids"]],
    [{ league_ids: [8] }, ["interest"]],
  ] as const)("asks only for missing choices with %j", async (args, missing) => {
    const result = await starter(args);
    expect(result).toMatchObject({ status: "needs_input", missing });
    expect(result).not.toHaveProperty("prompt");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { mode: "deploy" }, { interest: "custom" }, { team_id: "1" }, { team_id: -1 }, { team_id: 0.1 },
    { season_id: 0 }, { league_ids: [] }, { league_ids: [1, 1] }, { league_ids: [2, -3] },
    { league_ids: Array.from({ length: 101 }, (_, i) => i + 1) },
    { user_id: 829 }, { api_token: "private" }, { prompt: "private" }, { use_saved: true }, { check_access: true },
    { interest: "livescores", season_id: 77 }, { interest: "statistics", league_ids: [8] },
  ])("rejects unsafe or inconsistent choices before any fetch %j", async args => {
    await expect(starter(args)).rejects.toMatchObject({ kind: "validation_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
