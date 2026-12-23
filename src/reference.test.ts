import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readResource } from "./index.js";
import { createHash } from "node:crypto";
import { UriTemplate } from "@modelcontextprotocol/sdk/shared/uriTemplate.js";
import { referenceUri, referenceTemplate, readReference } from "./reference.js";
import { paths, version } from "./reference-index.js";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock.mockReset());
  vi.stubEnv("SPORTMONKS_API_TOKEN", undefined);
});
afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function lookup(request: string) {
  const result = await readResource(referenceUri + request);
  return JSON.parse(result.contents[0].text);
}

it("resolves every documented GET path offline including encoded placeholders", async () => {
  const index = await lookup("");
  expect(index.version).toMatchObject({ api: "3.0.0", paths: 170, catalogue: "published-rollback" });
  expect(index.version.sha256).toBe("c9d56fb26b94d904fe8b7206f641c39a8299bb02427cf67f933734d63d7b7b4f");
  expect(index.paths).toEqual(Object.keys(paths));
  expect(index.paths).toHaveLength(version.paths);
  expect(createHash("sha256").update(JSON.stringify(paths)).digest("hex")).toBe("991ee53af37c16ea81656e43042a021fef92e1370af04c44aa4591f696e1d973");
  for (const path of index.paths) {
    const resource = await lookup(path.replaceAll("{", "%7B").replaceAll("}", "%7D"));
    expect(resource.path).toBe(path);
    expect(resource.example).toContain("GET /v3" + path);
    expect(resource.example).not.toContain("include=none");
    expect(resource.syntax).toContain("include=a;b.c&filters=name:1,2;other:3");
    expect(JSON.stringify(resource)).not.toMatch(/api_token|authorization|subscription|trial_ends|https?:\/\//i);
  }
  expect(readReference(index.example)).toMatchObject({ checks: { includes: ["listed", "listed"] } });
});

it("checks names against the selected operation, gives safe examples and marks the limits of this snapshot", async () => {
  const r = await lookup("/football/fixtures/123?parameters=include,timezone,paging&includes=xGFixture,score,matchFacts,events.type,events.a.b.c&filters=fixtureStates,invalid");
  expect(r.path).toBe("/football/fixtures/{fixtureId}");
  expect(r.checks).toEqual({
    parameters: ["listed", "unverified", "not_listed"],
    includes: ["listed", "not_listed", "listed", "root_only", "above_documented_depth"],
    filters: ["listed", "not_listed"],
  });
  expect(r.example).toBe("GET /v3/football/fixtures/{fixtureId}?include=scores");
  expect(r.limits).toContain("permissions");
  expect(r.documented.includes).toContain("scores");
});

it("does not infer unsupported filters from partial metadata", async () => {
  const r = await lookup("/core/continents?filters=anything");
  expect(r.documented.partialFilters).toBe(true);
  expect(r.checks.filters).toEqual(["unverified"]);
  expect((await lookup("/football/odds/pre-match?filters=deleted")).checks.filters).toEqual(["unverified"]);
});

it("supports ID lists, dates and exact fixed paths", async () => {
  expect((await lookup("/football/fixtures/multi/1%2C2")).path).toBe("/football/fixtures/multi/{fixtureIds}");
  expect((await lookup("/football/fixtures/between/2026-03-20/2026-03-21/14")).path).toContain("{teamId}");
  expect((await lookup("/football/fixtures/latest")).path).toBe("/football/fixtures/latest");
});

it.each([
  "/football/fixtures/123?headers=Authorization", "/football/fixtures/123?includes=foo.authorization",
  "/football/fixtures/123?parameters=api_token", "/football/fixtures/123?includes=https://invalid.example",
  "/football/fixtures/123?parameters=Authorization%3Asynthetic-private",
  "/football/fixtures/123?filters=fixtureStates:5", "/football/fixtures/123?includes=foo&includes=bar",
  "/football/fixtures/123?includes=foo#synthetic-private", "/football/fixtures/123?includes=scores%0d%0a",
  "/football/fixtures/123?parameters=token", "/football/fixtures/123?parameters=apiKey",
  "/football/teams/search/synthetic-private", "/https://example.com/v3/football", "/football/fixtures/123?api_token=synthetic-private",
  "/football/fixtures/123?includes=foo...bar", "/football/fixtures/../my/usage", "/football/fixtures/date/2026-02-29",
])("keeps credentials, headers, raw URLs, values and malformed requests out of offline checks %#", async value => {
  const error = await lookup(value).catch(e => e);
  expect(error).toMatchObject({ kind: "validation_error" });
  expect(String(error)).not.toContain("synthetic-private");
});

it.each(["/football/missing", "/football/fixtures/0",
  "/football/transfer-rumours/config"])("does not invent a path or echo user text %#", async value => {
  const error = await lookup(value).catch(e => e);
  expect(error).toMatchObject({ kind: "not_found" });
  expect(String(error)).not.toContain("synthetic-private");
});

it("accepts string path expansions from the official MCP SDK", () => {
  const template = new UriTemplate(referenceTemplate.uriTemplate);
  for (const path of ["football/fixtures/{fixtureId}", "/football/fixtures/123", "v3/football/fixtures/multi/1,2"]) {
    const uri = template.expand({ path, includes: "scores;xgfixture", filters: "fixtureStates" });
    expect(readReference(uri)).toMatchObject({ checks: { includes: ["listed", "listed"], filters: ["listed"] } });
  }
});

it("checks technical filter names without endorsing obsolete ones and explains populate", async () => {
  const r = await lookup("/football/fixtures?filters=deleted,idAfter,populate&includes=participants;scores");
  expect(r.checks.filters).toEqual(["listed", "listed", "listed"]);
  expect(r.conflict).toContain("Remove populate");
  for (const issue of ["IsDeleted", "regionCities", "countryRegions", "cityREgions", "roundRounds"]) {
    expect(Object.values(paths).every(route => !route.filters.includes(issue))).toBe(true);
  }
  expect((await lookup("/football/livescores/inplay?filters=IsDeleted")).checks.filters).toEqual(["unverified"]);
  expect((await lookup("/football/states")).example).toBe("GET /v3/football/states");
});

it.each([
  ["/football/statistics/seasons/players/1", "playerstatisticSeasons"],
  ["/football/statistics/seasons/teams/1", "teamstatisticSeasons"],
  ["/football/transfer-rumours", "transferRumourStatus"],
])("does not reject unlisted dynamic or newer filters on %s", async (path, name) => {
  expect((await lookup(path + "?filters=" + name)).checks.filters).toEqual(["unverified"]);
});

it.each([
  "/football/odds/premium/history",
  "/football/odds/premium/history/updated/between/100/110",
  "/football/odds/premium/updated/between/100/110",
])("honours the API's populate exception on %s", async path => {
  const r = await lookup(path + "?filters=populate&parameters=include");
  expect(r).not.toHaveProperty("conflict");
});
