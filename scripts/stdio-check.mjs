// Run via npm after building. Test the actual tarball with an MCP client and no live services.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import ts from "typescript";

const modules = resolve("node_modules");
const work = mkdtempSync(join(modules, ".mcp-stdio-"));
const preload = new URL("./stdio-fixtures.mjs", import.meta.url).href;

function packedEntry() {
  // Even under an outer dry run this local-only pack must produce a disposable archive.
  const packed = execFileSync(process.execPath, [
    process.env.npm_execpath, "pack", "--json", "--ignore-scripts", "--dry-run=false", "--pack-destination", work,
  ], { encoding: "utf8" });
  const [pkg] = JSON.parse(packed);
  assert.equal(pkg.name, "@sportmonks/football-mcp-server");
  for (const file of pkg.files) {
    assert.match(file.path, /^(dist\/[\w-]+(?:\.d\.ts|\.js)|README\.md|OBSERVABILITY\.md|LICENSE|package\.json)$/);
    assert.doesNotMatch(file.path, /test|fixture|\.env|\.log/);
  }
  execFileSync("tar", ["-xzf", pkg.filename], { cwd: work });
  const root = join(work, "package");
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  // The smoke process can see the checkout's node_modules. Catch accidental
  // dev-only imports, transitive dependencies and stale build outputs explicitly.
  for (const { path } of pkg.files.filter(file => file.path.startsWith("dist/"))) {
    const source = path.replace(/^dist\//, "src/").replace(/(?:\.d\.ts|\.js)$/, ".ts");
    assert.ok(existsSync(source), "Orphaned build output " + path);
    if (!path.endsWith(".js")) continue;
    const code = readFileSync(join(root, path), "utf8");
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
      if (isBuiltin(fileName) || fileName.startsWith(".")) continue;
      const dep = fileName.split("/").slice(0, fileName.startsWith("@") ? 2 : 1).join("/");
      assert.ok(Object.hasOwn(manifest.dependencies ?? {}, dep), "Missing runtime dependency " + dep);
    }
  }
  const entry = join(root, manifest.bin["sportmonks-football-mcp-server"]);
  assert.match(readFileSync(entry, "utf8"), /^#!\/usr\/bin\/env node/);
  console.log("Packed", manifest.name, manifest.version, "with", pkg.files.length, "files");
  return { entry, version: manifest.version };
}

async function check({ entry, version }, mode) {
  const hasToken = mode !== "offline";
  const log = join(work, mode + ".log");
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["--import", preload, entry], stderr: "pipe",
    env: {
      SPORTMONKS_API_TOKEN: hasToken ? "synthetic-private-football" : "",
      SPORTMONKS_LOG_FILE: log, SPORTMONKS_DEBUG_URLS: "1",
    },
  });
  let stderr = "";
  transport.stderr.on("data", chunk => { stderr += chunk; });
  const client = new Client({ name: "football-package-check", version: "1.0.0" });
  const protocolErrors = [];
  client.onerror = error => protocolErrors.push(error);
  let calls = 0;
  async function call(name, args, error) {
    calls++;
    const reply = await client.callTool({ name, arguments: args });
    assert.doesNotMatch(JSON.stringify(reply), /synthetic-private/);
    const result = JSON.parse(reply.content[0].text);
    if (error) {
      assert.equal(reply.isError, true);
      assert.equal(result.error.type, error);
    } else {
      assert.ok(!reply.isError, JSON.stringify(result));
    }
    return result;
  }

  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.version, version);
    assert.match(client.getInstructions(), /read-only/i);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 25);
    assert.equal(new Set(tools.map(t => t.name)).size, tools.length);
    assert.ok(tools.every(tool => tool.annotations?.readOnlyHint === true));
    const docs = (await client.readResource({ uri: "sportmonks://documentation" })).contents[0].text;
    assert.ok(tools.every(tool => docs.includes(tool.name)));
    const starter = tools.find(t => t.name === "get_app_starter");
    assert.equal(starter.inputSchema.additionalProperties, false);
    assert.deepEqual(Object.keys(starter.inputSchema.properties).sort(),
      ["interest", "league_ids", "mode", "season_id", "team_id"]);
    const { resources } = await client.listResources();
    assert.ok(resources.some(r => r.uri === "sportmonks://openapi"));
    assert.ok(resources.some(r => r.uri === "sportmonks://reference"));
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.match(resourceTemplates[0].uriTemplate, /^sportmonks:\/\/reference/);
    const index = JSON.parse((await client.readResource({ uri: "sportmonks://reference" })).contents[0].text);
    const ref = JSON.parse((await client.readResource({ uri: index.example })).contents[0].text);
    assert.equal(ref.path, "/football/fixtures/{fixtureId}");
    assert.deepEqual(ref.checks.includes, ["listed", "listed"]);
    await assert.rejects(client.readResource({ uri: "sportmonks://reference/football/fixtures/12?api_token=synthetic-private-arg" }),
      error => /Invalid offline reference/.test(error.message) && !error.message.includes("synthetic-private"));

    await call("get_app_starter", { use_saved: true }, "validation_error");
    await call("get_app_starter", { check_access: true }, "validation_error");
    const explicit = await call("get_app_starter", { team_id: 44, interest: "xg" });
    assert.match(explicit.prompt, /EXPECTED_GOALS/);
    const leagues = await call("get_app_starter", { league_ids: [8], interest: "livescores" });
    assert.match(leagues.prompt, /fixtureLeagues:8/);
    assert.doesNotMatch(leagues.prompt, /pinned|undefined/);
    await call("get_app_starter", { token: "synthetic-private-arg" }, "validation_error");
    await call("synthetic-private-unknown", { team_id: 44 }, "tool_error");
    await call("get_matches", { type: "team", id: 0 }, "validation_error");
    assert.doesNotMatch(stderr, /FOOTBALL_READ/);
    if (hasToken) {
      const results = await call("get_matches", { id: 14, type: "team", timeframe: "finished", limit: 5 });
      assert.equal(results.data.length, 5);
      assert.deepEqual(results.data[0].scores, { home: 0, away: 1 });
      await call("get_team", { id: 44 }, "upstream_error");
      await call("search", { type: "team", query: "synthetic-private-search" }, "upstream_error");
    } else {
      await call("get_team", { id: 44 }, "authentication_error");
    }
    assert.equal((await call("get_app_starter", {})).status, "needs_input");
    console.log("Passed", mode, "with", tools.length, "tools.");
  } finally {
    await client.close();
  }

  const file = readFileSync(log, "utf8");
  assert.deepEqual(protocolErrors, [], "Unexpected output on the MCP protocol stream");
  assert.equal((stderr.match(/FOOTBALL_READ/g) ?? []).length, hasToken ? 3 : 0);
  assert.doesNotMatch(stderr + file, /synthetic-private|use_saved|check_access/);
  const records = file.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(records.length, calls);
  for (const row of records) assert.deepEqual(row.args, {});
}

try {
  const packed = packedEntry();
  for (const mode of ["offline", "football"]) await check(packed, mode);
} finally {
  if (dirname(work) === modules) rmSync(work, { recursive: true, force: true });
}
