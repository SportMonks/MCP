// Offline compatibility check. This script never serves a draft or changes the release gate.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

if (process.argv.length !== 3) throw new Error("Usage: npm run check:openapi -- path/to/openapi_spec.json");
const raw = readFileSync(process.argv[2]);
const spec = JSON.parse(raw);
process.env.VITEST = "1";
process.env.SPORTMONKS_LOG_FILE = "off";
process.env.SPORTMONKS_API_TOKEN = "offline-test-only";
const { catalogueFingerprint, readResource, toolMap } = await import("../dist/index.js");
const { CURRENT_CATALOGUE } = await import("../dist/openapi-operations.js");
assert.equal(catalogueFingerprint(spec.paths, spec.components), CURRENT_CATALOGUE, "Unreviewed Football API structure");
assert.equal(spec.components.securitySchemes.ApiKeyHeaderAuth.name, "Authorization");
assert.equal(spec.components.securitySchemes.ApiKeyHeaderAuth.in, "header");

globalThis.fetch = async input => {
  assert.equal(String(input), "https://static.sportmonks.com/openapi_spec.json");
  return Response.json(spec);
};
const provenance = spec.info["x-provenance"];
if (provenance?.vendorable === false) {
  await assert.rejects(readResource("sportmonks://openapi"), {
    kind: "upstream_error", message: /missing the Football API contract/,
  });
  console.log("The production OpenAPI reader rejected the local draft as required.");
} else {
  await readResource("sportmonks://openapi");
  console.log("The supplied document passed the production OpenAPI reader.");
}

const tool = toolMap.get("get_app_starter");
const interests = tool.inputSchema.properties.interest.enum;
let prompts = 0;
for (const interest of interests) {
  for (const mode of ["create", "extend"]) {
    for (const team_id of interest === "livescores" ? [44, undefined] : [44]) {
      await checkPrompt({ interest, mode, team_id });
      prompts++;
    }
  }
}

async function checkPrompt(args) {
  const { interest } = args;
  if (interest === "livescores") args.league_ids = [8, 9];
  if (["statistics", "standings"].includes(interest)) args.season_id = 700;
  const { prompt, status } = JSON.parse((await tool.handler(args)).content[0].text);
  assert.equal(status, "ready", interest);
  assert.ok(prompt.includes("base: " + spec.servers[0].url + "/football"));
  const path = prompt.match(/^GET (\/\S+)$/m)?.[1];
  assert.ok(path, interest);
  const route = "/football" + path
    .replace("/between/start-date/end-date/44", "/between/{startDate}/{endDate}/{teamId}")
    .replace("/seasons/700", "/seasons/{seasonId}");
  const operation = spec.paths[route]?.get;
  assert.ok(operation, "Missing GET " + route);
  const query = new URLSearchParams(prompt.match(/^\s*[?&]\S+$/gm)?.map(line => line.trim()).join(""));
  assert.ok(query.has("include"), interest);
  for (const [key, values] of query) {
    const parameter = operation.parameters.find(p => p.in === "query" && p.name === key);
    assert.ok(parameter, route + " does not accept " + key);
    const list = key === "include" ? "Allowed values: " : "Available filter names: ";
    const allowed = parameter.description.split(list)[1]?.split(/\.(?: |$)/)[0].split(", ");
    for (const value of values.split(";")) {
      // The public contract lists root relations. Nested fields need their own data checks.
      const root = value.split(/[.:]/)[0];
      assert.ok(allowed?.includes(root), route + " does not list " + key + " " + root);
    }
  }
  console.log(interest, args.mode, args.team_id ? "team" : "leagues only", "GET", route);
}
console.log(interests.length, "recipes and", prompts, "prompts checked against", Object.keys(spec.paths).length, "paths.");
console.log("SHA-256", createHash("sha256").update(raw).digest("hex"));
