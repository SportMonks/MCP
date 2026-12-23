import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SPORTMONKS_API_TOKEN = "test-api-token";
  process.env.VITEST = "true";
});

// The two small resource fixtures below use the same catalogue check as production.
vi.mock("./openapi-operations.js", () => ({
  PREVIOUS_CATALOGUE: "b80cd890d05cec06cb238c790e954071a2856eacbb1d29e1b77c20c211607985",
  CURRENT_CATALOGUE: "042aad9110e04c5024d6b5273e85a6927ffe7a04e1cf380c4e9592afb1ec31a0",
}));

vi.mock("@modelcontextprotocol/sdk/server/index.js", () => {
  class MockServer {
    setRequestHandler = vi.fn();
    connect = vi.fn();
  }

  return { Server: MockServer };
});

vi.mock("@modelcontextprotocol/sdk/server/stdio.js", () => {
  class MockTransport {}

  return { StdioServerTransport: MockTransport };
});

vi.mock("@modelcontextprotocol/sdk/types.js", () => ({
  CallToolRequestSchema: Symbol("CallToolRequestSchema"),
  ListToolsRequestSchema: Symbol("ListToolsRequestSchema"),
  ListResourcesRequestSchema: Symbol("ListResourcesRequestSchema"),
  ReadResourceRequestSchema: Symbol("ReadResourceRequestSchema"),
  ListPromptsRequestSchema: Symbol("ListPromptsRequestSchema"),
  GetPromptRequestSchema: Symbol("GetPromptRequestSchema"),
}));

import {
  DEFAULT_ODDS_RESULTS,
  DEFAULT_PLAYER_STAT_TYPES,
  DEFAULT_TEAM_STAT_TYPES,
  DOCUMENTATION_RESOURCE_TEXT,
  FOOTBALL_API_BASE_URL,
  MAX_LINEUP_STATS_ROWS,
  MAX_MATCH_RESULTS,
  MAX_ODDS_RESULTS,
  MAX_PRESSURE_TIMELINE_ROWS,
  MAX_SEASON_STATS_ROWS,
  MAX_SEARCH_RESULTS,
  MAX_TRANSFER_RESULTS,
  apiRequest,
  errorResponse,
  getPrompt,
  initializeReferenceData,
  jsonResponse,
  main,
  primeReferenceData,
  promptMap,
  prompts,
  readResource,
  resources,
  textResponse,
  toolMap,
  tools,
} from "./index.js";

function mockFetchJson(...responses: Array<{ data: unknown; status?: number; [key: string]: unknown }>) {
  return vi.fn().mockImplementation(async () => {
    const nextResponse = responses.shift();
    if (!nextResponse) {
      throw new Error("No more mocked responses available");
    }

    const status = nextResponse.status ?? 200;

    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(),
      json: () => Promise.resolve(nextResponse.data),
      text: () => Promise.resolve(JSON.stringify(nextResponse.data)),
    };
  });
}

function parseToolJson(result: { content: Array<{ text: string }> }) {
  return JSON.parse(result.content[0].text);
}

function primeDefaultReferenceData() {
  primeReferenceData(
    [
      { id: 11, code: "lineup", developer_name: "lineup", name: "Lineup" },
      { id: 12, code: "bench", developer_name: "bench", name: "Bench" },
      // Broad position types (resolved by get_totw via the types cache).
      { id: 24, code: "goalkeeper", developer_name: "GOALKEEPER", name: "Goalkeeper" },
      { id: 25, code: "defender", developer_name: "DEFENDER", name: "Defender" },
      { id: 26, code: "midfielder", developer_name: "MIDFIELDER", name: "Midfielder" },
      { id: 27, code: "attacker", developer_name: "ATTACKER", name: "Attacker" },
      { id: 129, code: "overall-matches-played", developer_name: "overall-matches-played" },
      { id: 130, code: "overall-won", developer_name: "overall-won" },
      { id: 131, code: "overall-draw", developer_name: "overall-draw" },
      { id: 132, code: "overall-lost", developer_name: "overall-lost" },
      { id: 133, code: "overall-goals-for", developer_name: "overall-goals-for" },
      { id: 134, code: "overall-conceded", developer_name: "overall-conceded" },
      { id: 179, code: "goal-difference", developer_name: "goal-difference" },
      { id: 187, code: "overall-points", developer_name: "overall-points" },
      { id: 208, code: "goal-topscorer", developer_name: "GOAL_TOPSCORER", model_type: "statistic", name: "Goal Topscorer" },
      { id: 209, code: "assist-topscorer", developer_name: "ASSIST_TOPSCORER", model_type: "statistic", name: "Assist Topscorer" },
      { id: 84, code: "yellowcards", developer_name: "YELLOWCARDS", model_type: "statistic", name: "Yellowcards" },
      { id: 301, code: "goal", developer_name: "goal", name: "Goal" },
      { id: 401, code: "possession", developer_name: "possession", name: "Possession" },
      { id: 402, code: "corners", developer_name: "corners", name: "Corners" },
      // Season/lineup statistic detail types (subset used by stats tools).
      { id: 34, code: "corners", developer_name: "CORNERS", name: "Corners" },
      { id: 41, code: "shots-off-target", developer_name: "SHOTS_OFF_TARGET", name: "Shots Off Target" },
      { id: 45, code: "ball-possession", developer_name: "BALL_POSSESSION", name: "Ball Possession %" },
      { id: 52, code: "goals", developer_name: "GOALS", name: "Goals" },
      { id: 78, code: "tackles", developer_name: "TACKLES", name: "Tackles" },
      { id: 79, code: "assists", developer_name: "ASSISTS", name: "Assists" },
      { id: 80, code: "passes", developer_name: "PASSES", name: "Passes" },
      { id: 86, code: "shots-on-target", developer_name: "SHOTS_ON_TARGET", name: "Shots On Target" },
      { id: 88, code: "goals-conceded", developer_name: "GOALS_CONCEDED", name: "Goals Conceded" },
      { id: 117, code: "key-passes", developer_name: "KEY_PASSES", name: "Key Passes" },
      { id: 118, code: "rating", developer_name: "RATING", name: "Rating" },
      { id: 119, code: "minutes-played", developer_name: "MINUTES_PLAYED", name: "Minutes Played" },
      { id: 194, code: "cleansheets", developer_name: "CLEANSHEET", name: "Cleansheets" },
      { id: 214, code: "team-wins", developer_name: "WIN", name: "Team Wins" },
      { id: 215, code: "team-draws", developer_name: "DRAW", name: "Team Draws" },
      { id: 216, code: "team-lost", developer_name: "LOST", name: "Team Lost" },
      { id: 321, code: "appearances", developer_name: "APPEARANCES", name: "Appearances" },
      { id: 1677, code: "shots", developer_name: "SHOTS", name: "Shots" },
      { id: 27253, code: "pass-stats", developer_name: "PASS_STATS", name: "Pass Stats" },
      // Transfer kinds (resolved by get_transfers via the types cache).
      { id: 219, code: "transfer", developer_name: "TRANSFER", name: "Transfer" },
      { id: 9688, code: "end-of-loan", developer_name: "END_OF_LOAN", name: "End of loan" },
      // Referee assignment roles (resolved by the get_fixture_details referees include).
      { id: 6, code: "referee", developer_name: "REFEREE", name: "Referee" },
      { id: 7, code: "referee-two", developer_name: "REFEREE_TWO", name: "1st Assistant" },
      { id: 8, code: "referee-three", developer_name: "REFEREE_THREE", name: "2nd Assistant" },
      { id: 9, code: "referee-four", developer_name: "REFEREE_FOUR", name: "4th Official" },
    ],
    [
      { id: 1, state: "NS", short_name: "NS", developer_name: "NOT_STARTED", name: "Not Started" },
      { id: 2, state: "LIVE", short_name: "LIVE", developer_name: "INPLAY", name: "In Play" },
    ],
  );
}

beforeEach(() => {
  primeDefaultReferenceData();
});

describe("Tool Registry", () => {
  const expectedTools = [
    "search",
    "get_player",
    "get_team",
    "get_league",
    "get_coach",
    "get_referee",
    "get_venue",
    "get_rivals",
    "get_squad",
    "get_matches",
    "get_match_preview",
    "get_fixture_details",
    "get_standings",
    "get_historic_seasons",
    "get_topscorers",
    "get_odds",
    "get_season_stats",
    "get_fixture_lineup_stats",
    "get_pressure_index",
    "get_transfers",
    "get_fixture_news",
    "get_match_facts",
    "get_commentaries",
    "get_totw",
  ];

  it("registers the split player, team, and league tools without the old get_entity tool", () => {
    expect(tools).toHaveLength(24);
    expect(tools.map((tool) => tool.name)).toEqual(expectedTools);
  });

  it("uses typed input schemas and the expected required fields", () => {
    expect(toolMap.get("search")?.inputSchema.required).toEqual(["query"]);
    expect(toolMap.get("get_player")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_team")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_league")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_coach")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_referee")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_venue")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_rivals")?.inputSchema.required).toEqual(["team_id"]);
    expect(toolMap.get("get_squad")?.inputSchema.required).toEqual(["team_id"]);
    expect(toolMap.get("get_matches")?.inputSchema.required).toEqual(["id", "type"]);
    expect(toolMap.get("get_match_preview")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_fixture_details")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_standings")?.inputSchema.required).toEqual(["id"]);
    expect(toolMap.get("get_historic_seasons")?.inputSchema.required).toEqual(["league_id"]);
    expect(toolMap.get("get_topscorers")?.inputSchema.required).toEqual(["season_id", "type"]);
    expect(toolMap.get("get_odds")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_season_stats")?.inputSchema.required).toEqual([
      "entity_id",
      "entity_type",
      "season_id",
    ]);
    expect(toolMap.get("get_fixture_lineup_stats")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_pressure_index")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_transfers")?.inputSchema.required).toEqual([]);
    expect(toolMap.get("get_fixture_news")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_match_facts")?.inputSchema.required).toEqual(["fixture_id", "basis"]);
    expect(toolMap.get("get_commentaries")?.inputSchema.required).toEqual(["fixture_id"]);
    expect(toolMap.get("get_totw")?.inputSchema.required).toEqual(["league_id"]);

    expect(toolMap.get("get_player")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_team")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_league")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_coach")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_referee")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_venue")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_rivals")?.inputSchema.properties.team_id).toMatchObject({ type: "integer" });
    expect(toolMap.get("search")?.inputSchema.properties.type).toMatchObject({
      enum: ["player", "team", "league", "coach", "referee", "venue", "all"],
    });
    expect(toolMap.get("get_squad")?.inputSchema.properties.team_id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_matches")?.inputSchema.properties.id).toMatchObject({ type: "integer" });
    expect(toolMap.get("get_match_preview")?.inputSchema.properties.id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_fixture_details")?.inputSchema.properties.fixture_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_standings")?.inputSchema.properties.id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_historic_seasons")?.inputSchema.properties.league_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_topscorers")?.inputSchema.properties.season_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_odds")?.inputSchema.properties.fixture_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_odds")?.inputSchema.properties.type).toMatchObject({
      enum: ["prematch", "premium"],
    });
    // The advertised includes enum and the handler whitelist are separate
    // literals — pin the schema side so they can't silently drift apart.
    expect(toolMap.get("get_fixture_details")?.inputSchema.properties.includes).toMatchObject({
      items: { enum: ["lineups", "events", "statistics", "predictions", "xg", "referees", "tv_stations"] },
    });
    expect(toolMap.get("get_season_stats")?.inputSchema.properties.entity_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_season_stats")?.inputSchema.properties.entity_type).toMatchObject({
      enum: ["player", "team"],
    });
    expect(toolMap.get("get_fixture_lineup_stats")?.inputSchema.properties.fixture_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_fixture_lineup_stats")?.inputSchema.properties.player_ids).toMatchObject({
      items: { type: "integer" },
    });
    expect(toolMap.get("get_pressure_index")?.inputSchema.properties.fixture_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_pressure_index")?.inputSchema.properties.mode).toMatchObject({
      enum: ["summary", "timeline"],
    });
    expect(toolMap.get("get_transfers")?.inputSchema.properties.entity_type).toMatchObject({
      enum: ["team", "player"],
    });
    expect(toolMap.get("get_transfers")?.inputSchema.properties.type).toMatchObject({
      enum: ["confirmed", "rumour"],
    });
    expect(toolMap.get("get_transfers")?.inputSchema.properties.timeframe).toMatchObject({
      enum: ["latest", "date_range"],
    });
    expect(toolMap.get("get_fixture_news")?.inputSchema.properties.fixture_id).toMatchObject({
      type: "integer",
    });
    expect(toolMap.get("get_fixture_news")?.inputSchema.properties.timing).toMatchObject({
      enum: ["prematch", "postmatch", "both"],
    });
    expect(toolMap.get("get_match_facts")?.inputSchema.properties.basis).toMatchObject({
      enum: ["h2h", "team", "both"],
    });
    expect(toolMap.get("get_match_facts")?.inputSchema.properties.category).toMatchObject({
      items: { enum: ["statistics", "streaks", "players", "coaches", "statistic_comparisons"] },
    });
  });
});

describe("Response Helpers", () => {
  it("jsonResponse returns structured JSON text", () => {
    const result = jsonResponse({ hello: "world" });
    expect(parseToolJson(result)).toEqual({ hello: "world" });
  });

  it("textResponse returns plain text content", () => {
    expect(textResponse("hello").content[0].text).toBe("hello");
  });

  it("errorResponse returns structured JSON errors", () => {
    const result = errorResponse(new Error("boom"));
    const parsed = parseToolJson(result);

    expect(result.isError).toBe(true);
    expect(parsed.ok).toBe(false);
    expect(parsed.error.message).not.toContain("boom");
    expect(parsed.error.how_to_fix).toContain("Retry");
  });
});

describe("Reference Data", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("starts without reaching the Football API and retries a failed first lookup", async () => {
    primeReferenceData([], []);
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    await main();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    await expect(toolMap.get("get_league")!.handler({ id: 501 })).rejects.toMatchObject({ kind: "upstream_error" });

    globalThis.fetch = mockFetchJson(
      { data: { data: { id: 501, name: "Premiership" } } },
    );
    const result = await toolMap.get("get_league")!.handler({ id: 501 });
    expect(parseToolJson(result)).toMatchObject({ id: 501 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("shares the first reference load across callers and reuses the result", async () => {
    primeReferenceData([], []);

    const fetchMock = mockFetchJson(
      {
        data: [{ id: 129, code: "overall-matches-played", developer_name: "overall-matches-played" }],
        pagination: { has_more: false },
      },
      {
        data: [{ id: 1, state: "NS", short_name: "NS", developer_name: "NOT_STARTED" }],
        pagination: { has_more: false },
      },
    );
    globalThis.fetch = fetchMock;

    await Promise.all([initializeReferenceData(), initializeReferenceData()]);
    await initializeReferenceData();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstUrl = new URL(fetchMock.mock.calls[0][0]);
    const secondUrl = new URL(fetchMock.mock.calls[1][0]);

    expect(firstUrl.origin + firstUrl.pathname).toBe("https://api.sportmonks.com/v3/core/types");
    expect(secondUrl.origin + secondUrl.pathname).toBe(`${FOOTBALL_API_BASE_URL}/states`);
    expect(firstUrl.searchParams.get("per_page")).toBe("50");
    expect(firstUrl.searchParams.get("order")).toBe("asc");
    expect(secondUrl.searchParams.get("per_page")).toBe("50");
    expect(secondUrl.searchParams.get("order")).toBe("asc");
  });
});

describe("apiRequest", () => {
  let originalFetch: typeof globalThis.fetch;
  let originalToken: string | undefined;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalToken = process.env.SPORTMONKS_API_TOKEN;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.SPORTMONKS_API_TOKEN = originalToken;
  });

  it("sends the API token only in the Authorization header", async () => {
    const fetchMock = mockFetchJson({ data: [] });
    globalThis.fetch = fetchMock;

    await apiRequest("/teams/14", { include: "country" });

    const calledUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(calledUrl.origin + calledUrl.pathname).toBe(`${FOOTBALL_API_BASE_URL}/teams/14`);
    expect(calledUrl.searchParams.has("api_token")).toBe(false);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "error", cache: "no-store" });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("test-api-token");
    expect(calledUrl.searchParams.get("include")).toBe("country");
  });

  it("throws a descriptive auth error when the token is missing", async () => {
    process.env.SPORTMONKS_API_TOKEN = "";
    globalThis.fetch = mockFetchJson({ data: [] });

    await expect(apiRequest("/teams/14")).rejects.toThrow("SPORTMONKS_API_TOKEN is not set");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws descriptive upstream errors", async () => {
    globalThis.fetch = mockFetchJson({ data: { error: "forbidden" }, status: 403 });

    await expect(apiRequest("/teams/14")).rejects.toThrow("Sportmonks rejected the request");
  });

  it("only exposes the API denial code on an explicit permission failure", async () => {
    globalThis.fetch = mockFetchJson(
      { status: 401, data: { code: 5007 } },
      { status: 403, data: { code: 5007 } },
    );
    const invalid = await apiRequest("/fixtures").then(jsonResponse, errorResponse);
    const denied = await apiRequest("/fixtures").then(jsonResponse, errorResponse);
    expect(parseToolJson(invalid).error).not.toHaveProperty("code");
    expect(parseToolJson(denied).error.code).toBe(5007);
  });

  it.each([
    [400, "validation_error", /parameter/i], [401, "authentication_error", /token/i],
    [403, "authentication_error", /access was denied/i], [404, "not_found", /resource/i],
    [422, "validation_error", /parameter/i], [429, "rate_limit_error", /rate limited/i],
    [503, "upstream_error", /503/],
  ] as const)("classifies HTTP %i without exposing private error text", async (status, type, message) => {
    globalThis.fetch = mockFetchJson({ status, data: { message: "private-message", link: "?api_token=test-api-token" } });
    const result = await apiRequest("/teams/14").then(jsonResponse, errorResponse);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/private-message|test-api-token/);
    expect(parseToolJson(result).error).toMatchObject({
      type, message: expect.stringMatching(message), how_to_fix: expect.any(String),
    });
  });

  it.each([
    [400, 5009, /legacy plan/i], [403, 5002, /include/i], [403, 5007, /endpoint/i],
  ] as const)("explains HTTP %i code %i without guessing entitlement", async (status, code, cause) => {
    globalThis.fetch = mockFetchJson({ status, data: { code, message: "private-message" } });
    const result = await apiRequest("/fixtures").then(jsonResponse, errorResponse);
    expect(parseToolJson(result).error).toMatchObject({
      type: "authentication_error", code, message: expect.stringMatching(cause),
    });
    expect(result.content[0].text).not.toContain("private-message");
  });

  it.each([5001, 5013])("get_fixture_details reports include error %i without upstream text", async (code) => {
    globalThis.fetch = mockFetchJson({
      status: 404,
      data: { code, message: "private-message", link: "?api_token=test-api-token" },
    });

    const result = await toolMap.get("get_fixture_details")!.handler({ fixture_id: 42, includes: ["xg"] }).catch(errorResponse);
    expect(parseToolJson(result).error).toMatchObject({
      type: "upstream_error",
      code,
      message: expect.stringMatching(code === 5001 ? /unknown include/i : /unavailable relation/i),
      how_to_fix: expect.stringMatching(/include/i),
    });
    expect(JSON.stringify(result)).not.toMatch(/private-message|test-api-token|check the provided id/i);
  });

  it.each(["network", "malformed JSON"])("keeps private %s details out of errors", async (failure) => {
    globalThis.fetch = failure === "network"
      ? vi.fn().mockRejectedValue(new Error("private-message"))
      : vi.fn().mockResolvedValue(new Response("private-message"));
    const result = await apiRequest("/teams/14").catch(errorResponse);
    expect(result).toMatchObject({ isError: true });
    expect(JSON.stringify(result)).toContain("upstream_error");
    expect(JSON.stringify(result)).not.toContain("private-message");
  });

  it("throws a timeout error when the request takes too long", async () => {
    vi.useFakeTimers();

    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });

    const pending = apiRequest("/teams/14");
    vi.advanceTimersByTime(20_000);
    await expect(pending).rejects.toThrow("did not respond within");

    vi.useRealTimers();
  });

  it.each([
    ["0", "1800000000", { retry_after_seconds: 0, reset_at: 1800000000 }, "1800000000"],
    ["0", "", { retry_after_seconds: 0 }, "Avoid repeated"],
    ["60", "1800000060", { retry_after_seconds: 60, reset_at: 1800000060 }, "Wait 60 seconds"],
    ["42", "-12", { retry_after_seconds: 42 }, "Wait 42 seconds"],
    ["5s", "1800000001", { reset_at: 1800000001 }, "1800000001"],
    ["1.5", "99999999999999999999", {}, "Avoid repeated"],
    ["9007199254740991", "9007199254740992", { retry_after_seconds: Number.MAX_SAFE_INTEGER }, "Wait 9007199254740991 seconds"],
    ["00000000000000001", "0000000000000000", { reset_at: 0 }, "Unix time 0"],
    ["9007199254740992", "00000000000000001", {}, "Avoid repeated"],
    ["", "", {}, "Avoid repeated"],
  ] as const)("returns safe 429 timing for Retry-After=%s and reset=%s", async (retry, reset, expected, guidance) => {
    const headers = new Headers();
    if (retry) headers.set("Retry-After", retry);
    if (reset) headers.set("X-RateLimit-Reset", reset);
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 429, headers }));

    const result = await apiRequest("/fixtures").then(jsonResponse, errorResponse);
    expect(result).toMatchObject({ isError: true });
    expect(parseToolJson(result).error).toEqual({
      type: "rate_limit_error",
      message: expect.any(String),
      how_to_fix: expect.stringContaining(guidance),
      details: null,
      ...expected,
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("reports a suspended buffer without exposing upstream text or reset codes", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(
      { reason: "BUFFER_SUSPENDED", message: "private-message", reset_code: "private-code" },
      { status: 429, headers: { "Retry-After": "42" } },
    ));
    const result = await apiRequest("/fixtures").then(jsonResponse, errorResponse);
    expect(parseToolJson(result).error).toMatchObject({
      retry_after_seconds: 42, reason: "BUFFER_SUSPENDED",
    });
    expect(JSON.stringify(result)).not.toContain("private-");
  });
});

describe("Tool Handlers", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it("search defaults to all entity types (including coaches, referees, venues) and caps results", async () => {
    // Order matches the fan-out: player, team, league, coach, referee, venue.
    globalThis.fetch = mockFetchJson(
      { data: [{ id: 2, name: "Zed Player" }] },
      { data: [{ id: 3, name: "Arsenal" }] },
      { data: [{ id: 1, name: "Premier League" }] },
      { data: [{ id: 5, name: "Coach Bob" }] },
      { data: [{ id: 7, name: "Ref Dave" }] },
      { data: [{ id: 9, name: "Wembley" }] },
    );

    const result = await toolMap.get("search")!.handler({ query: "ars" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { id: 3, entity_type: "team", name: "Arsenal", country: null },
      { id: 5, entity_type: "coach", name: "Coach Bob", country: null },
      { id: 1, entity_type: "league", name: "Premier League", country: null },
      { id: 7, entity_type: "referee", name: "Ref Dave", country: null },
      { id: 9, entity_type: "venue", name: "Wembley", country: null },
      { id: 2, entity_type: "player", name: "Zed Player", country: null },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 6, cap: MAX_SEARCH_RESULTS, possibly_more: false });

    expect(globalThis.fetch).toHaveBeenCalledTimes(6);

    const firstUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(firstUrl.pathname).toBe("/v3/football/players/search/ars");
    expect(Number(firstUrl.searchParams.get("per_page"))).toBeGreaterThanOrEqual(MAX_SEARCH_RESULTS);
    expect(firstUrl.searchParams.get("include")).toBe("country");
    const coachUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[3][0]);
    expect(coachUrl.pathname).toBe("/v3/football/coaches/search/ars");
    const refUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[4][0]);
    expect(refUrl.pathname).toBe("/v3/football/referees/search/ars");
    const venueUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[5][0]);
    expect(venueUrl.pathname).toBe("/v3/football/venues/search/ars");
  });

  it("search uses the venues endpoint when type=venue", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 206, name: "Old Trafford", country: { name: "England" } }],
    });

    const result = await toolMap.get("search")!.handler({ query: "Old Trafford", type: "venue" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { id: 206, entity_type: "venue", name: "Old Trafford", country: "England" },
    ]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/venues/search/Old%20Trafford");
    expect(calledUrl.searchParams.get("include")).toBe("country");
  });

  it("search uses the referees endpoint when type=referee", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 14532, name: "Anthony Taylor", country: { name: "England" } }],
    });

    const result = await toolMap.get("search")!.handler({ query: "Taylor", type: "referee" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { id: 14532, entity_type: "referee", name: "Anthony Taylor", country: "England" },
    ]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/referees/search/Taylor");
    expect(calledUrl.searchParams.get("include")).toBe("country");
  });

  it("search uses the coaches endpoint when type=coach", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 455361, name: "Josep Guardiola i Sala", country: { name: "Spain" } }],
    });

    const result = await toolMap.get("search")!.handler({ query: "Guardiola", type: "coach" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { id: 455361, entity_type: "coach", name: "Josep Guardiola i Sala", country: "Spain" },
    ]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/coaches/search/Guardiola");
    expect(calledUrl.searchParams.get("include")).toBe("country");
  });

  it("search uses a single exact endpoint when a specific type is provided", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 14, name: "Arsenal", country: { name: "England" } }],
    });

    const result = await toolMap.get("search")!.handler({ query: "Arsenal", type: "team" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { id: 14, entity_type: "team", name: "Arsenal", country: "England" },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, cap: MAX_SEARCH_RESULTS, possibly_more: false });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/teams/search/Arsenal");
    expect(calledUrl.searchParams.get("include")).toBe("country");
  });

  it("get_player delegates to the exact player entity flow", async () => {
    globalThis.fetch = mockFetchJson(
      {
        data: [
          {
            id: 758,
            display_name: "James Tavernier",
            date_of_birth: "1991-10-31",
            position: { name: "Right Back" },
            nationality: { name: "England" },
            teams: [{ id: 62, type: "domestic" }],
          },
        ],
      },
      {
        data: {
          id: 62,
          name: "Rangers",
        },
      },
    );

    const result = await toolMap.get("get_player")!.handler({ id: 758 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 758,
      name: "James Tavernier",
      position: "Right Back",
      nationality: "England",
      date_of_birth: "1991-10-31",
      current_team: { id: 62, name: "Rangers" },
    });
  });

  it("get_team uses the exact team endpoint and output shape, including the current coach", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 14,
        name: "Arsenal",
        country: { name: "England" },
        venue: { name: "Emirates Stadium" },
        coaches: [
          // A former coach (inactive) plus the current one — only active is used.
          { active: false, coach_id: 9, coach: { id: 9, name: "Unai Emery" } },
          { active: true, coach_id: 523817, coach: { id: 523817, name: "Mikel Arteta" } },
        ],
      },
    });

    const result = await toolMap.get("get_team")!.handler({ id: 14 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 14,
      name: "Arsenal",
      country: "England",
      venue: "Emirates Stadium",
      coach: { id: 523817, name: "Mikel Arteta" },
    });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/teams/14");
    expect(calledUrl.searchParams.get("include")).toBe("venue;country;coaches.coach");
  });

  it("get_team returns coach null when no active coach is recorded", async () => {
    globalThis.fetch = mockFetchJson({
      data: { id: 14, name: "Arsenal", country: { name: "England" }, venue: { name: "Emirates Stadium" }, coaches: [{ active: false, coach_id: 9, coach: { id: 9, name: "Unai Emery" } }] },
    });
    const parsed = parseToolJson(await toolMap.get("get_team")!.handler({ id: 14 }));
    expect(parsed.coach).toBeNull();
  });

  it("get_coach mirrors get_player and resolves the active club as current_team", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 455361,
        display_name: "Josep Guardiola i Sala",
        date_of_birth: "1971-01-18",
        nationality: { name: "Spain" },
        teams: [
          // An ended appointment plus the active one — current_team is the active club.
          { active: false, team_id: 70, team: { id: 70, name: "Bayern München" }, start: "2013-07-01", end: "2016-06-30" },
          { active: true, team_id: 9, team: { id: 9, name: "Manchester City" }, start: "2016-07-01", end: "2027-06-30" },
        ],
      },
    });

    const result = await toolMap.get("get_coach")!.handler({ id: 455361 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 455361,
      name: "Josep Guardiola i Sala",
      nationality: "Spain",
      date_of_birth: "1971-01-18",
      current_team: { id: 9, name: "Manchester City" },
    });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/coaches/455361");
    expect(calledUrl.searchParams.get("include")).toBe("nationality;teams.team");
  });

  it("get_coach picks the permanent, latest-start club among multiple active relations", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 455361, display_name: "Multi Coach", date_of_birth: "1971-01-18", nationality: { name: "Spain" },
        teams: [
          // A caretaker role with the newest start must lose to a permanent one.
          { active: true, temporary: true, team_id: 100, team: { id: 100, name: "Caretaker Club" }, start: "2024-01-01" },
          { active: true, temporary: false, team_id: 200, team: { id: 200, name: "Older Permanent" }, start: "2020-01-01" },
          { active: true, temporary: false, team_id: 300, team: { id: 300, name: "Newer Permanent" }, start: "2022-01-01" },
          // inactive rows are never eligible.
          { active: false, temporary: false, team_id: 400, team: { id: 400, name: "Past Club" }, start: "2026-01-01" },
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_coach")!.handler({ id: 455361 }));
    expect(parsed.current_team).toEqual({ id: 300, name: "Newer Permanent" });
  });

  it("get_coach returns current_team null when the coach has no active appointment", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 999, display_name: "Retired Gaffer", date_of_birth: "1950-01-01", nationality: { name: "England" },
        teams: [{ active: false, team_id: 1, team: { id: 1, name: "Old Club" }, start: "1990-01-01", end: "1995-01-01" }],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_coach")!.handler({ id: 999 }));
    expect(parsed.current_team).toBeNull();
    expect(parsed).toMatchObject({ id: 999, name: "Retired Gaffer", nationality: "England", date_of_birth: "1950-01-01" });
  });

  it("get_referee returns a profile (coach field set minus team), falling back to country for nationality", async () => {
    // Real shape observed live: nationality is null on the referee record; the
    // populated origin is in `country` (Anthony Taylor -> England).
    globalThis.fetch = mockFetchJson({
      data: {
        id: 14532,
        display_name: "Anthony Taylor",
        date_of_birth: "1978-10-20",
        nationality: null,
        country: { id: 462, name: "England" },
      },
    });

    const result = await toolMap.get("get_referee")!.handler({ id: 14532 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 14532,
      name: "Anthony Taylor",
      nationality: "England",
      date_of_birth: "1978-10-20",
    });
    expect(parsed.current_team).toBeUndefined(); // referees have no team

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/referees/14532");
    expect(calledUrl.searchParams.get("include")).toBe("nationality;country");
  });

  it("get_venue returns the full record including address and coordinates", async () => {
    // Real shape observed live (Old Trafford, venue 206).
    globalThis.fetch = mockFetchJson({
      data: {
        id: 206,
        name: "Old Trafford",
        city_name: "Manchester",
        city: { id: 1, name: "Manchester" },
        country: { id: 462, name: "England" },
        capacity: 74879,
        surface: "grass",
        address: "Sir Matt Busby Way",
        latitude: 53.463056,
        longitude: -2.291389,
        image_path: "https://cdn.example/og.png",
      },
    });

    const result = await toolMap.get("get_venue")!.handler({ id: 206 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 206,
      name: "Old Trafford",
      city: "Manchester",
      country: "England",
      capacity: 74879,
      surface: "grass",
      address: "Sir Matt Busby Way",
      coordinates: { latitude: 53.463056, longitude: -2.291389 },
    });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/venues/206");
    expect(calledUrl.searchParams.get("include")).toBe("country;city");
  });

  it("get_venue returns coordinates null when latitude/longitude are absent", async () => {
    globalThis.fetch = mockFetchJson({
      data: { id: 99, name: "Backstreet Ground", city_name: "Nowhere", capacity: null, surface: null, address: null },
    });
    const parsed = parseToolJson(await toolMap.get("get_venue")!.handler({ id: 99 }));
    expect(parsed).toMatchObject({ id: 99, name: "Backstreet Ground", city: "Nowhere", country: null, coordinates: null });
  });

  it("get_venue keeps a legitimate 0 coordinate (equator / prime meridian)", async () => {
    // The guard is `!== null`, not truthiness, so lat/lng of 0 survive.
    globalThis.fetch = mockFetchJson({
      data: { id: 100, name: "Null Island FC", city_name: "Null Island", latitude: 0, longitude: 0 },
    });
    const parsed = parseToolJson(await toolMap.get("get_venue")!.handler({ id: 100 }));
    expect(parsed.coordinates).toEqual({ latitude: 0, longitude: 0 });
  });

  it("get_venue returns coordinates null when only one of latitude/longitude is present", async () => {
    // A half-populated pair collapses to null (the && guard, not ||).
    globalThis.fetch = mockFetchJson({
      data: { id: 101, name: "Half Coords Ground", city_name: "Halfton", latitude: 50.1, longitude: null },
    });
    const parsed = parseToolJson(await toolMap.get("get_venue")!.handler({ id: 101 }));
    expect(parsed.coordinates).toBeNull();
  });

  it("get_venue falls back to the city include when city_name is absent", async () => {
    globalThis.fetch = mockFetchJson({
      data: { id: 102, name: "Inc Ground", city: { id: 3, name: "Cityton" }, country: { name: "England" } },
    });
    const parsed = parseToolJson(await toolMap.get("get_venue")!.handler({ id: 102 }));
    expect(parsed.city).toBe("Cityton");
  });

  it("get_rivals resolves rival names via the rival include with team_id/returned meta", async () => {
    // Real shape observed live: row is {team_id, rival_id, id}; the `rival`
    // include nests the rival team (Liverpool 8 -> Man United 14).
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1246, sport_id: 1, team_id: 8, rival_id: 14, rival: { id: 14, name: "Manchester United", short_code: "MUN" } },
        { id: 1247, sport_id: 1, team_id: 8, rival_id: 11, rival: { id: 11, name: "Everton", short_code: "EVE" } },
      ],
    });

    const result = await toolMap.get("get_rivals")!.handler({ team_id: 8 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { rival_team_id: 14, rival_team_name: "Manchester United", rival_short_code: "MUN" },
      { rival_team_id: 11, rival_team_name: "Everton", rival_short_code: "EVE" },
    ]);
    expect(parsed.meta).toEqual({ team_id: 8, returned: 2 });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/rivals/teams/8");
    expect(calledUrl.searchParams.get("include")).toBe("rival");
  });

  it("get_rivals returns an empty list (not an error) when a real team has no rival data", async () => {
    // First call: rivals empty. Second call: the team existence probe confirms
    // the team is real, so empty (not not_found) is returned.
    const fetchMock = mockFetchJson({ data: [] }, { data: { id: 100000, name: "Some FC" } });
    globalThis.fetch = fetchMock;
    const parsed = parseToolJson(await toolMap.get("get_rivals")!.handler({ team_id: 100000 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toEqual({ team_id: 100000, returned: 0 });
    expect(fetchMock.mock.calls).toHaveLength(2);
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe("/v3/football/teams/100000");
  });

  it("get_rivals reports not_found when the team itself is unknown", async () => {
    // The rivals endpoint returns 200 + [] for unknown teams; the existence
    // probe (id-less placeholder) is what surfaces not_found.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: null } });
    await expect(toolMap.get("get_rivals")!.handler({ team_id: 999999999 })).rejects.toMatchObject({
      kind: "not_found",
    });
  });

  it("get_rivals falls back to the flat rival_id when the rival include is absent", async () => {
    // If the `rival` include is missing (e.g. tier coverage), the id still
    // resolves from the flat rival_id field; name/short_code fall back to null.
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1246, team_id: 8, rival_id: 14 },
        { id: 1247, team_id: 8, rival_id: 11, rival: { name: "No Id Club", short_code: "NIC" } },
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_rivals")!.handler({ team_id: 8 }));
    expect(parsed.data).toEqual([
      { rival_team_id: 14, rival_team_name: null, rival_short_code: null },
      { rival_team_id: 11, rival_team_name: "No Id Club", rival_short_code: "NIC" },
    ]);
    expect(parsed.meta).toEqual({ team_id: 8, returned: 2 });
  });

  it("get_rivals drops rows whose id cannot be resolved and counts returned post-filter", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, team_id: 8, rival_id: 14, rival: { id: 14, name: "Manchester United", short_code: "MUN" } },
        { id: 2, team_id: 8 },
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_rivals")!.handler({ team_id: 8 }));
    expect(parsed.data).toEqual([
      { rival_team_id: 14, rival_team_name: "Manchester United", rival_short_code: "MUN" },
    ]);
    expect(parsed.meta).toEqual({ team_id: 8, returned: 1 });
  });

  it("get_rivals normalizes a missing or empty short_code to null while keeping the rival", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, team_id: 8, rival_id: 70, rival: { id: 70, name: "Some Club" } },
        { id: 2, team_id: 8, rival_id: 71, rival: { id: 71, name: "Blank Code FC", short_code: "" } },
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_rivals")!.handler({ team_id: 8 }));
    expect(parsed.data).toEqual([
      { rival_team_id: 70, rival_team_name: "Some Club", rival_short_code: null },
      { rival_team_id: 71, rival_team_name: "Blank Code FC", rival_short_code: null },
    ]);
    expect(parsed.meta).toEqual({ team_id: 8, returned: 2 });
  });

  it("get_rivals resolves the rival name via getPreferredName (display_name, trimmed)", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 1, team_id: 8, rival_id: 14, rival: { id: 14, display_name: "Man Utd ", short_code: "MUN" } }],
    });
    const parsed = parseToolJson(await toolMap.get("get_rivals")!.handler({ team_id: 8 }));
    expect(parsed.data).toEqual([
      { rival_team_id: 14, rival_team_name: "Man Utd", rival_short_code: "MUN" },
    ]);
    expect(parsed.meta).toEqual({ team_id: 8, returned: 1 });
  });

  it("get_commentaries returns only key moments (goals + cards), sorted by order, with folded stoppage minutes", async () => {
    // Real shape: each line has minute, extra_minute, is_goal, is_important,
    // order. Non-important lines (kickoff, big chances) are dropped; the rest
    // are re-sorted by order so a same-minute card-then-goal reads correctly.
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, fixture_id: 99, comment: "First Half starts.", minute: null, extra_minute: null, is_goal: false, is_important: false, order: 1 },
        { id: 2, fixture_id: 99, comment: "Goal! at 24'", minute: 24, extra_minute: null, is_goal: true, is_important: true, order: 28 },
        { id: 3, fixture_id: 99, comment: "Yellow card at 24'", minute: 24, extra_minute: null, is_goal: false, is_important: true, order: 27 },
        { id: 4, fixture_id: 99, comment: "Big chance missed", minute: 30, extra_minute: null, is_goal: false, is_important: false, order: 30 },
        { id: 5, fixture_id: 99, comment: "Yellow card in stoppage", minute: 45, extra_minute: 9, is_goal: false, is_important: true, order: 53 },
      ],
    });

    const result = await toolMap.get("get_commentaries")!.handler({ fixture_id: 99 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { minute: 24, comment: "Yellow card at 24'", is_goal: false },
      { minute: 24, comment: "Goal! at 24'", is_goal: true },
      { minute: "45+9", comment: "Yellow card in stoppage", is_goal: false },
    ]);
    expect(parsed.meta).toEqual({ fixture_id: 99, returned: 3 });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/commentaries/fixtures/99");
    expect(calledUrl.searchParams.get("include")).toBeNull();
    // The by-fixture endpoint returns everything in one response and ignores
    // page/per_page, so the tool must not send them.
    expect(calledUrl.searchParams.get("page")).toBeNull();
    expect(calledUrl.searchParams.get("per_page")).toBeNull();
  });

  it("get_commentaries normalizes a null minute and a missing is_goal field", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        // is_goal omitted -> coerced to false; null minute -> null.
        { id: 1, comment: "Important line with no clock", minute: null, extra_minute: null, is_important: true, order: 5 },
        // null minute wins over extra_minute (no "null+5").
        { id: 2, comment: "Null minute with stoppage set", minute: null, extra_minute: 5, is_goal: false, is_important: true, order: 6 },
      ],
    });

    const parsed = parseToolJson(await toolMap.get("get_commentaries")!.handler({ fixture_id: 99 }));
    expect(parsed.data).toEqual([
      { minute: null, comment: "Important line with no clock", is_goal: false },
      { minute: null, comment: "Null minute with stoppage set", is_goal: false },
    ]);
    expect(parsed.meta).toEqual({ fixture_id: 99, returned: 2 });
  });

  it("get_commentaries returns all key moments without a cap", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      comment: `Card ${i + 1}`,
      minute: i + 1,
      extra_minute: null,
      is_goal: false,
      is_important: true,
      order: i + 1,
    }));
    globalThis.fetch = mockFetchJson({ data: lines });

    const parsed = parseToolJson(await toolMap.get("get_commentaries")!.handler({ fixture_id: 99 }));
    expect(parsed.data).toHaveLength(30);
    expect(parsed.meta).toEqual({ fixture_id: 99, returned: 30 });
  });

  it("get_commentaries returns an empty list for a known fixture with commentary but no key moments (no existence probe)", async () => {
    const fetchMock = mockFetchJson({
      data: [
        { id: 1, comment: "First Half starts.", minute: null, extra_minute: null, is_goal: false, is_important: false, order: 1 },
        { id: 2, comment: "Second Half starts.", minute: 46, extra_minute: null, is_goal: false, is_important: false, order: 60 },
      ],
    });
    globalThis.fetch = fetchMock;

    const parsed = parseToolJson(await toolMap.get("get_commentaries")!.handler({ fixture_id: 99 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toEqual({ fixture_id: 99, returned: 0 });
    // Coverage exists (lines came back), so it must NOT probe the fixture.
    expect(fetchMock.mock.calls).toHaveLength(1);
  });

  it("get_commentaries returns an empty list (not an error) for a known fixture with no commentary at all", async () => {
    // First call: commentary empty. Second call: assertFixtureExists confirms
    // the fixture is real, so the tool returns empty rather than not_found.
    const fetchMock = mockFetchJson({ data: [] }, { data: { id: 18841626 } });
    globalThis.fetch = fetchMock;

    const parsed = parseToolJson(await toolMap.get("get_commentaries")!.handler({ fixture_id: 18841626 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toEqual({ fixture_id: 18841626, returned: 0 });
    expect(fetchMock.mock.calls).toHaveLength(2);
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe("/v3/football/fixtures/18841626");
  });

  it("get_commentaries raises not_found when the fixture itself is unknown", async () => {
    // The commentary endpoint returns 200 + data:[] for unknown fixtures, so
    // the existence probe is what surfaces not_found.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: [] });
    await expect(toolMap.get("get_commentaries")!.handler({ fixture_id: 999999999 })).rejects.toThrow(
      "Fixture 999999999 was not found",
    );
  });

  it("get_totw sorts players by formation_position, curates the shape, and surfaces formation/round/meta", async () => {
    // Real shape: 11 unordered rows, each repeating formation + round, with
    // nested player/team. position_id resolves via the types cache; player_name
    // uses the trimmed display_name; the logo/height/detailed-id noise is dropped.
    const round = { id: 372154, sport_id: 1, league_id: 8, season_id: 25583, name: "38", finished: true, starting_at: "2026-05-24", ending_at: "2026-05-24", games_in_current_week: false };
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, player_id: 100, team_id: 8, round_id: 372154, rating: 7.39, formation_position: 4, formation: "4-3-3", player: { id: 100, position_id: 25, display_name: "Virgil van Dijk ", name: "Virgil van Dijk", image_path: "x", height: 195 }, team: { id: 8, name: "Liverpool", short_code: "LIV", image_path: "y" }, round },
        { id: 2, player_id: 200, team_id: 9, round_id: 372154, rating: "8.84", formation_position: 10, formation: "4-3-3", player: { id: 200, position_id: 27, display_name: "Ollie Watkins" }, team: { id: 9, name: "Aston Villa", short_code: "AVL" }, round },
        { id: 3, player_id: 300, team_id: 10, round_id: 372154, rating: 8.02, formation_position: 1, formation: "4-3-3", player: { id: 300, position_id: 24, display_name: "Caoimhín Kelleher" }, team: { id: 10, name: "Brentford", short_code: "BRE" }, round },
        { id: 4, player_id: 400, team_id: 14, round_id: 372154, rating: 8.63, formation_position: 6, formation: "4-3-3", player: { id: 400, position_id: 26, display_name: "Bruno Fernandes" }, team: { id: 14, name: "Manchester United", short_code: "MUN" }, round },
      ],
    });

    const parsed = parseToolJson(await toolMap.get("get_totw")!.handler({ league_id: 8 }));

    expect(parsed.league_id).toBe(8);
    expect(parsed.formation).toBe("4-3-3");
    expect(parsed.round).toEqual({ id: 372154, name: "38", starting_at: "2026-05-24", ending_at: "2026-05-24", finished: true });
    expect(parsed.meta).toEqual({ returned: 4, scope: "latest", league_id: 8, round_id: 372154 });
    // Sorted by formation_position (goalkeeper first); rating coerced from string; name trimmed;
    // all four role labels (24/25/26/27 -> Goalkeeper/Defender/Midfielder/Attacker) resolved.
    expect(parsed.players).toEqual([
      { formation_position: 1, position: "Goalkeeper", player_id: 300, player_name: "Caoimhín Kelleher", team_id: 10, team_name: "Brentford", team_short_code: "BRE", rating: 8.02 },
      { formation_position: 4, position: "Defender", player_id: 100, player_name: "Virgil van Dijk", team_id: 8, team_name: "Liverpool", team_short_code: "LIV", rating: 7.39 },
      { formation_position: 6, position: "Midfielder", player_id: 400, player_name: "Bruno Fernandes", team_id: 14, team_name: "Manchester United", team_short_code: "MUN", rating: 8.63 },
      { formation_position: 10, position: "Attacker", player_id: 200, player_name: "Ollie Watkins", team_id: 9, team_name: "Aston Villa", team_short_code: "AVL", rating: 8.84 },
    ]);

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/team-of-the-week/leagues/8/latest");
    expect(url.searchParams.get("include")).toBe("player;team;round");
  });

  it("get_totw returns a clear empty result (not an error) for a real league with no TOTW", async () => {
    // First call: TOTW empty. Second call: the league existence probe confirms
    // the league is real, so empty (not not_found) is returned.
    const fetchMock = mockFetchJson({ data: [] }, { data: { id: 1659, name: "Superliga Play-offs" } });
    globalThis.fetch = fetchMock;
    const parsed = parseToolJson(await toolMap.get("get_totw")!.handler({ league_id: 1659 }));
    expect(parsed).toEqual({
      league_id: 1659,
      round: null,
      formation: null,
      players: [],
      meta: { returned: 0, scope: "latest", league_id: 1659, round_id: null },
    });
    expect(fetchMock.mock.calls).toHaveLength(2);
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe("/v3/football/leagues/1659");
  });

  it("get_totw reports not_found when the league itself is unknown", async () => {
    // The TOTW endpoint returns 200 + [] for unknown leagues; the existence
    // probe (id-less placeholder) is what surfaces not_found.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: null } });
    await expect(toolMap.get("get_totw")!.handler({ league_id: 999999999 })).rejects.toMatchObject({
      kind: "not_found",
    });
  });

  it("get_totw falls back to the row's player_id/team_id when the player/team include is absent", async () => {
    // Defensive: if the nested includes fail to populate, ids still resolve from
    // the flat pivot fields while name/short_code/position degrade to null.
    const round = { id: 372154, name: "38", finished: true, starting_at: "2026-05-24", ending_at: "2026-05-24" };
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, player_id: 555, team_id: 8, round_id: 372154, rating: 7.0, formation_position: 7, formation: "4-3-3", round },
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_totw")!.handler({ league_id: 8 }));
    expect(parsed.players).toEqual([
      { formation_position: 7, position: null, player_id: 555, player_name: null, team_id: 8, team_name: null, team_short_code: null, rating: 7.0 },
    ]);
    expect(parsed.meta).toEqual({ returned: 1, scope: "latest", league_id: 8, round_id: 372154 });
  });

  it("get_league uses the exact league endpoint and output shape", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 501,
        name: "Premiership",
        country: { name: "Scotland" },
        currentseason: { id: 25583, name: "2025/2026" },
      },
    });

    const result = await toolMap.get("get_league")!.handler({ id: 501 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 501,
      name: "Premiership",
      country: "Scotland",
      current_season_id: 25583,
      current_season_name: "2025/2026",
    });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/leagues/501");
    expect(calledUrl.searchParams.get("include")).toBe("country;currentseason");
  });

  it("get_squad uses the current squad endpoint and maps current squad fields", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        {
          player_id: 10,
          jersey_number: 7,
          player: { id: 10, display_name: "Bukayo Saka" },
          position: { name: "Forward" },
          detailedPosition: { name: "Right Wing" },
        },
      ],
    });

    const result = await toolMap.get("get_squad")!.handler({ team_id: 14 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        player_id: 10,
        name: "Bukayo Saka",
        position: "Forward",
        position_id: null,
        detailed_position: "Right Wing",
        detailed_position_id: null,
        jersey_number: 7,
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, possibly_more: false });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/squads/teams/14");
    expect(calledUrl.searchParams.get("include")).toBe("player;position;detailedPosition");
  });

  it("get_squad uses the historic squad endpoint when season_id is provided", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        {
          player_id: 11,
          jersey_number: 8,
          player: { id: 11, display_name: "Martin Odegaard" },
          position: { name: "Midfielder" },
        },
      ],
    });

    const result = await toolMap.get("get_squad")!.handler({ team_id: 14, season_id: 2024 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        player_id: 11,
        name: "Martin Odegaard",
        position: "Midfielder",
        position_id: null,
        detailed_position: null,
        detailed_position_id: null,
        jersey_number: 8,
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, possibly_more: false });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/squads/seasons/2024/teams/14");
    expect(calledUrl.searchParams.get("include")).toBe("player;position");
  });

  const league = { data: { id: 501, currentseason: { id: 23456 } } };
  describe.each([
    { tool: "get_squad", source: "current", args: { team_id: 14 }, setup: [] },
    { tool: "get_squad", source: "historic", args: { team_id: 14, season_id: 2024 }, setup: [] },
    { tool: "get_standings", source: "live", args: { id: 501 }, setup: [league] },
    { tool: "get_standings", source: "season", args: { id: 501 }, setup: [league, { data: [] }, league] },
  ])("$tool ($source)", ({ tool, args, setup }) => {
    it.each([
      { count: 50, hasMore: undefined },
      { count: 51, hasMore: false },
      { count: 1, hasMore: true },
    ])("reports an uncapped list of $count rows with has_more=$hasMore", async ({ count, hasMore }) => {
      const data = Array.from({ length: count }, (_, i) => ({ player_id: i + 1, position: i + 1 }));
      const list = hasMore === undefined ? { data } : { data, pagination: { has_more: hasMore } };
      const fetchMock = mockFetchJson(...setup, { data: list });
      globalThis.fetch = fetchMock;

      const parsed = parseToolJson(await toolMap.get(tool)!.handler(args));
      expect(parsed.data).toHaveLength(count);
      expect(parsed.meta).toEqual({ returned: count, cap: null, possibly_more: hasMore === true });
      expect(new URL(fetchMock.mock.calls[setup.length][0]).searchParams.has("per_page")).toBe(false);
    });
  });

  it("get_matches uses the exact team date-range endpoint for upcoming team fixtures", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-08T10:00:00"));

    globalThis.fetch = mockFetchJson(
      {
        data: { id: 14, name: "Arsenal" },
      },
      {
        data: [
          {
            id: 1001,
            starting_at: "2026-04-10 19:00:00",
            state_id: 1,
            league: { id: 8, name: "Premier League" },
            participants: [
              { id: 14, name: "Arsenal", meta: { location: "home" } },
              { id: 65, name: "Chelsea", meta: { location: "away" } },
            ],
          },
        ],
      },
    );

    const result = await toolMap.get("get_matches")!.handler({ id: 14, type: "team" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        id: 1001,
        home_team: "Arsenal",
        away_team: "Chelsea",
        home_team_id: 14, away_team_id: 65, state_id: 1,
        scores: { home: null, away: null },
        starting_at: "2026-04-10 19:00:00",
        state: "NS",
        league: { id: 8, name: "Premier League" },
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, cap: MAX_MATCH_RESULTS, possibly_more: false });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const calledUrl = new URL(fetchMock.mock.calls[1][0]);

    expect(calledUrl.pathname).toBe("/v3/football/fixtures/between/2026-04-08/2026-04-22/14");
    expect(calledUrl.searchParams.get("include")).toBe("participants;league;scores;state");
    expect(calledUrl.searchParams.get("per_page")).toBe(String(MAX_MATCH_RESULTS));
    expect(calledUrl.searchParams.get("order")).toBeNull();
  });

  it("get_matches uses inplay livescores with the exact league filter for live league matches", async () => {
    globalThis.fetch = mockFetchJson(
      {
        data: { id: 501, name: "Premiership" },
      },
      {
        data: [
          {
            id: 2001,
            starting_at: "2026-04-08 16:00:00",
            state_id: 2,
            league: { id: 501, name: "Premiership" },
            participants: [
              { id: 53, name: "Celtic", meta: { location: "home" } },
              { id: 62, name: "Rangers", meta: { location: "away" } },
            ],
          },
        ],
      },
    );

    const result = await toolMap.get("get_matches")!.handler({
      id: 501,
      type: "league",
      timeframe: "live",
    });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        id: 2001,
        home_team: "Celtic",
        away_team: "Rangers",
        home_team_id: 53, away_team_id: 62, state_id: 2,
        scores: { home: null, away: null },
        starting_at: "2026-04-08 16:00:00",
        state: "LIVE",
        league: { id: 501, name: "Premiership" },
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, cap: MAX_MATCH_RESULTS, possibly_more: false });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const calledUrl = new URL(fetchMock.mock.calls[1][0]);

    expect(calledUrl.pathname).toBe("/v3/football/livescores/inplay");
    expect(calledUrl.searchParams.get("filters")).toBe("fixtureLeagues:501");
    expect(calledUrl.searchParams.get("include")).toBe("participants;league;scores;state");
  });

  it("get_match_preview uses fixture by id plus head-to-head and returns result_info", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-08T10:00:00"));

    globalThis.fetch = mockFetchJson(
      {
        data: {
          id: 18535517,
          starting_at: "2026-04-09 11:30:00",
          state_id: 1,
          participants: [
            { id: 53, name: "Celtic", meta: { location: "home" } },
            { id: 62, name: "Rangers", meta: { location: "away" } },
          ],
        },
      },
      {
        data: [
          {
            id: 999,
            starting_at: "2026-03-01 12:00:00",
            result_info: "Celtic won",
            participants: [
              { id: 53, name: "Celtic", meta: { location: "home" } },
              { id: 62, name: "Rangers", meta: { location: "away" } },
            ],
            scores: [
              { participant_id: 53, description: "CURRENT", score: { goals: 2 } },
              { participant_id: 62, description: "CURRENT", score: { goals: 1 } },
            ],
          },
        ],
      },
    );

    const result = await toolMap.get("get_match_preview")!.handler({ id: 18535517 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 18535517,
      home_team: "Celtic",
      away_team: "Rangers",
      starting_at: "2026-04-09 11:30:00",
      last_5_h2h_matches: [
        {
          date: "2026-03-01",
          home_team: "Celtic",
          away_team: "Rangers",
          home_score: 2,
          away_score: 1,
          result_info: "Celtic won",
        },
      ],
    });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const fixtureUrl = new URL(fetchMock.mock.calls[0][0]);
    const h2hUrl = new URL(fetchMock.mock.calls[1][0]);

    expect(fixtureUrl.pathname).toBe("/v3/football/fixtures/18535517");
    expect(fixtureUrl.searchParams.get("include")).toBe("participants;state");
    expect(h2hUrl.pathname).toBe("/v3/football/fixtures/head-to-head/53/62");
    expect(h2hUrl.searchParams.get("include")).toBe("participants;scores");
    expect(h2hUrl.searchParams.get("per_page")).toBe("5");
  });

  it("get_match_preview rejects fixtures that have already started", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 18535517,
        starting_at: "2026-04-09 11:30:00",
        state_id: 2,
        participants: [
          { id: 53, name: "Celtic", meta: { location: "home" } },
          { id: 62, name: "Rangers", meta: { location: "away" } },
        ],
      },
    });

    await expect(toolMap.get("get_match_preview")!.handler({ id: 18535517 })).rejects.toThrow(
      "get_match_preview only works for fixtures that have not started yet",
    );

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("get_fixture_details always includes base fixture data and optional expansions", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 2001,
        starting_at: "2026-04-10 16:00:00",
        state_id: 2,
        league: { id: 501, name: "Premiership" },
        participants: [
          { id: 53, name: "Celtic", meta: { location: "home" } },
          { id: 62, name: "Rangers", meta: { location: "away" } },
        ],
        scores: [
          { participant_id: 53, description: "CURRENT", score: { goals: 2 } },
          { participant_id: 62, description: "CURRENT", score: { goals: 1 } },
        ],
        lineups: [
          {
            player_id: 160208,
            player_name: "Alejandro Grimaldo",
            jersey_number: 20,
            type_id: 11,
            position: { name: "Defender" },
          },
        ],
        events: [
          {
            minute: 23,
            type_id: 301,
            player_name: "Alejandro Grimaldo",
            related_player_name: "Christian Kofane",
            result: "1-0",
            info: "Left foot shot",
            sort_order: 1,
          },
        ],
        statistics: [
          {
            participant_id: 53,
            type_id: 401,
            data: { value: 62 },
          },
          {
            participant_id: 53,
            type_id: 402,
            data: { value: 7 },
          },
        ],
      },
    });

    const result = await toolMap.get("get_fixture_details")!.handler({
      fixture_id: 2001,
      includes: ["lineups", "events", "statistics"],
    });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual({
      id: 2001,
      home_team: { id: 53, name: "Celtic" },
      away_team: { id: 62, name: "Rangers" },
      starting_at: "2026-04-10 16:00:00",
      state: "LIVE",
      league: { id: 501, name: "Premiership" },
      scores: { home: 2, away: 1 },
      lineups: [
        {
          player_id: 160208,
          player_name: "Alejandro Grimaldo",
          team_id: null,
          jersey_number: 20,
          position: "Defender",
          detailed_position: null,
          type: "lineup",
        },
      ],
      events: [
        {
          minute: 23,
          type: "Goal",
          player_name: "Alejandro Grimaldo",
          related_player_name: "Christian Kofane",
          result: "1-0",
          info: "Left foot shot",
        },
      ],
      statistics: [
        {
          team_id: 53,
          team_name: "Celtic",
          stats: {
            possession: 62,
            corners: 7,
          },
        },
      ],
    });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/fixtures/2001");
    expect(calledUrl.searchParams.get("include")).toBe(
      "participants;scores;league;state;lineups.player.detailedPosition;lineups.position;lineups.detailedPosition;events;statistics",
    );
  });

  it.each([
    { data: { id: null, seasons: [] } },
    { data: null, message: "No result(s) found" },
    { message: "No result(s) found" },
  ])("get_historic_seasons rejects a missing league", async (payload) => {
    globalThis.fetch = mockFetchJson({ data: payload });
    await expect(toolMap.get("get_historic_seasons")!.handler({ league_id: 501 }))
      .rejects.toMatchObject({ kind: "not_found" });
  });

  it.each([{ seasons: [] }, { seasons: null }, {}])("preserves an empty history for a known league (%#)", async (fields) => {
    globalThis.fetch = mockFetchJson({ data: { data: { id: 501, ...fields } } });
    const result = await toolMap.get("get_historic_seasons")!.handler({ league_id: 501 });
    expect(parseToolJson(result)).toEqual([]);
  });

  it("get_historic_seasons returns seasons sorted from most recent to oldest", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 501,
        seasons: [
          {
            id: 2,
            name: "2023/2024",
            is_current: false,
            finished: true,
            starting_at: "2023-08-01",
            ending_at: "2024-05-20",
          },
          {
            id: 3,
            name: "2024/2025",
            is_current: true,
            finished: false,
            starting_at: "2024-08-01",
            ending_at: "2025-05-20",
          },
        ],
      },
    });

    const result = await toolMap.get("get_historic_seasons")!.handler({ league_id: 501 });
    const parsed = parseToolJson(result);

    expect(parsed).toEqual([
      {
        id: 3,
        name: "2024/2025",
        is_current: true,
        finished: false,
        starting_at: "2024-08-01",
        ending_at: "2025-05-20",
      },
      {
        id: 2,
        name: "2023/2024",
        is_current: false,
        finished: true,
        starting_at: "2023-08-01",
        ending_at: "2024-05-20",
      },
    ]);

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/leagues/501");
    expect(calledUrl.searchParams.get("include")).toBe("seasons");
  });

  it("get_topscorers resolves the requested type through startup types and applies the limit", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        {
          position: 1,
          total: 20,
          player: { id: 160208, display_name: "Alejandro Grimaldo" },
          participant: { id: 53, name: "Celtic" },
        },
      ],
    });

    const result = await toolMap.get("get_topscorers")!.handler({
      season_id: 2024,
      type: "goals",
      limit: 5,
    });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        position: 1,
        player: { id: 160208, name: "Alejandro Grimaldo" },
        team: { id: 53, name: "Celtic" },
        total: 20,
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, cap: 5, possibly_more: false });

    const calledUrl = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(calledUrl.pathname).toBe("/v3/football/topscorers/seasons/2024");
    expect(calledUrl.searchParams.get("include")).toBe("player;participant;type");
    expect(calledUrl.searchParams.get("filters")).toBe("seasonTopscorerTypes:208");
    expect(calledUrl.searchParams.get("per_page")).toBe("5");
    expect(calledUrl.searchParams.get("order")).toBe("asc");
  });

  it("get_standings uses live league standings and maps detail types through startup type data", async () => {
    globalThis.fetch = mockFetchJson(
      {
        data: { id: 501, name: "Premiership" },
      },
      {
        data: [
          {
            position: 1,
            points: 80,
            participant: { id: 53, name: "Celtic" },
            details: [
              { type_id: 129, value: 32 },
              { type_id: 130, value: 26 },
              { type_id: 131, value: 2 },
              { type_id: 132, value: 4 },
              { type_id: 179, value: 45 },
              { type_id: 187, value: 80 },
            ],
          },
        ],
      },
    );

    const result = await toolMap.get("get_standings")!.handler({ id: 501 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        position: 1,
        team: { id: 53, name: "Celtic" },
        group: null,
        round: null,
        played: 32,
        won: 26,
        drawn: 2,
        lost: 4,
        gd: 45,
        points: 80,
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, possibly_more: false });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const standingsUrl = new URL(fetchMock.mock.calls[1][0]);

    expect(standingsUrl.pathname).toBe("/v3/football/standings/live/leagues/501");
    expect(standingsUrl.searchParams.get("include")).toBe("participant;details;group;round");
    expect(standingsUrl.searchParams.get("per_page")).toBeNull();
  });

  it("get_standings surfaces group and round and orders group-stage rows by group then position", async () => {
    globalThis.fetch = mockFetchJson(
      // 1. league existence check
      { data: { id: 732, name: "World Cup" } },
      // 2. live standings — returned interleaved with per-group positions
      {
        data: [
          { position: 2, group_id: 1, group: { id: 1, name: "Group B" }, round_id: 9, round: { id: 9, name: "3" }, participant: { id: 20, name: "Brazil" }, details: [{ type_id: 187, value: 4 }] },
          { position: 1, group_id: 2, group: { id: 2, name: "Group A" }, round_id: 9, round: { id: 9, name: "3" }, participant: { id: 10, name: "France" }, details: [{ type_id: 187, value: 9 }] },
          { position: 1, group_id: 1, group: { id: 1, name: "Group B" }, round_id: 9, round: { id: 9, name: "3" }, participant: { id: 21, name: "Spain" }, details: [{ type_id: 187, value: 7 }] },
        ],
      },
    );

    const parsed = parseToolJson(await toolMap.get("get_standings")!.handler({ id: 732 }));
    // Ordered Group A then Group B, position within each.
    expect(parsed.data.map((r: { team: { name: string }; group: { name: string }; position: number }) => [r.group.name, r.position, r.team.name])).toEqual([
      ["Group A", 1, "France"],
      ["Group B", 1, "Spain"],
      ["Group B", 2, "Brazil"],
    ]);
    expect(parsed.data[0]).toMatchObject({ group: { id: 2, name: "Group A" }, round: { id: 9, name: "3" }, points: 9 });

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[1][0]);
    expect(url.pathname).toBe("/v3/football/standings/live/leagues/732");
    expect(url.searchParams.get("include")).toBe("participant;details;group;round");
  });

  it("get_standings falls back to season standings when live returns 404", async () => {
    globalThis.fetch = mockFetchJson(
      // 1. getEntityReference → /leagues/501
      { data: { id: 501, name: "Premiership" } },
      // 2. live standings → 404 ("No result(s) found... or no subscription access")
      {
        status: 404,
        data: {
          message:
            "No result(s) found matching your request. Either the query did not return any results or you don't have access to it via your current subscription.",
        },
      },
      // 3. fallback → /leagues/501?include=currentseason
      {
        data: {
          id: 501,
          name: "Premiership",
          currentseason: { id: 23456, name: "2025/2026" },
        },
      },
      // 4. /standings/seasons/23456
      {
        data: [
          {
            position: 1,
            points: 80,
            participant: { id: 53, name: "Celtic" },
            details: [
              { type_id: 129, value: 32 },
              { type_id: 130, value: 26 },
              { type_id: 131, value: 2 },
              { type_id: 132, value: 4 },
              { type_id: 179, value: 45 },
              { type_id: 187, value: 80 },
            ],
          },
        ],
      },
    );

    const result = await toolMap.get("get_standings")!.handler({ id: 501 });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      {
        position: 1,
        team: { id: 53, name: "Celtic" },
        group: null,
        round: null,
        played: 32,
        won: 26,
        drawn: 2,
        lost: 4,
        gd: 45,
        points: 80,
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 1, possibly_more: false });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const livePath = new URL(fetchMock.mock.calls[1][0]).pathname;
    const fallbackLeaguePath = new URL(fetchMock.mock.calls[2][0]).pathname;
    const fallbackLeagueIncludes = new URL(fetchMock.mock.calls[2][0]).searchParams.get("include");
    const seasonPath = new URL(fetchMock.mock.calls[3][0]).pathname;

    expect(livePath).toBe("/v3/football/standings/live/leagues/501");
    expect(fallbackLeaguePath).toBe("/v3/football/leagues/501");
    expect(fallbackLeagueIncludes).toBe("currentseason");
    expect(seasonPath).toBe("/v3/football/standings/seasons/23456");
  });

  it.each([5001, 5013])("get_standings skips season fallback on live include error %i", async (code) => {
    globalThis.fetch = mockFetchJson(
      { data: { id: 501, name: "Premiership" } },
      { status: 404, data: { code } },
    );

    await expect(toolMap.get("get_standings")!.handler({ id: 501 })).rejects.toMatchObject({
      kind: "upstream_error",
      apiCode: code,
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it("get_standings still surfaces non-404 errors from the live endpoint", async () => {
    globalThis.fetch = mockFetchJson(
      // 1. getEntityReference → /leagues/501
      { data: { id: 501, name: "Premiership" } },
      // 2. live standings → 401 (auth error must NOT be swallowed by fallback)
      {
        status: 401,
        data: { message: "Unauthenticated." },
      },
    );

    const handler = toolMap.get("get_standings")!.handler;
    await expect(handler({ id: 501 })).rejects.toMatchObject({
      kind: "authentication_error",
    });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // ── get_odds ────────────────────────────────────────────────────────────
  it("get_odds defaults to the pre-match feed and maps the curated odds shape", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        {
          id: 1, fixture_id: 19665891, market_id: 7, bookmaker_id: 16, label: "Over",
          value: "2.03", total: "2.5", handicap: null, stopped: true,
          latest_bookmaker_update: "2026-06-02 09:59:37",
          market_description: "Goal Line",
          market: { id: 7, name: "Goal Line" }, bookmaker: { id: 16, name: "Marathonbet" },
        },
        {
          id: 2, fixture_id: 19665891, market_id: 1, bookmaker_id: 2, label: "Home",
          value: "1.14", total: null, handicap: null, stopped: false,
          latest_bookmaker_update: "2026-06-10 15:50:15",
          market_description: "Full Time Result",
          market: { id: 1, name: "Fulltime Result" }, bookmaker: { id: 2, name: "bet365" },
        },
      ],
    });

    const result = await toolMap.get("get_odds")!.handler({ fixture_id: 19665891 });
    const parsed = parseToolJson(result);

    // Sorted by market id, so Fulltime Result (market 1) comes first.
    expect(parsed.data).toEqual([
      {
        bookmaker_id: 2, bookmaker_name: "bet365", market_id: 1, market_name: "Fulltime Result",
        label: "Home", name: null, value: "1.14", total: null, handicap: null, stopped: false,
        last_updated: "2026-06-10 15:50:15",
      },
      {
        bookmaker_id: 16, bookmaker_name: "Marathonbet", market_id: 7, market_name: "Goal Line",
        label: "Over", name: null, value: "2.03", total: "2.5", handicap: null, stopped: true,
        last_updated: "2026-06-02 09:59:37",
      },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 2, cap: DEFAULT_ODDS_RESULTS, possibly_more: false });

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/odds/pre-match/fixtures/19665891");
    expect(url.searchParams.get("include")).toBe("market;bookmaker");
    expect(url.searchParams.get("filters")).toBeNull();
  });

  it("get_odds composes market and bookmaker filters and supports premium", async () => {
    globalThis.fetch = mockFetchJson(
      { data: [{ id: 1, market_id: 1, bookmaker_id: 2, label: "Home", value: "1.14", stopped: false, latest_bookmaker_update: "x", market: { id: 1, name: "Fulltime Result" }, bookmaker: { id: 2, name: "bet365" } }] },
      { data: [{ id: 1, market_id: 1, bookmaker_id: 2, label: "Home", value: "1.14", stopped: false, latest_bookmaker_update: "x", market: { id: 1, name: "Fulltime Result" }, bookmaker: { id: 2, name: "bet365" } }] },
    );

    await toolMap.get("get_odds")!.handler({ fixture_id: 19665891, market_id: 1, bookmaker_id: 2 });
    await toolMap.get("get_odds")!.handler({ fixture_id: 19665891, type: "premium", market_id: 1 });

    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("filters")).toBe("markets:1;bookmakers:2");
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe("/v3/football/odds/premium/fixtures/19665891");
  });

  it("get_odds caps at the default limit, honors a custom limit, and sorts by market/bookmaker/label", async () => {
    const entries = Array.from({ length: 60 }, (_, i) => ({
      id: i + 1, market_id: 60 - i, bookmaker_id: 2, label: "Home", value: "1.5", stopped: false, latest_bookmaker_update: "x",
    }));
    globalThis.fetch = mockFetchJson({ data: entries });
    let parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19665891 }));
    expect(parsed.data).toHaveLength(DEFAULT_ODDS_RESULTS);
    expect(parsed.meta).toMatchObject({ cap: DEFAULT_ODDS_RESULTS, possibly_more: true });
    expect(parsed.data[0].market_id).toBe(1);

    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, market_id: 7, bookmaker_id: 2, label: "Over", value: "1.9", latest_bookmaker_update: "x" },
        { id: 2, market_id: 1, bookmaker_id: 16, label: "Home", value: "1.2", latest_bookmaker_update: "x" },
        { id: 3, market_id: 1, bookmaker_id: 2, label: "Home", value: "1.14", latest_bookmaker_update: "x" },
        { id: 4, market_id: 1, bookmaker_id: 2, label: "Away", value: "19", latest_bookmaker_update: "x" },
      ],
    });
    parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19665891 }));
    expect(parsed.data.map((e: { market_id: number; bookmaker_id: number; label: string }) => [e.market_id, e.bookmaker_id, e.label])).toEqual([
      [1, 2, "Away"], [1, 2, "Home"], [1, 16, "Home"], [7, 2, "Over"],
    ]);
  });

  it("get_odds returns an empty envelope for a fixture with no odds and not_found for an unknown fixture", async () => {
    const fetchMock = mockFetchJson({ data: [] }, { data: { id: 19714716, has_odds: false, has_premium_odds: false } });
    globalThis.fetch = fetchMock;
    let parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19714716 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, possibly_more: false, empty_reason: "fixture_has_no_odds" });
    // The probe stays lean via select.
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get("select")).toBe("id,has_odds,has_premium_odds");

    globalThis.fetch = mockFetchJson({ data: [] }, { data: [] });
    await expect(
      toolMap.get("get_odds")!.handler({ fixture_id: 999999999 }),
    ).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("Fixture 999999999") });
  });

  it("get_odds disambiguates the empty result via meta.empty_reason", async () => {
    // Filters matched nothing on a fixture that does have odds.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19701679, has_odds: true, has_premium_odds: true } });
    let parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, market_id: 999999 }));
    expect(parsed.meta.empty_reason).toBe("filters_matched_no_odds");

    // Premium feed empty although the fixture is flagged as premium-covered
    // (short retention or missing add-on).
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19701679, has_odds: true, has_premium_odds: true } });
    parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, type: "premium" }));
    expect(parsed.meta.empty_reason).toBe("premium_odds_not_available");

    // Premium requested for a fixture that never had premium odds.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19714716, has_odds: true, has_premium_odds: false } });
    parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19714716, type: "premium" }));
    expect(parsed.meta.empty_reason).toBe("fixture_has_no_premium_odds");
  });

  it("get_odds surfaces the outcome name for multi-outcome markets (correct score, player props)", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        { id: 1, market_id: 57, bookmaker_id: 2, label: "1", name: "7-0", value: "401.00", latest_bookmaker_update: "x", market: { id: 57, name: "Correct Score" }, bookmaker: { id: 2, name: "bet365" } },
        { id: 2, market_id: 90, bookmaker_id: 2, label: "First", name: "Alan Mozo", value: "9.50", latest_bookmaker_update: "x", market: { id: 90, name: "Goalscorers" }, bookmaker: { id: 2, name: "bet365" } },
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679 }));
    expect(parsed.data.map((e: { label: string; name: string }) => [e.label, e.name])).toEqual([
      ["1", "7-0"],
      ["First", "Alan Mozo"],
    ]);
  });

  it("get_odds caps at whole market+bookmaker blocks instead of slicing mid-block", async () => {
    // Two blocks of 3 outcomes each; limit 4 must not split the second block.
    const block = (marketId: number, bookmakerId: number) =>
      ["Away", "Draw", "Home"].map((label, i) => ({
        id: marketId * 10 + i, market_id: marketId, bookmaker_id: bookmakerId,
        label, value: "2.0", latest_bookmaker_update: "x",
      }));
    globalThis.fetch = mockFetchJson({ data: [...block(1, 2), ...block(1, 16)] });
    const parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, limit: 4 }));
    expect(parsed.data).toHaveLength(3); // trimmed back to the end of block (1,2)
    expect(parsed.data.every((e: { bookmaker_id: number }) => e.bookmaker_id === 2)).toBe(true);
    expect(parsed.meta).toMatchObject({ returned: 3, cap: 4, possibly_more: true });

    // A single block larger than the limit falls back to a plain slice.
    globalThis.fetch = mockFetchJson({
      data: Array.from({ length: 6 }, (_, i) => ({
        id: i + 1, market_id: 57, bookmaker_id: 2, label: `${i}-0`, value: "9.0", latest_bookmaker_update: "x",
      })),
    });
    const single = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, limit: 4 }));
    expect(single.data).toHaveLength(4);
    expect(single.meta).toMatchObject({ returned: 4, possibly_more: true });
  });

  it("get_odds trims at a market boundary even when the bookmaker stays the same", async () => {
    const block = (marketId: number) =>
      ["Away", "Draw", "Home"].map((label, i) => ({
        id: marketId * 10 + i, market_id: marketId, bookmaker_id: 2,
        label, value: "2.0", latest_bookmaker_update: "x",
      }));
    globalThis.fetch = mockFetchJson({ data: [...block(1), ...block(2)] });
    const parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, limit: 4 }));
    expect(parsed.data).toHaveLength(3);
    expect(parsed.data.every((e: { market_id: number }) => e.market_id === 1)).toBe(true);
    expect(parsed.meta).toMatchObject({ returned: 3, cap: 4, possibly_more: true });
  });

  it("get_odds reports no_odds_returned / premium ambiguity / flagless probes correctly", async () => {
    // Unfiltered prematch empty although the fixture is flagged has_odds.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19701679, has_odds: true, has_premium_odds: true } });
    let parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679 }));
    expect(parsed.meta.empty_reason).toBe("no_odds_returned");

    // Premium + filters: premium ambiguity wins over blaming the filters
    // (expired premium retention is the common cause).
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19701679, has_odds: true, has_premium_odds: true } });
    parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19701679, type: "premium", market_id: 1 }));
    expect(parsed.meta.empty_reason).toBe("premium_odds_not_available");

    // A probe row without the flag fields treats the feed as flagless-off.
    globalThis.fetch = mockFetchJson({ data: [] }, { data: { id: 19714716 } });
    parsed = parseToolJson(await toolMap.get("get_odds")!.handler({ fixture_id: 19714716 }));
    expect(parsed.meta.empty_reason).toBe("fixture_has_no_odds");
  });

  it("get_odds propagates non-not_found probe failures instead of masking them", async () => {
    globalThis.fetch = mockFetchJson({ data: [] }, { status: 429, data: { message: "rate limited" } });
    await expect(
      toolMap.get("get_odds")!.handler({ fixture_id: 19701679 }),
    ).rejects.toMatchObject({ kind: "rate_limit_error" });

    globalThis.fetch = mockFetchJson({ data: [] }, { status: 404, data: { message: "nope" } });
    await expect(
      toolMap.get("get_odds")!.handler({ fixture_id: 999999999 }),
    ).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("999999999") });
  });

  it("get_odds surfaces a subscription error for premium when not covered", async () => {
    globalThis.fetch = mockFetchJson({ status: 403, data: { message: "no access", code: 5007 } });
    await expect(
      toolMap.get("get_odds")!.handler({ fixture_id: 19665891, type: "premium" }),
    ).rejects.toMatchObject({
      kind: "authentication_error",
      message: expect.stringContaining("premium odds"),
      howToFix: expect.stringContaining("type='prematch'"),
    });
  });

  // ── get_fixture_details: predictions ──────────────────────────────────────
  it("get_fixture_details maps the four curated prediction types and ignores the rest", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19712000, starting_at: "2026-06-11 00:00:00", state_id: 1,
        participants: [
          { id: 100, name: "Bolivia", meta: { location: "home" } },
          { id: 101, name: "Algeria", meta: { location: "away" } },
        ],
        predictions: [
          { id: 1, type_id: 237, predictions: { home: 25.49, away: 49.99, draw: 24.52 } },
          { id: 2, type_id: 231, predictions: { yes: 53.4, no: 46.6 } },
          { id: 3, type_id: 235, predictions: { yes: 53.43, no: 46.57 } },
          { id: 4, type_id: 33, predictions: { bet: "2", bookmaker: "dafabet", fair_odd: 1.46, odd: 1.49, stake: 1.35, is_value: false } },
          { id: 5, type_id: 33, predictions: { bet: "X", bookmaker: "1xbet", fair_odd: 3.4, odd: 3.65, stake: 0.8, is_value: true } },
          { id: 6, type_id: 238, predictions: { home_over: 50.1 } },
        ],
      },
    });

    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19712000, includes: ["predictions"] }));
    // Only the is_value:true row survives; the model's non-value "best
    // candidate" (dafabet, is_value:false) is filtered out and the constant
    // is_value flag is dropped from the shape.
    expect(parsed.predictions).toEqual({
      home_win: 25.49, draw: 24.52, away_win: 49.99, btts: 53.4, over_2_5: 53.43,
      value_bets: [
        { bet: "X", bookmaker: "1xbet", fair_odd: 3.4, odd: 3.65, stake: 0.8 },
      ],
    });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("participants;scores;league;state;predictions");
  });

  it("get_fixture_details returns null predictions fields and empty value_bets when types are missing", async () => {
    globalThis.fetch = mockFetchJson({
      data: { id: 19712000, state_id: 1, participants: [{ id: 100, name: "A", meta: { location: "home" } }, { id: 101, name: "B", meta: { location: "away" } }], predictions: [] },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19712000, includes: ["predictions"] }));
    expect(parsed.predictions).toEqual({ home_win: null, draw: null, away_win: null, btts: null, over_2_5: null, value_bets: [] });
  });

  it.each([
    ["get_odds", { fixture_id: 1, type: "premium" }],
    ["get_odds", { fixture_id: 1, type: "prematch" }],
    ["get_transfers", { timeframe: "latest", type: "rumour" }],
    ["get_match_facts", { fixture_id: 1, basis: "h2h" }],
    ["get_fixture_details", { fixture_id: 1, includes: ["predictions"] }],
  ] as const)("%s does not attribute invalid credentials to an add-on", async (tool, args) => {
    for (const response of [
      { status: 401, data: { code: tool === "get_fixture_details" ? 5002 : 5007 } },
      { status: 403, data: { message: "Forbidden" } },
      { status: 403, data: { code: 5009 } },
      { status: 403, data: { code: tool === "get_fixture_details" ? 5007 : 5002 } },
    ]) {
      globalThis.fetch = mockFetchJson(response);
      await expect(toolMap.get(tool)!.handler(args)).rejects.toMatchObject({
        kind: "authentication_error",
        message: expect.not.stringMatching(/predictions|premium|odds|rumours|match facts/i),
        howToFix: expect.stringContaining("SPORTMONKS_API_TOKEN"),
      });
    }
  });

  it("get_fixture_details surfaces a predictions add-on error, but keeps the generic auth error otherwise", async () => {
    globalThis.fetch = mockFetchJson({ status: 403, data: { message: "no predictions include", code: 5002 } });
    await expect(
      toolMap.get("get_fixture_details")!.handler({ fixture_id: 19712000, includes: ["predictions"] }),
    ).rejects.toMatchObject({
      kind: "authentication_error",
      message: expect.stringContaining("predictions add-on"),
      howToFix: expect.stringContaining("without 'predictions'"),
    });

    globalThis.fetch = mockFetchJson({ status: 403, data: { message: "Unauthenticated." } });
    await expect(
      toolMap.get("get_fixture_details")!.handler({ fixture_id: 19712000, includes: ["events"] }),
    ).rejects.toMatchObject({ kind: "authentication_error", message: expect.not.stringContaining("predictions add-on") });
  });

  // ── get_fixture_details: xg ────────────────────────────────────────────────
  it("get_fixture_details maps xg and xg_on_target per team and combines with statistics", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19683238, state_id: 5,
        participants: [
          { id: 503, name: "FC Bayern München", meta: { location: "home" } },
          { id: 591, name: "Paris Saint Germain", meta: { location: "away" } },
        ],
        statistics: [{ participant_id: 503, type_id: 401, data: { value: 66 } }],
        xgfixture: [
          { id: 1, type_id: 5304, participant_id: 591, data: { value: 1.3669 }, location: "away" },
          { id: 2, type_id: 5304, participant_id: 503, data: { value: 1.799 }, location: "home" },
          { id: 3, type_id: 5305, participant_id: 591, data: { value: 3.0758 }, location: "away" },
          { id: 4, type_id: 5305, participant_id: 503, data: { value: 1.689 }, location: "home" },
          { id: 5, type_id: 9687, participant_id: 503, data: { value: 1.3669 }, location: "home" },
        ],
      },
    });

    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19683238, includes: ["statistics", "xg"] }));
    expect(parsed.statistics).toEqual([{ team_id: 503, team_name: "FC Bayern München", stats: { possession: 66 } }]);
    expect(parsed.xg).toEqual([
      { team_id: 591, team_name: "Paris Saint Germain", xg: 1.3669, xg_on_target: 3.0758 },
      { team_id: 503, team_name: "FC Bayern München", xg: 1.799, xg_on_target: 1.689 },
    ]);
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("participants;scores;league;state;statistics;xGFixture");
    expect(url.searchParams.get("filters")).toBeNull();
  });

  it("get_fixture_details returns an empty xg array when the fixture has no xG data", async () => {
    globalThis.fetch = mockFetchJson({ data: { id: 19609174, state_id: 1, participants: [{ id: 100, name: "A", meta: { location: "home" } }, { id: 101, name: "B", meta: { location: "away" } }], xgfixture: [] } });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19609174, includes: ["xg"] }));
    expect(parsed.xg).toEqual([]);
  });

  it("get_fixture_details maps the referees include to named match officials with resolved roles", async () => {
    // Real shape observed live: assignment rows {referee_id, type_id, referee:{...}};
    // type_id resolves via the startup types cache (6 Referee, 7 1st Assistant, ...).
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19683238, state_id: 5,
        participants: [
          { id: 503, name: "FC Bayern München", meta: { location: "home" } },
          { id: 591, name: "Paris Saint Germain", meta: { location: "away" } },
        ],
        referees: [
          { id: 1, fixture_id: 19683238, type_id: 6, referee_id: 14425, referee: { id: 14425, name: "João Pinheiro" } },
          { id: 2, fixture_id: 19683238, type_id: 7, referee_id: 13597, referee: { id: 13597, name: "Bruno Jesus" } },
          { id: 3, fixture_id: 19683238, type_id: 9, referee_id: 15852, referee: { id: 15852, name: "Espen Eskås" } },
        ],
      },
    });

    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19683238, includes: ["referees"] }));
    expect(parsed.referees).toEqual([
      { referee_id: 14425, name: "João Pinheiro", type: "Referee" },
      { referee_id: 13597, name: "Bruno Jesus", type: "1st Assistant" },
      { referee_id: 15852, name: "Espen Eskås", type: "4th Official" },
    ]);

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("participants;scores;league;state;referees.referee");
  });

  it("get_fixture_details groups tv_stations by country with urls folded into names", async () => {
    // Real shape: tvStations comes back as pivot rows (one per station PER
    // broadcast country) with nested tvstation + country. Grouping by country
    // answers "where can I watch in X" directly and is measured smaller than
    // the flat deduped list; stations with a url keep it in parentheses.
    globalThis.fetch = mockFetchJson({
      data: {
        id: 18841626, state_id: 5,
        participants: [
          { id: 8, name: "Aston Villa", meta: { location: "home" } },
          { id: 11, name: "Everton", meta: { location: "away" } },
        ],
        tvstations: [
          { id: 1, tvstation_id: 33, country_id: 5, tvstation: { id: 33, name: "Star+", url: "https://www.starplus.com/", image_path: "x", type: "tv" }, country: { id: 5, name: "Brazil" } },
          { id: 2, tvstation_id: 33, country_id: 44, tvstation: { id: 33, name: "Star+", url: "https://www.starplus.com/", image_path: "x", type: "tv" }, country: { id: 44, name: "Argentina" } },
          { id: 3, tvstation_id: 41, country_id: 462, tvstation: { id: 41, name: "DAZN", url: "https://www.dazn.com", image_path: "x", type: "tv" }, country: { id: 462, name: "England" } },
          { id: 4, tvstation_id: 70, country_id: 5, tvstation: { id: 70, name: "Local TV", image_path: "x", type: "tv" }, country: { id: 5, name: "Brazil" } },
        ],
      },
    });

    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 18841626, includes: ["tv_stations"] }));
    expect(parsed.tv_stations).toEqual({
      Argentina: ["Star+ (https://www.starplus.com/)"],
      Brazil: ["Local TV", "Star+ (https://www.starplus.com/)"],
      England: ["DAZN (https://www.dazn.com)"],
    });

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("participants;scores;league;state;tvStations.tvStation;tvStations.country");
  });

  it("get_fixture_details returns an empty tv_stations object when no broadcasters are listed", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 18841626, state_id: 5,
        participants: [
          { id: 8, name: "Aston Villa", meta: { location: "home" } },
          { id: 11, name: "Everton", meta: { location: "away" } },
        ],
        tvstations: [],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 18841626, includes: ["tv_stations"] }));
    expect(parsed.tv_stations).toEqual({});
  });

  it("get_fixture_details omits tv_stations entirely when the include is not requested", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 18841626, state_id: 5,
        participants: [
          { id: 8, name: "Aston Villa", meta: { location: "home" } },
          { id: 11, name: "Everton", meta: { location: "away" } },
        ],
        tvstations: [
          { id: 1, tvstation_id: 33, country_id: 5, tvstation: { id: 33, name: "Star+", url: "https://www.starplus.com/" }, country: { id: 5, name: "Brazil" } },
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 18841626, includes: ["events"] }));
    expect("tv_stations" in parsed).toBe(false);

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).not.toContain("tvStations");
  });

  it("get_fixture_details collapses duplicate station names within a country, preferring the url variant", async () => {
    // Upstream carries duplicate records for the same channel (one 'tv', one
    // 'channel', different ids); within a country bucket they must collapse
    // to one entry, keeping the variant that has a url.
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19606973, state_id: 5,
        participants: [
          { id: 100, name: "England", meta: { location: "home" } },
          { id: 101, name: "Argentina", meta: { location: "away" } },
        ],
        tvstations: [
          { id: 1, tvstation_id: 105, country_id: 20, tvstation: { id: 105, name: "beIN Sports 1", url: null, type: "channel" }, country: { id: 20, name: "Qatar" } },
          { id: 2, tvstation_id: 36, country_id: 20, tvstation: { id: 36, name: "beIN Sports 1", url: "http://www.beinsports.com", type: "tv" }, country: { id: 20, name: "Qatar" } },
          { id: 3, tvstation_id: 140, country_id: 17, tvstation: { id: 140, name: "Sporza", url: null, type: "channel" }, country: { id: 17, name: "Belgium" } },
          { id: 4, tvstation_id: 790, country_id: 17, tvstation: { id: 790, name: "sporza", url: null, type: "tv" }, country: { id: 17, name: "Belgium" } },
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19606973, includes: ["tv_stations"] }));
    expect(parsed.tv_stations).toEqual({
      Belgium: ["Sporza"],
      Qatar: ["beIN Sports 1 (http://www.beinsports.com)"],
    });
  });

  it("get_fixture_details keeps the url variant regardless of duplicate order, including paren-containing names", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19606973, state_id: 5,
        participants: [
          { id: 100, name: "England", meta: { location: "home" } },
          { id: 101, name: "Argentina", meta: { location: "away" } },
        ],
        tvstations: [
          // url variant FIRST, null duplicate second — url must survive.
          { id: 1, tvstation_id: 36, country_id: 20, tvstation: { id: 36, name: "beIN Sports 1", url: "http://www.beinsports.com" }, country: { id: 20, name: "Qatar" } },
          { id: 2, tvstation_id: 105, country_id: 20, tvstation: { id: 105, name: "beIN Sports 1", url: null }, country: { id: 20, name: "Qatar" } },
          // a name that itself contains " (" must still upgrade to its url variant.
          { id: 3, tvstation_id: 500, country_id: 99, tvstation: { id: 500, name: "Sky Sport (NZ)", url: null }, country: { id: 99, name: "New Zealand" } },
          { id: 4, tvstation_id: 501, country_id: 99, tvstation: { id: 501, name: "Sky Sport (NZ)", url: "https://www.skysport.co.nz" }, country: { id: 99, name: "New Zealand" } },
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 19606973, includes: ["tv_stations"] }));
    expect(parsed.tv_stations).toEqual({
      "New Zealand": ["Sky Sport (NZ) (https://www.skysport.co.nz)"],
      Qatar: ["beIN Sports 1 (http://www.beinsports.com)"],
    });
  });

  it("get_fixture_details buckets tv_stations with no country under Unknown and skips nameless rows", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 18841626, state_id: 5,
        participants: [
          { id: 8, name: "Aston Villa", meta: { location: "home" } },
          { id: 11, name: "Everton", meta: { location: "away" } },
        ],
        tvstations: [
          { id: 1, tvstation_id: 41, tvstation: { id: 41, name: "Sky Sports", url: null } }, // no country include
          { id: 2, tvstation_id: 70, country_id: 5, country: { id: 5, name: "Brazil" } }, // no nested station -> no name -> skipped
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_details")!.handler({ fixture_id: 18841626, includes: ["tv_stations"] }));
    expect(parsed.tv_stations).toEqual({ Unknown: ["Sky Sports"] });
  });

  // ── get_season_stats ───────────────────────────────────────────────────────
  it("get_season_stats applies player defaults and unwraps single-key stat values", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, player_id: 154421, team_id: 9, season_id: 25583, has_values: true,
        player: { id: 154421, display_name: "Erling Haaland" }, team: { id: 9, name: "Manchester City" }, season: { id: 25583, name: "2025/2026" },
        details: [
          { type_id: 52, value: { total: 27, goals: 24, penalties: 3 } },
          { type_id: 79, value: { total: 8 } }, { type_id: 119, value: { total: 2960 } },
          { type_id: 321, value: { total: 35 } }, { type_id: 86, value: { total: 59 } },
          { type_id: 80, value: { total: 384 } }, { type_id: 117, value: { total: 25 } },
          { type_id: 78, value: { total: 15 } }, { type_id: 118, value: { average: 7.35, highest: 9.26, lowest: 5.83 } },
          { type_id: 41, value: { total: 43 } },
        ],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 154421, entity_type: "player", season_id: 25583 }));
    expect(parsed.data[0]).toEqual({
      entity_id: 154421, entity_name: "Erling Haaland", entity_type: "player", season_id: 25583, season_name: "2025/2026",
      stats: { goals: { total: 27, goals: 24, penalties: 3 }, assists: 8, minutes_played: 2960, appearances: 35, shots_on_target: 59, passes: 384, key_passes: 25, tackles: 15, rating: { average: 7.35, highest: 9.26, lowest: 5.83 } },
      team: { id: 9, name: "Manchester City" },
    });
    expect(parsed.meta).toMatchObject({ returned: 1, cap: MAX_SEASON_STATS_ROWS, stat_types: DEFAULT_PLAYER_STAT_TYPES });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/statistics/seasons/players/154421");
    expect(url.searchParams.get("filters")).toBe("playerstatisticSeasons:25583");
    expect(url.searchParams.get("include")).toBe("player;team;season");
  });

  it("get_season_stats applies team defaults and keeps single-key object values wrapped", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 9, season_id: 25583, has_values: true, team: { id: 9, name: "Manchester City" }, season: { id: 25583, name: "2025/2026" },
        details: [
          { type_id: 52, value: { all: { count: 77 } } }, { type_id: 88, value: { all: { count: 35 } } },
          { type_id: 214, value: { all: { count: 23, percentage: 60.53 } } }, { type_id: 215, value: { all: { count: 9 } } },
          { type_id: 216, value: { all: { count: 6 } } }, { type_id: 194, value: { all: { count: 16 } } },
          { type_id: 1677, value: { total: 594, on_target: 205 } }, { type_id: 27253, value: { total_passes: 22342 } },
          { type_id: 45, value: { count: 2300, average: 60.53 } }, { type_id: 34, value: { count: 244 } },
        ],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 9, entity_type: "team", season_id: 25583 }));
    const row = parsed.data[0];
    expect(row.team).toBeUndefined();
    expect(Object.keys(row.stats).sort()).toEqual(["ball_possession", "cleansheets", "goals", "goals_conceded", "pass_stats", "shots", "team_draws", "team_lost", "team_wins"]);
    expect(row.stats.ball_possession).toEqual({ count: 2300, average: 60.53 });
    expect(row.stats.team_wins).toEqual({ all: { count: 23, percentage: 60.53 } });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/statistics/seasons/teams/9");
    expect(url.searchParams.get("filters")).toBe("teamstatisticSeasons:25583");
  });

  it("get_season_stats honors a stat_types override, normalizes spellings, and handles empty/not_found", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{ id: 1, player_id: 154421, season_id: 25583, player: { id: 154421, display_name: "Erling Haaland" }, details: [{ type_id: 52, value: { total: 27 } }, { type_id: 118, value: { value: "7.01" } }] }],
      pagination: { has_more: false },
    });
    let parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 154421, entity_type: "player", season_id: 25583, stat_types: ["Goals", "rating"] }));
    expect(Object.keys(parsed.data[0].stats).sort()).toEqual(["goals", "rating"]);
    expect(parsed.data[0].stats.rating).toBe("7.01");
    expect(parsed.meta.stat_types).toEqual(["goals", "rating"]);

    globalThis.fetch = mockFetchJson({ data: [], pagination: { has_more: false } }, { data: { id: 154421, display_name: "Erling Haaland" } });
    parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 154421, entity_type: "player", season_id: 28083 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, stat_types: DEFAULT_PLAYER_STAT_TYPES });

    globalThis.fetch = mockFetchJson({ data: [], pagination: { has_more: false } }, { data: [] });
    await expect(
      toolMap.get("get_season_stats")!.handler({ entity_id: 999999999, entity_type: "player", season_id: 25583 }),
    ).rejects.toMatchObject({ kind: "not_found" });
  });

  it("get_season_stats rejects unknown stat_types names instead of silently dropping them", async () => {
    // A typo'd stat previously vanished from the request but was still echoed
    // in meta.stat_types, so its absence read as "zero". Fail fast instead.
    await expect(
      toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["goals", "banana_nonsense"] }),
    ).rejects.toMatchObject({
      kind: "validation_error",
      message: expect.stringContaining("banana_nonsense"),
      howToFix: expect.stringContaining("goals"),
    });
  });

  it("get_season_stats drops rows whose stats resolve empty (e.g. unstarted seasons)", async () => {
    // Upstream pre-creates statistic rows for unstarted seasons; after the
    // stat filter they map to stats:{} and must not survive as a misleading
    // populated row — "no stats" is always data: [].
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 28083, has_values: true,
        team: { id: 8, name: "Liverpool" }, season: { id: 28083, name: "2026/2027" },
        details: [{ type_id: 27258, value: { total: 24 } }], // National Team Players — not in the default team filter
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 28083 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0 });
  });

  it("get_season_stats unwraps a value left with one subfield after the null-strip", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 25583,
        team: { id: 8, name: "Liverpool" }, season: { id: 25583, name: "2025/2026" },
        details: [{ type_id: 52, value: { total: 5, percentage: null } }],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["goals"] }));
    expect(parsed.data[0].stats.goals).toBe(5);
  });

  it("get_season_stats skips all-null stat values so the row still counts as empty", async () => {
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 25583,
        team: { id: 8, name: "Liverpool" }, season: { id: 25583, name: "2025/2026" },
        details: [{ type_id: 1677, value: { on_target_pct: null, shot_frequency: null } }],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["shots"] }));
    expect(parsed.data).toEqual([]);
  });

  it("get_season_stats does not validate the default stat filter against the cache", async () => {
    // Defaults are known-good names; a cache missing one of them (plan/tier
    // variance) must not turn the default call into a validation error.
    primeReferenceData(
      [{ id: 52, code: "goals", developer_name: "GOALS", name: "Goals" }],
      [{ id: 1, state: "NS", short_name: "NS", developer_name: "NOT_STARTED", name: "Not Started" }],
    );
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 25583,
        team: { id: 8, name: "Liverpool" }, season: { id: 25583, name: "2025/2026" },
        details: [{ type_id: 52, value: { total: 63 } }],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583 }));
    expect(parsed.data[0].stats.goals).toBe(63);
    expect(parsed.meta.stat_types).toEqual(DEFAULT_TEAM_STAT_TYPES);
  });

  it("stat_types validation follows reference-data reloads (memo invalidation)", async () => {
    // Build the memo once (unknown name rejected)...
    await expect(
      toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["banana_stat"] }),
    ).rejects.toMatchObject({ kind: "validation_error" });

    // ...then reload the cache with the new type and the same name must pass.
    primeDefaultReferenceData();
    primeReferenceData(
      [{ id: 9999, code: "banana-stat", developer_name: "BANANA_STAT", name: "Banana Stat" }],
      [{ id: 1, state: "NS", short_name: "NS", developer_name: "NOT_STARTED", name: "Not Started" }],
    );
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 25583,
        team: { id: 8, name: "Liverpool" }, season: { id: 25583, name: "2025/2026" },
        details: [{ type_id: 9999, value: { total: 1 } }],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["banana_stat"] }));
    expect(parsed.data[0].stats.banana_stat).toBe(1);
  });

  it("get_season_stats strips null subfields from multi-key stat values", async () => {
    // Upstream declares derived keys its pipeline never computes (e.g.
    // shots.on_target_pct, shot_frequency are always null) — drop them.
    globalThis.fetch = mockFetchJson({
      data: [{
        id: 1, team_id: 8, season_id: 25583,
        team: { id: 8, name: "Liverpool" }, season: { id: 25583, name: "2025/2026" },
        details: [{ type_id: 1677, value: { total: 589, on_target: 175, on_target_pct: null, shot_frequency: null } }],
      }],
      pagination: { has_more: false },
    });
    const parsed = parseToolJson(await toolMap.get("get_season_stats")!.handler({ entity_id: 8, entity_type: "team", season_id: 25583, stat_types: ["shots"] }));
    expect(parsed.data[0].stats.shots).toEqual({ total: 589, on_target: 175 });
  });

  // ── get_fixture_lineup_stats ───────────────────────────────────────────────
  it("get_fixture_lineup_stats applies the default filter upstream and maps player rows", async () => {
    globalThis.fetch = mockFetchJson({
      data: {
        id: 19701372,
        participants: [{ id: 18635, name: "Iceland" }, { id: 18644, name: "Argentina" }],
        lineups: [
          { id: 1, player_id: 100, team_id: 18644, type_id: 11, player_name: "Lionel Messi ", details: [
            { id: 11, player_id: 100, type_id: 52, data: { value: 2 } },
            { id: 12, player_id: 100, type_id: 79, data: { value: 1 } },
            { id: 13, player_id: 100, type_id: 119, data: { value: 90 } },
            { id: 14, player_id: 100, type_id: 118, data: { value: 8.9 } },
          ] },
          { id: 2, player_id: 200, team_id: 18635, type_id: 12, player_name: "Unused Sub", details: [] },
        ],
      },
    });
    const parsed = parseToolJson(await toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 19701372 }));
    expect(parsed.data).toEqual([
      { player_id: 100, player_name: "Lionel Messi", team_id: 18644, team_name: "Argentina", type: "lineup", stats: { goals: 2, assists: 1, minutes_played: 90 } },
      { player_id: 200, player_name: "Unused Sub", team_id: 18635, team_name: "Iceland", type: "bench", stats: {} },
    ]);
    expect(parsed.meta).toMatchObject({ returned: 2, cap: MAX_LINEUP_STATS_ROWS, stat_types: ["goals", "assists", "minutes_played"] });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("lineups.details;participants");
    expect(url.searchParams.get("filters")).toBe("lineupdetailTypes:52,79,119");
  });

  it("get_fixture_lineup_stats resolves overrides (incl. collisions) and filters by player_ids", async () => {
    globalThis.fetch = mockFetchJson(
      { data: { id: 19701372, participants: [{ id: 18644, name: "Argentina" }], lineups: [{ id: 1, player_id: 100, team_id: 18644, type_id: 11, player_name: "Messi", details: [{ id: 11, player_id: 100, type_id: 34, data: { value: 5 } }] }] } },
      { data: { id: 19701372, participants: [{ id: 18644, name: "Argentina" }], lineups: [{ id: 1, player_id: 100, team_id: 18644, type_id: 11, player_name: "Messi", details: [] }, { id: 2, player_id: 200, team_id: 18644, type_id: 11, player_name: "Other", details: [] }] } },
    );
    let parsed = parseToolJson(await toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 19701372, stat_types: ["corners"] }));
    expect(parsed.data[0].stats).toEqual({ corners: 5 });
    // Two types resolve to "corners" (34 and 402) — both ids must be sent.
    expect(new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).searchParams.get("filters")).toBe("lineupdetailTypes:402,34");

    parsed = parseToolJson(await toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 19701372, player_ids: [100] }));
    expect(parsed.data).toHaveLength(1);
    expect(parsed.data[0].player_id).toBe(100);
  });

  it("get_fixture_lineup_stats rejects unknown stat_types names instead of silently dropping them", async () => {
    await expect(
      toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 18841626, stat_types: ["goals", "banana_nonsense"] }),
    ).rejects.toMatchObject({
      kind: "validation_error",
      message: expect.stringContaining("banana_nonsense"),
      howToFix: expect.stringContaining("minutes_played"),
    });
  });

  it("get_fixture_lineup_stats handles empty lineups and unknown fixtures", async () => {
    globalThis.fetch = mockFetchJson({ data: { id: 19714265, lineups: [], participants: [] } });
    let parsed = parseToolJson(await toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 19714265 }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, cap: MAX_LINEUP_STATS_ROWS });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    globalThis.fetch = mockFetchJson({ data: [] });
    await expect(
      toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 999999999 }),
    ).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("Fixture 999999999"), howToFix: expect.stringContaining("get_matches") });
  });

  // ── get_pressure_index ─────────────────────────────────────────────────────
  const pressureFixture = (rows: Array<{ pid: number; minute: number; pressure: number }>) => ({
    data: {
      id: 18804442,
      participants: [
        { id: 9, name: "Manchester City", meta: { location: "home" } },
        { id: 2930, name: "Inter", meta: { location: "away" } },
      ],
      pressure: rows.map((r, i) => ({ id: 941884000 + i, fixture_id: 18804442, participant_id: r.pid, minute: r.minute, pressure: r.pressure })),
    },
  });

  it("get_pressure_index defaults to summary with per-team aggregates and swing minutes", async () => {
    globalThis.fetch = mockFetchJson(pressureFixture([
      { pid: 2930, minute: 1, pressure: 0 }, { pid: 9, minute: 1, pressure: 10 },
      { pid: 9, minute: 2, pressure: 20 }, { pid: 2930, minute: 2, pressure: 0 },
      { pid: 9, minute: 3, pressure: 0 }, { pid: 2930, minute: 3, pressure: 30 },
      { pid: 9, minute: 4, pressure: 40 }, { pid: 2930, minute: 4, pressure: 0 },
    ]));
    const parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442 }));
    expect(parsed.meta).toEqual({ returned: 4, cap: MAX_PRESSURE_TIMELINE_ROWS, possibly_more: false, mode: "summary" });
    expect(parsed.data.teams).toEqual([
      { team_id: 9, team_name: "Manchester City", peak_pressure: 40, average_pressure: 17.5, dominance_share: 75 },
      { team_id: 2930, team_name: "Inter", peak_pressure: 30, average_pressure: 7.5, dominance_share: 25 },
    ]);
    expect(parsed.data.swings).toEqual([
      { minute: 3, team_id: 2930, team_name: "Inter", pressure: 30 },
      { minute: 4, team_id: 9, team_name: "Manchester City", pressure: 40 },
    ]);
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("pressure;participants");
  });

  it("get_pressure_index timeline is minute-sorted with redundant fields stripped", async () => {
    globalThis.fetch = mockFetchJson(pressureFixture([
      { pid: 9, minute: 2, pressure: 20 }, { pid: 2930, minute: 2, pressure: 0 },
      { pid: 9, minute: 1, pressure: 10 }, { pid: 2930, minute: 1, pressure: 0 },
      { pid: 2930, minute: 3, pressure: 30 }, { pid: 9, minute: 3, pressure: 0 },
    ]));
    const parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442, mode: "timeline" }));
    expect(parsed.data.teams).toEqual([{ team_id: 9, team_name: "Manchester City" }, { team_id: 2930, team_name: "Inter" }]);
    expect(parsed.data.timeline).toEqual([
      { minute: 1, home: 10, away: 0 }, { minute: 2, home: 20, away: 0 }, { minute: 3, home: 0, away: 30 },
    ]);
    expect(parsed.meta).toEqual({ returned: 3, cap: MAX_PRESSURE_TIMELINE_ROWS, possibly_more: false, mode: "timeline" });
  });

  it("get_pressure_index counts tied minutes toward neither team and defaults absent rows to 0", async () => {
    globalThis.fetch = mockFetchJson(pressureFixture([
      { pid: 9, minute: 1, pressure: 10 }, { pid: 2930, minute: 1, pressure: 0 },
      { pid: 9, minute: 2, pressure: 5 }, { pid: 2930, minute: 2, pressure: 5 },
      { pid: 9, minute: 3, pressure: 0 }, { pid: 2930, minute: 3, pressure: 0 },
      { pid: 9, minute: 4, pressure: 0 }, { pid: 2930, minute: 4, pressure: 20 },
    ]));
    let parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442 }));
    expect(parsed.data.teams[0].dominance_share).toBe(25);
    expect(parsed.data.teams[1].dominance_share).toBe(25);
    expect(parsed.data.swings).toEqual([{ minute: 4, team_id: 2930, team_name: "Inter", pressure: 20 }]);

    const unpaired = pressureFixture([
      { pid: 9, minute: 1, pressure: 8 }, { pid: 9, minute: 2, pressure: 4 }, { pid: 2930, minute: 2, pressure: 0 }, { pid: 2930, minute: 3, pressure: 6 },
    ]);
    globalThis.fetch = mockFetchJson(unpaired, unpaired);
    parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442, mode: "timeline" }));
    expect(parsed.data.timeline).toEqual([{ minute: 1, home: 8, away: 0 }, { minute: 2, home: 4, away: 0 }, { minute: 3, home: 0, away: 6 }]);
    parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442 }));
    expect(parsed.data.teams[0]).toMatchObject({ peak_pressure: 8, average_pressure: 4, dominance_share: 66.67 });
    expect(parsed.data.teams[1]).toMatchObject({ peak_pressure: 6, average_pressure: 2, dominance_share: 33.33 });
  });

  it("get_pressure_index caps the timeline, handles empty data, and not_found across shapes", async () => {
    const rows: Array<{ pid: number; minute: number; pressure: number }> = [];
    for (let m = 1; m <= MAX_PRESSURE_TIMELINE_ROWS + 5; m += 1) { rows.push({ pid: 9, minute: m, pressure: 5 }); rows.push({ pid: 2930, minute: m, pressure: 0 }); }
    globalThis.fetch = mockFetchJson(pressureFixture(rows));
    let parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 18804442, mode: "timeline" }));
    expect(parsed.data.timeline).toHaveLength(MAX_PRESSURE_TIMELINE_ROWS);
    expect(parsed.meta).toMatchObject({ returned: MAX_PRESSURE_TIMELINE_ROWS, possibly_more: true });

    const empty = { data: { id: 19609174, participants: [{ id: 100, name: "A", meta: { location: "home" } }, { id: 101, name: "B", meta: { location: "away" } }], pressure: [] } };
    globalThis.fetch = mockFetchJson(empty, empty);
    parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 19609174 }));
    expect(parsed.data.swings).toEqual([]);
    parsed = parseToolJson(await toolMap.get("get_pressure_index")!.handler({ fixture_id: 19609174, mode: "timeline" }));
    expect(parsed.data.timeline).toEqual([]);

    for (const bad of [{ data: [] }, { data: {} }, { status: 404, data: { message: "x" } }]) {
      globalThis.fetch = mockFetchJson(bad);
      await expect(
        toolMap.get("get_pressure_index")!.handler({ fixture_id: 777777777 }),
      ).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("Fixture 777777777"), howToFix: expect.stringContaining("get_matches") });
    }
  });

  // ── get_transfers ──────────────────────────────────────────────────────────
  const transferRow = (over: Record<string, unknown> = {}) => ({
    id: 479543, player_id: 14685113, type_id: 219, from_team_id: 8295, to_team_id: 13363, date: "2026-06-30", amount: null,
    player: { id: 14685113, name: "Marco Ballini" }, fromteam: { id: 8295, name: "Singha Chiangrai United" }, toteam: { id: 13363, name: "BG Pathum United" },
    ...over,
  });

  it("get_transfers returns latest confirmed transfers via a date window with a curated flat shape", async () => {
    globalThis.fetch = mockFetchJson({ data: [transferRow({ amount: null }), transferRow({ id: 479544, type_id: 9688, amount: 5000000 })] });
    const parsed = parseToolJson(await toolMap.get("get_transfers")!.handler({ timeframe: "latest" }));
    // Same date on both rows -> id-desc tiebreak puts 479544 first.
    expect(parsed.data[0]).toMatchObject({ id: 479544, transfer_kind: "End of loan", fee: 5000000 });
    expect(parsed.data[1]).toEqual({
      id: 479543, player: { id: 14685113, name: "Marco Ballini" }, from_team: { id: 8295, name: "Singha Chiangrai United" }, to_team: { id: 13363, name: "BG Pathum United" },
      type: "confirmed", transfer_kind: "Transfer", fee: null, date: "2026-06-30",
    });
    expect(parsed.meta).toMatchObject({ returned: 2, cap: MAX_TRANSFER_RESULTS, possibly_more: false });
    // latest is served from the date-filtered between window (last 14 days +
    // 7 ahead), NOT /transfers/latest whose updated_at ordering floods with
    // backfills.
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toMatch(/^\/v3\/football\/transfers\/between\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/);
    const [, start, end] = url.pathname.match(/between\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/)!;
    const spanDays = (new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / 86400000;
    expect(spanDays).toBe(21);
    expect(url.searchParams.get("include")).toBe("player;fromteam;toteam");
  });

  it("get_transfers anchors the latest window to today (-14/+7 days)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-07-15T12:00:00"));
      globalThis.fetch = mockFetchJson({ data: [transferRow()] });
      await toolMap.get("get_transfers")!.handler({ timeframe: "latest" });
      const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
      expect(url.pathname).toBe("/v3/football/transfers/between/2026-07-01/2026-07-22");
      // Unscoped queries stay at the cap-size page and send no order param.
      expect(url.searchParams.get("per_page")).toBe("25");
      expect(url.searchParams.get("order")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("get_transfers sorts undated rows last, not first", async () => {
    globalThis.fetch = mockFetchJson({
      data: [
        transferRow({ id: 2, date: null }),
        transferRow({ id: 1, date: "2026-07-01" }),
        transferRow({ id: 3, date: "2025-01-01" }),
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_transfers")!.handler({ id: 8295, entity_type: "team" }));
    expect(parsed.data.map((t: { id: number }) => t.id)).toEqual([1, 3, 2]);
    // Scoped requests must not carry the rumour-only order param.
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("order")).toBeNull();
  });

  it("get_transfers sorts newest-dated first and dedupes repeated rows before capping", async () => {
    // Scoped feeds are updated_at-ordered upstream and can repeat rows within
    // a page; the tool must dedupe by id and re-sort by date desc.
    globalThis.fetch = mockFetchJson({
      data: [
        transferRow({ id: 1, date: "2017-07-01" }),
        transferRow({ id: 3, date: "2026-07-01" }),
        transferRow({ id: 3, date: "2026-07-01" }), // duplicate row
        transferRow({ id: 2, date: "2025-09-01" }),
      ],
    });
    const parsed = parseToolJson(await toolMap.get("get_transfers")!.handler({ id: 8295, entity_type: "team" }));
    expect(parsed.data.map((t: { id: number; date: string }) => [t.id, t.date])).toEqual([
      [3, "2026-07-01"],
      [2, "2025-09-01"],
      [1, "2017-07-01"],
    ]);
    expect(parsed.meta).toMatchObject({ returned: 3 });
    // Scoped queries pull a wide page so the newest-dated rows are on it.
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("per_page")).toBe("50");
  });

  it("get_transfers requests the rumour feed in descending order and rejects rumour date ranges", async () => {
    // The bare rumour feed default-sorts by id ascending (oldest first).
    globalThis.fetch = mockFetchJson({ data: [transferRow()] });
    await toolMap.get("get_transfers")!.handler({ timeframe: "latest", type: "rumour" });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/transfer-rumours");
    expect(url.searchParams.get("order")).toBe("desc");

    // The rumour between endpoint matches on update time, not rumour date —
    // refuse rather than return wrong/empty results.
    await expect(
      toolMap.get("get_transfers")!.handler({ timeframe: "date_range", type: "rumour", start_date: "2026-01-01", end_date: "2026-01-31" }),
    ).rejects.toMatchObject({ kind: "validation_error", message: expect.stringContaining("rumour") });
  });

  it("get_transfers scopes to team/player and uses the rumour feed for rumours", async () => {
    globalThis.fetch = mockFetchJson({ data: [transferRow()] }, { data: [transferRow()] }, { data: [transferRow({ amount: 144000000 })] });
    await toolMap.get("get_transfers")!.handler({ id: 8295, entity_type: "team" });
    await toolMap.get("get_transfers")!.handler({ id: 14685113, entity_type: "player" });
    const parsed = parseToolJson(await toolMap.get("get_transfers")!.handler({ timeframe: "latest", type: "rumour" }));
    expect(parsed.data[0]).toMatchObject({ type: "rumour", fee: 144000000 });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe("/v3/football/transfers/teams/8295");
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe("/v3/football/transfers/players/14685113");
    expect(new URL(fetchMock.mock.calls[2][0]).pathname).toBe("/v3/football/transfer-rumours");
  });

  it("get_transfers queries a date range and caps at 25", async () => {
    const rows = Array.from({ length: 40 }, (_, i) => transferRow({ id: 1000 + i }));
    globalThis.fetch = mockFetchJson({ data: rows, pagination: { has_more: true } });
    const parsed = parseToolJson(await toolMap.get("get_transfers")!.handler({ timeframe: "date_range", start_date: "2026-01-01", end_date: "2026-01-31" }));
    expect(parsed.data).toHaveLength(MAX_TRANSFER_RESULTS);
    expect(parsed.meta).toMatchObject({ returned: 25, cap: 25, possibly_more: true });
    expect(new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).pathname).toBe("/v3/football/transfers/between/2026-01-01/2026-01-31");
  });

  it("get_transfers surfaces a subscription error when rumours are not covered", async () => {
    globalThis.fetch = mockFetchJson({ status: 403, data: { message: "no access", code: 5007 } });
    await expect(
      toolMap.get("get_transfers")!.handler({ timeframe: "latest", type: "rumour" }),
    ).rejects.toMatchObject({
      kind: "authentication_error",
      message: expect.stringContaining("transfer rumours add-on"),
      howToFix: expect.stringContaining("type='confirmed'"),
    });
  });

  // ── get_fixture_news ─────────────────────────────────────────────────────
  // Real shapes observed live on 2026-06-12 (Bayern v PSG 19683238): articles
  // {id, fixture_id, league_id, title, type}, lines {id, newsitem_id, text, type}
  // returned out of order — id-ascending sort reconstructs narrative order.
  const newsFixture = (over: Record<string, unknown> = {}) => ({
    data: {
      id: 19683238,
      prematchnews: [
        {
          id: 12571, fixture_id: 19683238, league_id: 2, title: "Bayern eager to overturn deficit", type: "prematch",
          lines: [
            { id: 59819, newsitem_id: 12571, text: "However, Paris arrive with momentum.", type: "away" },
            { id: 59817, newsitem_id: 12571, text: "After a breathtaking first leg.", type: "introduction" },
            { id: 59818, newsitem_id: 12571, text: "The 5-4 scoreline set up a showdown.", type: "home" },
          ],
        },
      ],
      postmatchnews: [
        {
          id: 12577, fixture_id: 19683238, league_id: 2, title: "PSG secure draw", type: "postmatch",
          lines: [
            { id: 59837, newsitem_id: 12577, text: "The equaliser came in stoppage time.", type: "line" },
            { id: 59835, newsitem_id: 12577, text: "A spirited PSG battled to a draw.", type: "line" },
            { id: 59836, newsitem_id: 12577, text: "PSG stunned Bayern early.", type: "line" },
          ],
        },
      ],
      ...over,
    },
  });

  it("get_fixture_news defaults to prematch and joins lines into an id-ordered body", async () => {
    globalThis.fetch = mockFetchJson(newsFixture());
    const result = await toolMap.get("get_fixture_news")!.handler({ fixture_id: 19683238 });
    const parsed = parseToolJson(result);

    // Only prematch requested.
    expect(Object.keys(parsed.data)).toEqual(["prematch"]);
    expect(parsed.data.prematch).toEqual([
      {
        id: 12571,
        title: "Bayern eager to overturn deficit",
        type: "prematch",
        league_id: 2,
        // lines sorted 59817, 59818, 59819 (introduction, home, away) → ordered prose, no per-line ids/types.
        body: "After a breathtaking first leg.\n\nThe 5-4 scoreline set up a showdown.\n\nHowever, Paris arrive with momentum.",
      },
    ]);
    expect(parsed.meta).toEqual({ timing: "prematch", returned: { prematch: 1 } });

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/fixtures/19683238");
    expect(url.searchParams.get("include")).toBe("prematchnews.lines");
  });

  it("get_fixture_news postmatch reads in narrative order (sorted by id, not return order)", async () => {
    globalThis.fetch = mockFetchJson(newsFixture());
    const parsed = parseToolJson(await toolMap.get("get_fixture_news")!.handler({ fixture_id: 19683238, timing: "postmatch" }));
    expect(Object.keys(parsed.data)).toEqual(["postmatch"]);
    // Returned shuffled (59837,59835,59836) → sorted 59835,59836,59837.
    expect(parsed.data.postmatch[0].body).toBe(
      "A spirited PSG battled to a draw.\n\nPSG stunned Bayern early.\n\nThe equaliser came in stoppage time.",
    );
    expect(parsed.data.postmatch[0].body).not.toMatch(/newsitem_id|"type"/);
    expect(parsed.meta).toEqual({ timing: "postmatch", returned: { postmatch: 1 } });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("postmatchnews.lines");
  });

  it("get_fixture_news timing=both returns both arrays and counts", async () => {
    globalThis.fetch = mockFetchJson(newsFixture());
    const parsed = parseToolJson(await toolMap.get("get_fixture_news")!.handler({ fixture_id: 19683238, timing: "both" }));
    expect(Object.keys(parsed.data).sort()).toEqual(["postmatch", "prematch"]);
    expect(parsed.meta).toEqual({ timing: "both", returned: { prematch: 1, postmatch: 1 } });
    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.searchParams.get("include")).toBe("prematchnews.lines;postmatchnews.lines");
  });

  it("get_fixture_news returns empty arrays and zero counts for a fixture with no news", async () => {
    globalThis.fetch = mockFetchJson({ data: { id: 19714265, prematchnews: [], postmatchnews: [] } });
    const parsed = parseToolJson(await toolMap.get("get_fixture_news")!.handler({ fixture_id: 19714265, timing: "both" }));
    expect(parsed.data).toEqual({ prematch: [], postmatch: [] });
    expect(parsed.meta).toEqual({ timing: "both", returned: { prematch: 0, postmatch: 0 } });
  });

  it("get_fixture_news reports not_found for an unknown fixture across upstream shapes", async () => {
    // (a) data: null
    globalThis.fetch = mockFetchJson({ data: null });
    await expect(
      toolMap.get("get_fixture_news")!.handler({ fixture_id: 999999999 }),
    ).rejects.toMatchObject({
      kind: "not_found",
      message: expect.stringContaining("Fixture 999999999"),
      howToFix: expect.stringContaining("get_matches"),
    });

    // (b) 200 with a placeholder object lacking a numeric id (a known Sportmonks shape)
    globalThis.fetch = mockFetchJson({ data: { fixture_id: 888888888 } });
    await expect(
      toolMap.get("get_fixture_news")!.handler({ fixture_id: 888888888 }),
    ).rejects.toMatchObject({
      kind: "not_found",
      message: expect.stringContaining("Fixture 888888888"),
      howToFix: expect.stringContaining("get_matches"),
    });
  });

  // ── get_match_facts ──────────────────────────────────────────────────────
  // Real shapes observed live on 2026-06-12 (Bayern v PSG 19683238): facts are
  // {id, sport_id, fixture_id, type_id, participant, basis, data, natural_language,
  // category, scope}. Fixed filters keep only scope=league_matches with non-null
  // natural_language. One mocked page per call (pagination.has_more controls the loop).
  // The harness forwards `nextResponse.data` as the whole payload, so nest the
  // real {data, pagination} envelope there — that's what fetchAllPages reads to
  // walk pages (pagination.has_more) and collect items (payload.data).
  const matchFactsPage = (facts: Array<Record<string, unknown>>, hasMore = false) => ({
    data: { data: facts, pagination: { has_more: hasMore } },
  });
  const fact = (over: Record<string, unknown>) => ({
    id: 1, sport_id: 1, fixture_id: 19683238, type_id: 76088, participant: "both",
    basis: "h2h", scope: "league_matches", category: "statistics",
    natural_language: "A sentence.", data: { count: 12 }, ...over,
  });

  it("get_match_facts (basis=h2h) returns only league_matches + non-null-nl h2h facts, mapped", async () => {
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 1, basis: "h2h", scope: "league_matches", natural_language: "PSG have 3 wins.", data: { all: { count: 3 } }, participant: "away" }),
        fact({ type_id: 2, basis: "h2h", scope: "all_matches", natural_language: "Dropped: wrong scope." }),
        fact({ type_id: 3, basis: "h2h", scope: "league_matches", natural_language: null }),
        fact({ type_id: 4, basis: "team", scope: "league_matches", natural_language: "Dropped: wrong basis." }),
      ]),
    );

    const result = await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "h2h" });
    const parsed = parseToolJson(result);

    expect(parsed.data).toEqual([
      { type_id: 1, category: "statistics", participant: "away", natural_language: "PSG have 3 wins.", data: { all: { count: 3 } } },
    ]);
    expect(parsed.meta).toEqual({ returned: 1, cap: 100, possibly_more: false, basis: "h2h", category: null, scope: "league_matches" });

    const url = new URL((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(url.pathname).toBe("/v3/football/match-facts/19683238");
  });

  it("get_match_facts falls back to all_matches scope when no league-scoped facts have sentences (cup/international)", async () => {
    // World Cup pattern: h2h sentences exist only on all_matches-scoped facts;
    // the league_matches set carries null natural_language throughout.
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 1, basis: "h2h", scope: "all_matches", natural_language: "France have 3 wins against Spain." }),
        fact({ type_id: 2, basis: "h2h", scope: "league_matches", natural_language: null }),
        fact({ type_id: 3, basis: "team", scope: "league_matches", natural_language: "Dropped: wrong basis." }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19606974, basis: "h2h" }));
    expect(parsed.data.map((f: { type_id: number }) => f.type_id)).toEqual([1]);
    expect(parsed.meta).toMatchObject({ basis: "h2h", scope: "all_matches" });
  });

  it("get_match_facts (basis=team) scopes to team form and supports statistic_comparisons", async () => {
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 10, basis: "team", scope: "league_matches", category: "statistic_comparisons", natural_language: "City average more shots." }),
        fact({ type_id: 11, basis: "team", scope: "league_matches", category: "streaks", natural_language: "Unbeaten in 5." }),
        fact({ type_id: 12, basis: "h2h", scope: "league_matches", natural_language: "Dropped: h2h." }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "team" }));
    expect(parsed.data.map((f: { type_id: number }) => f.type_id)).toEqual([10, 11]);
    expect(parsed.meta).toMatchObject({ basis: "team", category: null });
  });

  it("get_match_facts applies a category filter and echoes it in meta", async () => {
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 20, basis: "team", scope: "league_matches", category: "streaks", natural_language: "Unbeaten." }),
        fact({ type_id: 21, basis: "team", scope: "league_matches", category: "statistics", natural_language: "Scored 10." }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "team", category: ["streaks"] }));
    expect(parsed.data.map((f: { category: string }) => f.category)).toEqual(["streaks"]);
    expect(parsed.meta.category).toEqual(["streaks"]);
  });

  it("get_match_facts multi-category filter keeps facts in ANY requested category and dedups the echo", async () => {
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 30, basis: "team", scope: "league_matches", category: "streaks", natural_language: "Unbeaten." }),
        fact({ type_id: 31, basis: "team", scope: "league_matches", category: "players", natural_language: "Top scorer in form." }),
        fact({ type_id: 32, basis: "team", scope: "league_matches", category: "statistics", natural_language: "Dropped: not requested." }),
      ]),
    );
    const parsed = parseToolJson(
      // duplicate "streaks" exercises requireEnumArray's dedup in the echoed meta.
      await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "team", category: ["streaks", "players", "streaks"] }),
    );
    expect(parsed.data.map((f: { type_id: number }) => f.type_id).sort()).toEqual([30, 31]);
    expect(parsed.meta.category).toEqual(["streaks", "players"]);
  });

  it("get_match_facts returns an empty envelope for a real fixture with no Match Facts coverage", async () => {
    // raw facts empty, but the fixture exists → empty list, NOT not_found.
    globalThis.fetch = mockFetchJson(matchFactsPage([]), { data: { id: 19714265, name: "Some Fixture" } });
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19714265, basis: "team" }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, possibly_more: false, basis: "team" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2); // facts page + existence check
  });

  it("get_match_facts rejects statistic_comparisons with basis=h2h before any fetch", async () => {
    // No responses mocked: if the handler fetched, it would throw a different error.
    globalThis.fetch = mockFetchJson();
    await expect(
      toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "h2h", category: ["statistic_comparisons"] }),
    ).rejects.toMatchObject({
      kind: "validation_error",
      message: expect.stringContaining("only available for basis='team'"),
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("get_match_facts walks all pages and caps at 100 with possibly_more", async () => {
    const page = (start: number) =>
      Array.from({ length: 60 }, (_, i) => fact({ type_id: start + i, basis: "team", scope: "league_matches", category: "statistics", natural_language: `f${start + i}` }));
    globalThis.fetch = mockFetchJson(matchFactsPage(page(0), true), matchFactsPage(page(60), false));
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "team" }));
    expect(parsed.data).toHaveLength(100);
    expect(parsed.meta).toMatchObject({ returned: 100, cap: 100, possibly_more: true });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2); // two pages walked
  });

  it("get_match_facts follows next_cursor and sends a cursor-only second request (no per_page/page)", async () => {
    // When the API offers a next_cursor, fetchAllPages walks via cursor. The
    // cursor request must NOT carry per_page/page — Sportmonks 400s otherwise.
    const facts = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => fact({ type_id: start + i, basis: "team", scope: "league_matches", category: "statistics", natural_language: `f${start + i}` }));
    const cursorPage = (data: Array<Record<string, unknown>>, hasMore: boolean, nextCursor: string | null) => ({
      data: { data, pagination: { has_more: hasMore, next_cursor: nextCursor } },
    });
    globalThis.fetch = mockFetchJson(
      cursorPage(facts(0, 3), true, "https://api.sportmonks.com/v3/football/match-facts/19683238?cursor=TOKEN123"),
      cursorPage(facts(3, 2), false, null),
    );

    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "team" }));
    expect(parsed.data).toHaveLength(5);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);

    const calls = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const first = new URL(calls[0][0]);
    const second = new URL(calls[1][0]);
    // First request is offset-style (sets per_page, obtains the cursor).
    expect(first.searchParams.get("page")).toBe("1");
    expect(first.searchParams.get("per_page")).toBe("50");
    expect(first.searchParams.get("cursor")).toBeNull();
    // Second request is cursor-only (token extracted from the next_cursor URL).
    expect(second.searchParams.get("cursor")).toBe("TOKEN123");
    expect(second.searchParams.get("per_page")).toBeNull();
    expect(second.searchParams.get("page")).toBeNull();
  });

  it("get_match_facts keeps league scope when only the category filter empties the result", async () => {
    // The fixture HAS league-scoped sentenced facts (in another category), so
    // a category filter matching nothing must yield an empty league-scoped
    // result — not silently substitute cross-competition facts.
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 1, basis: "team", scope: "league_matches", category: "statistics", natural_language: "League sentence." }),
        fact({ type_id: 2, basis: "team", scope: "all_matches", category: "streaks", natural_language: "Cross-competition streak." }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19701679, basis: "team", category: ["streaks"] }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, scope: "league_matches", category: ["streaks"] });
  });

  it("get_match_facts falls back to all_matches for basis=team too", async () => {
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ type_id: 1, basis: "team", scope: "all_matches", natural_language: "France won 17 of 19 World Cup matches." }),
        fact({ type_id: 2, basis: "team", scope: "league_matches", natural_language: null }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19606974, basis: "team" }));
    expect(parsed.data.map((f: { type_id: number }) => f.type_id)).toEqual([1]);
    expect(parsed.meta).toMatchObject({ scope: "all_matches" });
  });

  it("get_match_facts returns an empty envelope when a real fixture has facts but none survive the filters", async () => {
    // Facts exist in both scopes but carry no sentences for the requested
    // basis, so even the all_matches fallback yields nothing.
    globalThis.fetch = mockFetchJson(
      matchFactsPage([
        fact({ basis: "h2h", scope: "league_matches", natural_language: null }),
        fact({ basis: "h2h", scope: "all_matches", natural_language: null }),
        fact({ basis: "team", scope: "league_matches", natural_language: "wrong basis" }),
      ]),
    );
    const parsed = parseToolJson(await toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "h2h" }));
    expect(parsed.data).toEqual([]);
    expect(parsed.meta).toMatchObject({ returned: 0, possibly_more: false, basis: "h2h", scope: "league_matches" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1); // raw non-empty → no existence check
  });

  it("get_match_facts reports not_found when the fixture has no facts and does not exist", async () => {
    globalThis.fetch = mockFetchJson(matchFactsPage([]), { data: [] });
    await expect(
      toolMap.get("get_match_facts")!.handler({ fixture_id: 999999999, basis: "h2h" }),
    ).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("Fixture 999999999") });
  });

  it("get_match_facts surfaces a Match Facts add-on error on 403", async () => {
    globalThis.fetch = mockFetchJson({ status: 403, data: { message: "no access", code: 5007 } });
    await expect(
      toolMap.get("get_match_facts")!.handler({ fixture_id: 19683238, basis: "h2h" }),
    ).rejects.toMatchObject({
      kind: "authentication_error",
      message: expect.stringContaining("Match Facts add-on"),
    });
  });
});

describe("Validation", () => {
  it("rejects empty search queries", async () => {
    await expect(toolMap.get("search")!.handler({ query: "" })).rejects.toThrow(
      "The 'query' field is required",
    );
  });

  it("rejects invalid timeframes", async () => {
    await expect(
      toolMap.get("get_matches")!.handler({ id: 14, type: "team", timeframe: "tomorrow" }),
    ).rejects.toThrow("Invalid 'timeframe' value");
  });

  it("rejects invalid fixture detail includes", async () => {
    await expect(
      toolMap.get("get_fixture_details")!.handler({ fixture_id: 1, includes: ["formations"] }),
    ).rejects.toThrow("Invalid 'includes' value");
  });

  it("rejects get_topscorers limits above the maximum", async () => {
    await expect(
      toolMap.get("get_topscorers")!.handler({ season_id: 2024, type: "goals", limit: 26 }),
    ).rejects.toThrow("must be less than or equal to 25");
  });

  it("rejects invalid standings ids", async () => {
    await expect(toolMap.get("get_standings")!.handler({ id: 0 })).rejects.toThrow(
      "The 'id' field must be a positive integer",
    );
  });

  it("rejects missing/invalid get_fixture_news fields", async () => {
    await expect(toolMap.get("get_fixture_news")!.handler({})).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_fixture_news")!.handler({ fixture_id: 1, timing: "live" })).rejects.toThrow("Invalid 'timing' value");
  });

  it("rejects missing/invalid get_match_facts fields", async () => {
    await expect(toolMap.get("get_match_facts")!.handler({ basis: "h2h" })).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_match_facts")!.handler({ fixture_id: 1 })).rejects.toThrow("The 'basis' field must be one of: h2h, team");
    await expect(toolMap.get("get_match_facts")!.handler({ fixture_id: 1, basis: "global" })).rejects.toThrow("Invalid 'basis' value");
    await expect(toolMap.get("get_match_facts")!.handler({ fixture_id: 1, basis: "team", category: ["bogus"] })).rejects.toThrow("Invalid 'category' value");
  });

  it("rejects missing or invalid get_coach ids", async () => {
    await expect(toolMap.get("get_coach")!.handler({})).rejects.toThrow("The 'id' field must be a positive integer");
    await expect(toolMap.get("get_coach")!.handler({ id: 0 })).rejects.toThrow("The 'id' field must be a positive integer");
  });

  it("rejects missing or invalid get_referee ids", async () => {
    await expect(toolMap.get("get_referee")!.handler({})).rejects.toThrow("The 'id' field must be a positive integer");
    await expect(toolMap.get("get_referee")!.handler({ id: -1 })).rejects.toThrow("The 'id' field must be a positive integer");
  });

  it("rejects missing or invalid get_venue ids", async () => {
    await expect(toolMap.get("get_venue")!.handler({})).rejects.toThrow("The 'id' field must be a positive integer");
    await expect(toolMap.get("get_venue")!.handler({ id: 0 })).rejects.toThrow("The 'id' field must be a positive integer");
  });

  it("rejects missing or invalid get_rivals team ids", async () => {
    await expect(toolMap.get("get_rivals")!.handler({})).rejects.toThrow("The 'team_id' field must be a positive integer");
    await expect(toolMap.get("get_rivals")!.handler({ team_id: 0 })).rejects.toThrow("The 'team_id' field must be a positive integer");
  });

  it("rejects missing or invalid get_commentaries fixture ids", async () => {
    await expect(toolMap.get("get_commentaries")!.handler({})).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_commentaries")!.handler({ fixture_id: -3 })).rejects.toThrow("The 'fixture_id' field must be a positive integer");
  });

  it("rejects missing or invalid get_totw league ids", async () => {
    await expect(toolMap.get("get_totw")!.handler({})).rejects.toThrow("The 'league_id' field must be a positive integer");
    await expect(toolMap.get("get_totw")!.handler({ league_id: 0 })).rejects.toThrow("The 'league_id' field must be a positive integer");
  });

  it("returns not_found (not an all-null placeholder) for unknown entity ids across all six lookups", async () => {
    // Sportmonks returns HTTP 200 with an id-less placeholder record for an
    // unknown id (not an empty data array), so the length>0 check alone would
    // hand back an all-null success. Each top-level entity lookup must surface
    // not_found instead. The nested current-team lookup is unaffected.
    const placeholder = { data: { id: null, name: null } };
    const cases: Array<[string, Record<string, unknown>]> = [
      ["get_player", { id: 999999999 }],
      ["get_team", { id: 999999999 }],
      ["get_league", { id: 999999999 }],
      ["get_coach", { id: 999999999 }],
      ["get_referee", { id: 999999999 }],
      ["get_venue", { id: 999999999 }],
    ];
    for (const [tool, args] of cases) {
      globalThis.fetch = mockFetchJson(placeholder);
      await expect(toolMap.get(tool)!.handler(args)).rejects.toMatchObject({ kind: "not_found" });
    }
  });

  it("get_fixture_details and get_match_preview return not_found for an id-less fixture placeholder", async () => {
    // Same Sportmonks 200-placeholder shape as the entity lookups: a bad fixture
    // id comes back as { data: { id: null } }. Both must surface a fixture
    // not_found pointing at get_matches, not an all-null success.
    globalThis.fetch = mockFetchJson({ data: { id: null } });
    await expect(toolMap.get("get_fixture_details")!.handler({ fixture_id: 999999999 })).rejects.toMatchObject({
      kind: "not_found",
      message: expect.stringContaining("Fixture 999999999"),
      howToFix: expect.stringContaining("get_matches"),
    });

    globalThis.fetch = mockFetchJson({ data: { id: null } });
    await expect(toolMap.get("get_match_preview")!.handler({ id: 999999999 })).rejects.toMatchObject({
      kind: "not_found",
      message: expect.stringContaining("Fixture 999999999"),
    });
  });

  it("rejects an unsupported search type", async () => {
    await expect(toolMap.get("search")!.handler({ query: "x", type: "stadium" })).rejects.toThrow("Invalid 'type' value");
  });

  it("rejects missing/invalid get_odds fields and limits above the maximum", async () => {
    await expect(toolMap.get("get_odds")!.handler({})).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_odds")!.handler({ fixture_id: 1, type: "inplay" })).rejects.toThrow("Invalid 'type' value");
    await expect(toolMap.get("get_odds")!.handler({ fixture_id: 1, limit: MAX_ODDS_RESULTS + 1 })).rejects.toThrow(`must be less than or equal to ${MAX_ODDS_RESULTS}`);
  });

  it("rejects missing/invalid get_season_stats fields", async () => {
    await expect(toolMap.get("get_season_stats")!.handler({ entity_type: "player", season_id: 25583 })).rejects.toThrow("The 'entity_id' field must be a positive integer");
    await expect(toolMap.get("get_season_stats")!.handler({ entity_id: 1, entity_type: "league", season_id: 25583 })).rejects.toThrow("Invalid 'entity_type' value");
    await expect(toolMap.get("get_season_stats")!.handler({ entity_id: 1, entity_type: "player" })).rejects.toThrow("The 'season_id' field must be a positive integer");
    await expect(toolMap.get("get_season_stats")!.handler({ entity_id: 1, entity_type: "player", season_id: 1, stat_types: [] })).rejects.toThrow("must be a non-empty array");
  });

  it("rejects missing/invalid get_fixture_lineup_stats fields", async () => {
    await expect(toolMap.get("get_fixture_lineup_stats")!.handler({})).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 1, player_ids: [] })).rejects.toThrow("must be a non-empty array of positive integers");
    await expect(toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 1, player_ids: [1, "x"] })).rejects.toThrow("entry at index 1 must be a positive integer");
    await expect(toolMap.get("get_fixture_lineup_stats")!.handler({ fixture_id: 1, stat_types: [] })).rejects.toThrow("must be a non-empty array of stat type names");
  });

  it("rejects missing/invalid get_pressure_index fields", async () => {
    await expect(toolMap.get("get_pressure_index")!.handler({})).rejects.toThrow("The 'fixture_id' field must be a positive integer");
    await expect(toolMap.get("get_pressure_index")!.handler({ fixture_id: 1, mode: "graph" })).rejects.toThrow("Invalid 'mode' value");
  });

  it("rejects get_transfers when id lacks entity_type, when neither id nor timeframe given, and bad date ranges", async () => {
    await expect(toolMap.get("get_transfers")!.handler({ id: 8295 })).rejects.toThrow("The 'entity_type' field is required when 'id' is provided");
    await expect(toolMap.get("get_transfers")!.handler({})).rejects.toThrow("Provide either an id (with entity_type) or a timeframe");
    await expect(toolMap.get("get_transfers")!.handler({ type: "confirmed" })).rejects.toThrow("Provide either an id (with entity_type) or a timeframe");
    await expect(toolMap.get("get_transfers")!.handler({ timeframe: "date_range", start_date: "2026-01-01", end_date: "2026-02-02" })).rejects.toThrow("must not exceed 31 days");
    await expect(toolMap.get("get_transfers")!.handler({ timeframe: "date_range", start_date: "2026-03-01", end_date: "2026-01-01" })).rejects.toThrow("must be on or after");
    await expect(toolMap.get("get_transfers")!.handler({ timeframe: "date_range", start_date: "2026-01-01" })).rejects.toThrow("The 'end_date' field must be a date in YYYY-MM-DD format");
    await expect(toolMap.get("get_transfers")!.handler({ timeframe: "date_range", start_date: "01-01-2026", end_date: "2026-03-01" })).rejects.toThrow("The 'start_date' field must be a date in YYYY-MM-DD format");
    // id + date_range can't be served (no date-scoped team/player endpoint) → rejected, not silently ignored.
    await expect(
      toolMap.get("get_transfers")!.handler({ id: 8295, entity_type: "team", timeframe: "date_range", start_date: "2026-01-01", end_date: "2026-01-15" }),
    ).rejects.toThrow("A date range cannot be combined with an id");
  });
});

describe("Resources", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("lists the documentation and openapi resources", () => {
    expect(resources).toEqual([
      {
        uri: "sportmonks://documentation",
        name: "Sportmonks Football MCP Overview",
        description: "Overview of the Sportmonks football MCP server.",
        mimeType: "text/plain",
      },
      {
        uri: "sportmonks://openapi",
        name: "Sportmonks Football API OpenAPI Spec",
        description:
          "OpenAPI specification for the Sportmonks Football API 3.0. Fetched on read.",
        mimeType: "application/json",
      },
    ]);
  });

  it("returns the documentation overview text", async () => {
    const resource = await readResource("sportmonks://documentation");
    expect(resource.contents[0].text).toBe(DOCUMENTATION_RESOURCE_TEXT);
  });

  const model = { $ref: "#/components/schemas/Item" };
  const group = { type: "array", items: model };
  const include = { in: "query", name: "include", schema: { type: "string" }, "x-includes": ["weatherreport"] };

  function route(operationId: string, parameters: unknown[] = [], properties: Record<string, unknown> = { data: model }) {
    const schema = { type: "object", properties };
    const success = { description: "OK", content: { "application/json": { schema } } };
    return { get: { operationId, summary: operationId, parameters, responses: { "200": success } } };
  }

  const spec = {
    openapi: "3.1.1",
    info: {
      title: "Sportmonks Football API",
      version: "3.0.0",
      // The pinned rollback predates full probe coverage.
      "x-provenance": { vendorable: true, probes_used: true, probe_count: 1, reviewed_contract: { live_probes_rerun: false } },
    },
    components: { schemas: { Item: { type: "object", properties: { id: { type: "integer" } } } } },
    paths: {
      "/football/fixtures": route("getAllFixtures", [include], { data: group }),
      "/core/cities/{id}": route("getCityById", [
        { in: "path", name: "id", required: true, schema: { type: "integer" } },
      ]),
    },
  };
  const replacement = {
    ...spec,
    info: { ...spec.info, "x-provenance": {
      vendorable: true, probes_used: true, probe_count: 3,
      evidence_sha256: "b".repeat(64), responses_sha256: "c".repeat(64),
    } },
    paths: {
      ...spec.paths,
      "/football/transfer-rumours/config": route("getTransferRumoursConfig", [], {
        fee: group, statuses: group, transfers: group,
      }),
    },
  };

  it("fetches the OpenAPI spec lazily from the configured host on read", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(spec));
    globalThis.fetch = fetchMock;

    const resource = await readResource("sportmonks://openapi");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://static.sportmonks.com/openapi_spec.json",
      { signal: expect.any(AbortSignal), redirect: "error" },
    );
    expect(resource.contents[0].mimeType).toBe("application/json");
    expect(JSON.parse(resource.contents[0].text as string)).toEqual(spec);
  });

  it("reads a changed alias and a rollback without keeping a stale response", async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(spec))
      .mockResolvedValueOnce(Response.json(replacement))
      .mockResolvedValueOnce(Response.json({ ...replacement, paths: spec.paths }))
      .mockResolvedValueOnce(Response.json(spec, { status: 503 }))
      .mockResolvedValueOnce(Response.json(spec));

    const read = async () => {
      const resource = await readResource("sportmonks://openapi");
      return JSON.parse(resource.contents[0].text as string);
    };

    expect(await read()).toEqual(spec);
    expect(await read()).toEqual(replacement);
    await expect(read()).rejects.toThrow("missing the Football API contract");
    await expect(read()).rejects.toThrow("HTTP 503");
    expect(await read()).toEqual(spec);
  });

  it.each([1, 2, 4])("rejects a three-path replacement with probe count %i", async (count) => {
    const body = structuredClone(replacement);
    body.info["x-provenance"].probe_count = count;
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(body));
    await expect(readResource("sportmonks://openapi")).rejects.toMatchObject({ kind: "upstream_error" });
  });

  it.each([
    ["only fixtures", { ...spec, paths: { "/football/fixtures": spec.paths["/football/fixtures"] } }],
    ["lost Config", { ...replacement, paths: spec.paths }],
    ["missing rollback marker", { ...spec, info: { ...spec.info, "x-provenance": {
      ...spec.info["x-provenance"], reviewed_contract: {},
    } } }],
    ["no probe results", { ...spec, info: { ...spec.info, "x-provenance": {
      ...spec.info["x-provenance"], probes_used: false,
    } } }],
    ["missing response digest", { ...replacement, info: { ...replacement.info, "x-provenance": {
      ...replacement.info["x-provenance"], responses_sha256: null,
    } } }],
    ["stale probe restrictions", { ...replacement, info: { ...replacement.info, "x-provenance": {
      ...replacement.info["x-provenance"], restricted: { operations: {} },
    } } }],
    ["null probe restrictions", { ...replacement, info: { ...replacement.info, "x-provenance": {
      ...replacement.info["x-provenance"], restricted: null,
    } } }],
    ["draft", { ...spec, info: {
      ...spec.info, "x-provenance": { ...spec.info["x-provenance"], vendorable: false },
    } }],
    ["wrong operation ID", { ...spec, paths: { ...spec.paths, "/football/fixtures": route("getOther") } }],
    ["path substitution", { ...spec, paths: {
      "/football/fixtures": spec.paths["/football/fixtures"],
      "/core/other/{id}": spec.paths["/core/cities/{id}"],
    } }],
    ["missing path parameter", { ...spec, paths: { ...spec.paths, "/core/cities/{id}": route("getCityById") } }],
    ["broken component reference", { ...spec, components: { schemas: {} } }],
    ["empty model", { ...spec, components: { schemas: { Item: { type: "object", properties: {} } } } }],
    ["incomplete Config", { ...replacement, paths: {
      ...spec.paths, "/football/transfer-rumours/config": route("getTransferRumoursConfig", [], { fee: group }),
    } }],
    ["missing evidence", { ...replacement, info: spec.info }],
    ["an incorrect model field", { ...spec, components: { schemas: {
      Item: { type: "object", properties: { id: { type: "string" } } },
    } } }],
    ["a replaced model", { ...spec, components: { schemas: {
      Item: { ...spec.components.schemas.Item, $ref: "#/components/schemas/Other" },
    } } }],
    ["missing success schema", { ...spec, paths: {
      ...spec.paths,
      "/football/fixtures": { get: { ...spec.paths["/football/fixtures"].get, responses: {} } },
    } }],
  ])("rejects an incomplete contract with %s", async (_, body) => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(body));
    await expect(readResource("sportmonks://openapi")).rejects.toMatchObject({ kind: "upstream_error" });
  });

  it.each([
    ["no query parameters", route("getAllFixtures", [], { data: group })],
    ["a duplicate query parameter", route("getAllFixtures", [include, include], { data: group })],
    ["a missing include list", route("getAllFixtures", [{ ...include, "x-includes": [] }], { data: group })],
    ["a single fixture", route("getAllFixtures", [include])],
    ["an empty data schema", route("getAllFixtures", [include], { data: {} })],
    ["no array items", route("getAllFixtures", [include], { data: { type: "array" } })],
    ["an empty summary", { get: { ...spec.paths["/football/fixtures"].get, summary: " " } }],
  ])("rejects a fixtures catalogue with %s", async (_, fixtures) => {
    const body = { ...spec, paths: { ...spec.paths, "/football/fixtures": fixtures } };
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(body));
    await expect(readResource("sportmonks://openapi")).rejects.toMatchObject({ kind: "upstream_error" });
  });

  it("allows revised prose without altering the returned document", async () => {
    const body = structuredClone(spec);
    body.paths["/football/fixtures"].get.summary = "All upcoming fixtures";
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(body));
    const resource = await readResource("sportmonks://openapi");
    expect(JSON.parse(resource.contents[0].text)).toEqual(body);
  });

  it.each([201, 206, 302])("rejects a matching document with HTTP %s", async (status) => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(spec, { status }));
    await expect(readResource("sportmonks://openapi")).rejects.toThrow("HTTP " + status);
  });

  it.each([
    JSON.stringify({ ...spec, openapi: "2.0.0" }),
    JSON.stringify({ ...spec, openapi: "3.invalid" }),
    JSON.stringify({ ...spec, openapi: "3.1" }),
    JSON.stringify({ openapi: "3.1.1", paths: { "/football/fixtures": { get: {} } } }),
    JSON.stringify({ ...spec, paths: { "/football/fixtures": { get: { operationId: "other" } } } }),
    JSON.stringify({ message: "Unavailable" }),
    JSON.stringify({ openapi: "3.1.1", paths: {} }),
    JSON.stringify({ openapi: "3.1.1", paths: { "/football/fixtures": {} } }),
    JSON.stringify({ openapi: "3.1.1", paths: { "/other": { get: {} } } }),
  ])("rejects an unrelated OpenAPI response (%#)", async (body) => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(body));

    await expect(readResource("sportmonks://openapi")).rejects.toMatchObject({
      kind: "upstream_error",
      message: "The OpenAPI document is missing the Football API contract.",
    });
  });

  it.each(["invalid JSON", "network failure"])("rejects %s without exposing host details", async (failure) => {
    globalThis.fetch = failure === "invalid JSON"
      ? vi.fn().mockResolvedValue(new Response("<html>private-message</html>"))
      : vi.fn().mockRejectedValue(new Error("private-message"));

    const pending = readResource("sportmonks://openapi");
    await expect(pending).rejects.toMatchObject({
      kind: "upstream_error",
      message: "Could not read the OpenAPI document.",
    });
    expect(JSON.stringify(await pending.catch(errorResponse))).not.toContain("private-message");
  });

  it("wraps upstream failures as upstream_error", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.resolve({}),
      text: () => Promise.resolve(""),
    }) as unknown as typeof globalThis.fetch;

    await expect(readResource("sportmonks://openapi")).rejects.toThrow("HTTP 502");
  });

  it("rejects unknown resource URIs", async () => {
    await expect(readResource("sportmonks://unknown")).rejects.toThrow("Unknown resource");
  });
});

describe("Prompt Registry", () => {
  it("registers the three prompts", () => {
    expect(prompts).toHaveLength(3);
    expect(prompts.map((p) => p.name)).toEqual([
      "match_preview",
      "team_overview",
      "league_overview",
    ]);
  });

  it("declares required arguments on each prompt", () => {
    expect(promptMap.get("match_preview")?.arguments).toEqual([
      { name: "fixture_id", description: expect.any(String), required: true },
    ]);
    expect(promptMap.get("team_overview")?.arguments).toEqual([
      { name: "team_id", description: expect.any(String), required: true },
    ]);
    expect(promptMap.get("league_overview")?.arguments).toEqual([
      { name: "league_id", description: expect.any(String), required: true },
    ]);
  });
});

describe("Prompt Handlers", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it("match_preview returns fixture info and h2h in a user message", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-08T10:00:00"));

    globalThis.fetch = mockFetchJson(
      {
        data: {
          id: 18535517,
          starting_at: "2026-04-09 11:30:00",
          state_id: 1,
          participants: [
            { id: 53, name: "Celtic", meta: { location: "home" } },
            { id: 62, name: "Rangers", meta: { location: "away" } },
          ],
        },
      },
      {
        data: [
          {
            id: 999,
            starting_at: "2026-03-01 12:00:00",
            result_info: "Celtic won",
            participants: [
              { id: 53, name: "Celtic", meta: { location: "home" } },
              { id: 62, name: "Rangers", meta: { location: "away" } },
            ],
            scores: [
              { participant_id: 53, description: "CURRENT", score: { goals: 2 } },
              { participant_id: 62, description: "CURRENT", score: { goals: 1 } },
            ],
          },
        ],
      },
    );

    const result = await getPrompt("match_preview", { fixture_id: "18535517" });
    const text = result.messages[0].content.text;

    expect(result.messages[0].role).toBe("user");
    expect(result.description).toContain("Celtic");
    expect(text).toContain("Do not invent facts");
    expect(text).toContain("Celtic vs Rangers");
    expect(text).toContain("2026-04-09 11:30:00");
    expect(text).toContain("Head-to-Head");
    expect(text).toContain("2-1");
    expect(text).toContain("Celtic won");
  });

  it("team_overview returns entity, matches, and standings in a user message", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-08T10:00:00"));

    globalThis.fetch = mockFetchJson(
      // fetchEntity → GET /teams/14
      {
        data: {
          id: 14,
          name: "Arsenal",
          country: { name: "England" },
          venue: { name: "Emirates Stadium" },
        },
      },
      // fetchMatches → entity reference GET /teams/14
      { data: { id: 14, name: "Arsenal" } },
      // fetchMatches → GET /fixtures/between/...
      {
        data: [
          {
            id: 1001,
            starting_at: "2026-04-10 19:00:00",
            state_id: 1,
            league: { id: 8, name: "Premier League" },
            participants: [
              { id: 14, name: "Arsenal", meta: { location: "home" } },
              { id: 65, name: "Chelsea", meta: { location: "away" } },
            ],
          },
        ],
      },
      // fetchStandings → entity reference GET /leagues/8
      { data: { id: 8, name: "Premier League" } },
      // fetchStandings → GET /standings/live/leagues/8
      {
        data: [
          {
            position: 1,
            points: 80,
            participant: { id: 14, name: "Arsenal" },
            details: [
              { type_id: 129, value: 32 },
              { type_id: 130, value: 26 },
              { type_id: 131, value: 2 },
              { type_id: 132, value: 4 },
              { type_id: 179, value: 45 },
              { type_id: 187, value: 80 },
            ],
          },
        ],
      },
    );

    const result = await getPrompt("team_overview", { team_id: "14" });
    const text = result.messages[0].content.text;

    expect(result.messages[0].role).toBe("user");
    expect(result.description).toContain("Arsenal");
    expect(text).toContain("Do not invent facts");
    expect(text).toContain("Team: Arsenal");
    expect(text).toContain("Emirates Stadium");
    expect(text).toContain("Arsenal vs Chelsea");
    expect(text).toContain("League Standing");
    expect(text).toContain("Pts:80");
  });

  it("league_overview returns entity, standings, and matches in a user message", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-08T10:00:00"));

    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      let data: unknown;

      if (path.includes("/standings/live/leagues/")) {
        data = [
          {
            position: 1,
            points: 80,
            participant: { id: 53, name: "Celtic" },
            details: [
              { type_id: 129, value: 32 },
              { type_id: 130, value: 26 },
              { type_id: 131, value: 2 },
              { type_id: 132, value: 4 },
              { type_id: 179, value: 45 },
              { type_id: 187, value: 80 },
            ],
          },
        ];
      } else if (path.includes("/fixtures/between/")) {
        data = [
          {
            id: 2001,
            starting_at: "2026-04-10 16:00:00",
            state_id: 1,
            league: { id: 501, name: "Premiership" },
            participants: [
              { id: 53, name: "Celtic", meta: { location: "home" } },
              { id: 62, name: "Rangers", meta: { location: "away" } },
            ],
          },
        ];
      } else {
        data = { id: 501, name: "Premiership", country: { name: "Scotland" } };
      }

      return {
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data }),
        text: () => Promise.resolve(JSON.stringify({ data })),
      };
    });

    const result = await getPrompt("league_overview", { league_id: "501" });
    const text = result.messages[0].content.text;

    expect(result.messages[0].role).toBe("user");
    expect(result.description).toContain("Premiership");
    expect(text).toContain("Do not invent facts");
    expect(text).toContain("League: Premiership");
    expect(text).toContain("Scotland");
    expect(text).toContain("1. Celtic");
    expect(text).toContain("Pts:80");
    expect(text).toContain("Celtic vs Rangers");
  });

  it("rejects unknown prompt names", async () => {
    await expect(getPrompt("nonexistent", {})).rejects.toThrow("Unknown prompt");
  });

  it("validates prompt arguments", async () => {
    await expect(getPrompt("match_preview", { fixture_id: "abc" })).rejects.toThrow(
      "must be a positive integer",
    );
  });
});
