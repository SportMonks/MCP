import { paths, version, type Route } from "./reference-index.js";
import { SportmonksToolError } from "./tool.js";
import { requireDateString } from "./validation.js";

export const referenceUri = "sportmonks://reference";
export const referenceResource = {
  uri: referenceUri,
  name: "Offline Football API reference",
  description: "Published GET paths and a local query checker. Read this first for syntax and limitations.",
  mimeType: "application/json",
};
export const referenceTemplate = {
  uriTemplate: referenceUri + "/{+path}{?parameters,includes,filters}",
  name: "Check a Football API query offline",
  description: "Supply a path such as football/fixtures/123 and lists of names only. Omit URLs, headers, credentials and values.",
  mimeType: "application/json",
};

const pathNames = Object.keys(paths);
const limits = "Checks names in a published snapshot. It cannot verify current server behavior, parameter values, nested relations, permissions or data availability.";
const syntax = "Checker lists accept commas or semicolons. In an API request use include=a;b.c&filters=name:1,2;other:3. The populate filter disables includes on most routes.";
const sample = referenceUri + "/football/fixtures/123?parameters=include&includes=scores,xGFixture&filters=fixtureStates";

function invalid(): never {
  throw new SportmonksToolError("validation_error", "Invalid offline reference request.",
    "Read sportmonks://reference. Use only a GET path and lists of names. Never pass URLs, headers, tokens or query values.");
}

function parse(uri: string) {
  if (!uri.startsWith(referenceUri + "/") || uri.length > 2000) invalid();
  const raw = uri.slice(referenceUri.length);
  if (/[#\\\s]|%(?!7B|7D|2C|3B)/i.test(raw)) invalid();
  const [supplied, query, extra] = decodeURIComponent(raw).split("?");
  const path = supplied.replace(/^\/\//, "/").replace(/^\/v3\//, "/");
  if (extra !== undefined || !/^\/[\w,{}-]+(?:\/[\w,{}-]+)*$/.test(path)) invalid();
  const checks: Record<"parameters" | "includes" | "filters", string[]> = { parameters: [], includes: [], filters: [] };
  if (query !== undefined) {
    for (const pair of query.split("&")) {
      const [key, value, extra] = pair.split("=");
      if ((key !== "includes" && key !== "filters" && key !== "parameters") ||
          !value || extra !== undefined || checks[key].length) invalid();
      const names = value.split(/[,;]/);
      if (names.length > 50) invalid();
      for (const name of names) {
        const parts = name.split(".");
        if (key !== "includes" && parts.length !== 1) invalid();
        if (parts.some(part => !/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(part) ||
          /token|secret|password|api_?key|auth|bearer|cookie|headers?|^https?$/i.test(part))) invalid();
      }
      checks[key] = names;
    }
  }
  return { path, checks };
}

// Match constants before placeholders (e.g. /fixtures/latest). Free text such as
// search terms must use the documented placeholder so it cannot carry private data.
function matchPath(path: string) {
  if (Object.hasOwn(paths, path)) return path;
  const segments = path.split("/");
  return pathNames.find(candidate => {
    const pattern = candidate.split("/");
    return segments.length === pattern.length && pattern.every((part, i) => {
      const value = segments[i];
      if (value === part) return true;
      if (!part.startsWith("{")) return false;
      if (part === "{name}") return false;
      if (part === "{participant}") return value === "teams" || value === "players";
      if (/^\{(startDate|endDate|date)\}$/.test(part)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        return requireDateString(value, "date") === value;
      }
      const ids = part === "{fixtureIds}" ? value.split(",") : [value];
      return ids.every(id => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)));
    });
  });
}

function check(route: Route, key: "parameters" | "includes" | "filters", name: string) {
  const [root, ...nested] = name.split(".");
  if (key === "parameters" && version.catalogue === "published-rollback" &&
      ["timezone", "cursor", "sortBy"].includes(root)) return "unverified";
  // API3 normalizes include/filter tokens, but query parameter keys are case-sensitive.
  const listed = key === "parameters" ? route.parameters.includes(root)
    : route[key].some(item => item.toLowerCase() === root.toLowerCase());
  if (!listed) {
    // Dynamic filter metadata is illustrative. API3 builds these names from the
    // model and scope, and older snapshots omit some supported static filters.
    if (key === "filters" && route.parameters.includes("filters") &&
        (route.partialFilters || /(?:types|states|countries|seasons|leagues|groups|stages|ids|players|^transferRumourStatus)$/i.test(root))) {
      return "unverified";
    }
    return "not_listed";
  }
  if (nested.length > 0) {
    if (route.depth && nested.length + 1 > route.depth) return "above_documented_depth";
    return "root_only";
  }
  return "listed";
}

// API3 explicitly allows includes while populating these premium-odds feeds.
const populateWithIncludes = new Set([
  "/football/odds/premium/history",
  "/football/odds/premium/history/updated/between/{from}/{to}",
  "/football/odds/premium/updated/between/{from}/{to}",
]);

export function readReference(uri: string) {
  if (uri === referenceUri) {
    return {
      version, limits, syntax, paths: pathNames, example: sample,
      usage: "Append a path, using IDs, dates or the documented placeholders. Optionally add parameters, includes and filters as comma-separated names. Check results follow the input order. Use {name} for searches.",
    };
  }
  const { path, checks } = parse(uri);
  const template = matchPath(path);
  if (!template && path.includes("/search/")) {
    throw new SportmonksToolError("validation_error", "Use the {name} placeholder for search paths.",
      "Do not enter private search terms in a reference URI.");
  }
  if (!template) {
    throw new SportmonksToolError("not_found", "Path is absent from the bundled reference.",
      "Check the path templates in sportmonks://reference. The published snapshot may predate a newer endpoint.");
  }
  const route = paths[template];
  const exampleInclude = route.includes.includes("scores") ? "scores" : route.includes[0];
  return {
    version, method: "GET", path: template,
    documented: route,
    checks: {
      parameters: checks.parameters.map(name => check(route, "parameters", name)),
      includes: checks.includes.map(name => check(route, "includes", name)),
      filters: checks.filters.map(name => check(route, "filters", name)),
    },
    example: "GET /v3" + template + (exampleInclude ? "?include=" + exampleInclude : ""),
    syntax,
    ...(!populateWithIncludes.has(template) && route.filters.includes("populate") &&
        checks.filters.some(name => name.toLowerCase() === "populate") &&
        (checks.includes.length || checks.parameters.includes("include")) &&
        { conflict: "Remove populate or remove the includes." }),
    limits, next_step: "Use documented spelling. Start with one include. For missing data check account access and fixture state separately.",
  };
}
