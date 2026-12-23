import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { primeReferenceData, toolMap } from "./index.js";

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
    ["get_player", { id: -1 }], ["get_squad", {}],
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
});
