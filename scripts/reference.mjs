// Offline generator. Read only a reviewed, redistributable Football catalogue.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const [, , source, option] = process.argv;
if (!source || (option && option !== "--write") || process.argv.length > 4) {
  throw new Error("Usage: node scripts/reference.mjs <approved-spec.json> [--write]");
}
process.env.VITEST = "1";
const { hasFootballContract, catalogueFingerprint } = await import("../dist/index.js");
const { PREVIOUS_CATALOGUE } = await import("../dist/openapi-operations.js");
const raw = readFileSync(source);
const spec = JSON.parse(raw);
assert.ok(hasFootballContract(spec), "Unapproved or incomplete OpenAPI catalogue. No reference was written.");
const fingerprint = catalogueFingerprint(spec.paths, spec.components);
const sha256 = createHash("sha256").update(raw).digest("hex");
// Check the exact source as well. Text can change without changing the contract hash.
assert.equal(sha256, "c9d56fb26b94d904fe8b7206f641c39a8299bb02427cf67f933734d63d7b7b4f",
  "Review the new source, limitations and examples before changing the pinned SHA-256.");
const paths = {};
const names = values => [...new Set(values)].sort();
const identifier = /^[A-Za-z][A-Za-z0-9_]*$/;
const roots = name => name.split(".")[0];
// These legacy labels do not resolve in API3's static or dynamic filters.
const unverified = new Set(["isdeleted", "regioncities", "countryregions", "cityregions", "roundrounds"]);
for (const path of Object.keys(spec.paths).sort()) {
  const operation = spec.paths[path].get;
  const query = operation.parameters.filter(p => p.in === "query");
  const include = query.find(p => p.name === "include");
  const filters = query.find(p => p.name === "filters");
  // The legacy dynamic filter entries do not all carry a name. The reviewed
  // description contains the public parameter names, including case.
  const listed = filters?.description.match(/Available filter names: ([^.]+)\./)?.[1].split(", ") ?? [];
  if (query.some(p => p["x-populate-description"]?.includes("filters=populate"))) listed.push("populate");
  const includes = names([...(include?.["x-includes"] ?? []),
    ...Object.values(include?.["x-include-aliases"] ?? {}).flat()].map(roots).filter(name => name !== "none"));
  const parameters = names(query.map(p => p.name));
  const validFilters = names(listed.filter(name => identifier.test(name) && !unverified.has(name.toLowerCase())));
  assert.ok([...includes, ...parameters, ...validFilters].every(name => identifier.test(name)));
  const entry = {
    parameters, includes, filters: validFilters,
    ...(filters && (!filters["x-filters"] || !listed.length || listed.length !== validFilters.length) && { partialFilters: true }),
    ...(include?.["x-include-depth-max"] && { depth: include["x-include-depth-max"] }),
  };
  paths[path] = entry;
}
const version = {
  api: spec.info.version, paths: Object.keys(paths).length, sha256,
  catalogue: fingerprint === PREVIOUS_CATALOGUE ? "published-rollback" : "current",
};
const result = [
  "// Generated from the approved public catalogue by scripts/reference.mjs.",
  "// Only path templates and query names. No descriptions, account data or example responses.",
  "export const version = " + JSON.stringify(version) + ";",
  "export interface Route { parameters: string[]; includes: string[]; filters: string[]; partialFilters?: boolean; depth?: number }",
  "export const paths: Record<string, Route> = {",
  ...Object.entries(paths).map(([path, entry]) => "  " + JSON.stringify(path) + ": " + JSON.stringify(entry) + ","),
  "};", "",
].join("\n");
const destination = new URL("../src/reference-index.ts", import.meta.url);
if (option === "--write") writeFileSync(destination, result);
else assert.ok(readFileSync(destination, "utf8").replaceAll("\r\n", "\n") === result, "The offline reference has drifted.");
console.log(version.paths, "GET paths", option ? "generated" : "verified", version.sha256);
