// The package check preloads this mock only in the test child.
import assert from "node:assert/strict";

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  const auth = new Headers(init.headers).get("Authorization");
  const marker = "synthetic-private-upstream";
  assert.equal(url.origin, "https://api.sportmonks.com");
  assert.ok(url.pathname.startsWith("/v3/football/"));
  process.stderr.write("FOOTBALL_READ\n");
  assert.equal(auth, "synthetic-private-football");
  assert.equal(init.redirect, "error");
  if (url.pathname.startsWith("/v3/football/fixtures/between/")) {
    assert.equal(url.searchParams.get("filters"), "fixtureStates:5,7,8");
    assert.equal(url.searchParams.get("per_page"), "5");
    const data = Array.from({ length: 5 }, (_, i) => ({
      id: 123 + i, state_id: 5, state: { short_name: "FT" },
      participants: [{ id: 14, meta: { location: "home" } }, { id: 15, meta: { location: "away" } }],
      scores: [0, 1].map(goals => ({ description: "CURRENT", participant_id: 14 + goals, score: { goals } })),
    }));
    return Response.json({ data, pagination: { has_more: false } });
  }
  return Response.json({ message: marker }, { status: 503 });
};
