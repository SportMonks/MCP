# Observability and Debugging

This server writes one structured line to stderr and to a local log file for every tool call. Use it to find slow calls, failed calls, and the upstream error type behind a failure.

## Log Locations

| Target | Default path | Override |
| --- | --- | --- |
| Local log file | `<os.tmpdir()>/sportmonks-football-mcp.log` | `SPORTMONKS_LOG_FILE=/absolute/path/to/file.log` |
| stderr | Captured by the MCP client (e.g. Claude Desktop, Claude Code) | — |

Resolved default paths:
- Windows: `%TEMP%\sportmonks-football-mcp.log` (typically `C:\Users\<you>\AppData\Local\Temp\sportmonks-football-mcp.log`)
- macOS: `/var/folders/.../T/sportmonks-football-mcp.log`
- Linux: `/tmp/sportmonks-football-mcp.log`

To disable file logging, set `SPORTMONKS_LOG_FILE=off` (or `none`, or an empty string). stderr logging stays on.

## Log Format

One JSON object per line (JSONL). Each entry records a single `tools/call` request.

```json
{"ts":"2026-04-19T13:42:11.204Z","tool":"get_team","args":{"id":14},"duration_ms":187,"outcome":"ok"}
{"ts":"2026-04-19T13:42:15.911Z","tool":"get_standings","args":{"id":501},"duration_ms":612,"outcome":"ok"}
{"ts":"2026-04-19T13:42:20.003Z","tool":"get_match_preview","args":{"id":99999999},"duration_ms":298,"outcome":"error","error_kind":"not_found"}
```

| Field | Meaning |
| --- | --- |
| `ts` | ISO 8601 timestamp when the call completed |
| `tool` | Tool name (e.g. `get_player`, `get_matches`) |
| `args` | Arguments passed to the tool |
| `duration_ms` | End-to-end duration in milliseconds, including validation, upstream HTTP, and response formatting |
| `outcome` | `ok` or `error` |
| `error_kind` | Only present when `outcome` is `error`; one of the error types below |

## Error Types

| `error_kind` | Cause | First thing to check |
| --- | --- | --- |
| `validation_error` | Tool was called with invalid inputs (bad id, bad enum, etc.) | The `args` field in the log line shows what was sent |
| `authentication_error` | Missing token, invalid token, or the token does not cover the requested endpoint/subscription tier | Verify `SPORTMONKS_API_TOKEN` and check the subscription in MySportmonks |
| `not_found` | Sportmonks does not have the requested id | Confirm the id with the `search` tool; check subscription access |
| `rate_limit_error` | Sportmonks rate limit hit | Wait and retry; avoid rapid bursts |
| `upstream_error` | Sportmonks returned a non-2xx outside the handled statuses, or a request timed out (`>20s`) | Check Sportmonks status; inspect `details` in the error response |
| `tool_error` | Unknown tool name, or an unexpected exception not classified above | Call `tools/list` to confirm the tool name |

The full `how_to_fix` guidance is included in the JSON error response returned to the MCP client, not in the log line.

## Common Debugging Flows

### "A tool is slow"

```bash
# macOS / Linux
tail -f /tmp/sportmonks-football-mcp.log | jq 'select(.duration_ms > 1000)'

# Windows PowerShell
Get-Content -Wait $env:TEMP\sportmonks-football-mcp.log | Where-Object { $_ -match '"duration_ms":[0-9]{4,}' }
```

Typical durations on a healthy connection:
- Simple entity lookups (`get_team`, `get_league`): 100-400 ms
- List endpoints (`get_matches`, `get_standings`): 300-900 ms
- `get_match_preview`: 500-1500 ms (two upstream calls)
- `get_fixture_details` with all includes: 400-1200 ms

Calls above ~2 s usually mean Sportmonks is slow or the payload is large. Calls above 20 s time out with `upstream_error`.

### "A tool keeps failing"

1. Find the most recent error entries in the log and note `error_kind`.
2. Match `error_kind` against the table above.
3. If it is `authentication_error` on an endpoint you expect to access, check the subscription page in MySportmonks for that data surface.
4. If it is `upstream_error`, look at the tool response `details` field — it contains the raw Sportmonks response body.

### "Nothing is being logged"

1. Confirm `SPORTMONKS_LOG_FILE` is not set to `off`, `none`, or empty.
2. Confirm the process has write access to the log path (tmpdir always does; custom paths may not).
3. Startup messages (`Sportmonks Football MCP Server running on stdio`) go only to stderr. Tool call lines go to both stderr and the file. If you see startup in Claude's logs but no tool call lines, the server is running but no tool has been invoked yet.

## Tool → Upstream Endpoint Map

When `error_kind` is `upstream_error` or `not_found`, use this to know which Sportmonks endpoint to cross-check.

| Tool | Endpoint(s) |
| --- | --- |
| `search` | `/football/players/search/{q}`, `/football/teams/search/{q}`, `/football/leagues/search/{q}`, `/football/coaches/search/{q}`, `/football/referees/search/{q}`, `/football/venues/search/{q}` (whichever the `type` selects; all six for `type=all`) |
| `get_player` | `/football/players/{id}?include=position;nationality;teams.team` + `/football/teams/{team_id}` |
| `get_team` | `/football/teams/{id}?include=venue;country;coaches.coach` (the active coach relation supplies the `coach` field) |
| `get_league` | `/football/leagues/{id}?include=country;currentseason` |
| `get_coach` | `/football/coaches/{id}?include=nationality;teams.team` (the active team relation supplies `current_team`) |
| `get_referee` | `/football/referees/{id}?include=nationality;country` (nationality falls back to country; referees have no team) |
| `get_venue` | `/football/venues/{id}?include=country;city` (full record: capacity, surface, address, coordinates from latitude/longitude) |
| `get_squad` | `/football/squads/teams/{team_id}` or `/football/squads/seasons/{season_id}/teams/{team_id}` |
| `get_matches` (upcoming/historic, team) | `/football/fixtures/between/{start}/{end}/{team_id}` |
| `get_matches` (upcoming/historic, league) | `/football/fixtures/between/{start}/{end}` + `fixtureLeagues:{id}` filter |
| `get_matches` (live) | `/football/livescores/inplay` |
| `get_match_preview` | `/football/fixtures/{id}` + `/football/fixtures/head-to-head/{a}/{b}` |
| `get_fixture_details` | `/football/fixtures/{id}` (with `include=predictions`, the whole request requires the predictions add-on; a missing add-on surfaces as `authentication_error`. The `xg` include maps to the `xGFixture` relation; the `referees` include maps to `referees.referee`; the `tv_stations` include maps to `tvStations.tvStation;tvStations.country` — pivot rows are one per station per broadcast country, grouped MCP-side by country name with per-country name dedupe) |
| `get_standings` | `/football/standings/live/leagues/{id}` first (`include=participant;details;group;round`); on empty/404, falls back to `/football/leagues/{id}?include=currentseason` then `/football/standings/seasons/{current_season_id}` (same includes). group/round surfaced per row; group-stage rows sorted by group then position |
| `get_historic_seasons` | `/football/leagues/{id}?include=seasons` |
| `get_topscorers` | `/football/topscorers/seasons/{id}` |
| `get_odds` (prematch) | `/football/odds/pre-match/fixtures/{fixture_id}` + optional `markets:{id};bookmakers:{id}` filters; on empty data, `/football/fixtures/{fixture_id}?select=id,has_odds,has_premium_odds` distinguishes unknown fixtures (`not_found`) and sets `meta.empty_reason` from the has_odds flags. Cap is trimmed to whole market+bookmaker blocks |
| `get_odds` (premium) | `/football/odds/premium/fixtures/{fixture_id}` (requires the premium odds subscription; 403 surfaces as `authentication_error`; premium coverage is time-limited so past fixtures return empty with `meta.empty_reason`) + the same empty-data fixture probe |
| `get_season_stats` (player) | `/football/statistics/seasons/players/{entity_id}` + `playerstatisticSeasons:{season_id}` filter; on empty data, `/football/players/{entity_id}` to distinguish "no stats" from "unknown player" |
| `get_season_stats` (team) | `/football/statistics/seasons/teams/{entity_id}` + `teamstatisticSeasons:{season_id}` filter; on empty data, `/football/teams/{entity_id}` |
| `get_fixture_lineup_stats` | `/football/fixtures/{fixture_id}?include=lineups.details;participants` + `lineupdetailTypes:{type_ids}` filter (resolved from the requested stat names; the details include is skipped when no name resolves) |
| `get_pressure_index` | `/football/fixtures/{fixture_id}?include=pressure;participants` (one request; team names resolved from participants. summary/timeline shaping is done in-process, not upstream) |
| `get_transfers` (confirmed) | `/football/transfers/between/{today-14d}/{today+7d}` for timeframe=latest (the `/latest` feed is updated_at-ordered and floods with backfills), `/football/transfers/teams/{id}` / `players/{id}` for scoped (per_page 50, deduped by id — upstream pagination on these repeats rows and never ends), or `/football/transfers/between/{start}/{end}`; `include=player;fromteam;toteam`; all results re-sorted newest-dated first MCP-side and capped at 25 |
| `get_transfers` (rumour) | `/football/transfer-rumours?order=desc` for latest (the base feed default-sorts id ascending = oldest first), `/football/transfer-rumours/teams/{id}` / `players/{id}` for scoped; date_range is REJECTED for rumours (the rumour between endpoint matches on update time, not rumour date). Requires the rumours add-on; a missing add-on surfaces as `authentication_error` |
| `get_fixture_news` | `/football/fixtures/{fixture_id}?include=prematchnews.lines` and/or `postmatchnews.lines` (by timing); article lines sorted by id and joined into one body in-process |
| `get_match_facts` | `/football/match-facts/{fixture_id}` — ALL pages fetched (per_page 50; ~15 requests for a rich fixture), then filtered MCP-side by basis/category/natural_language with scope preference league_matches → all_matches fallback (cup/international fixtures only sentence their h2h facts at all_matches scope; `meta.scope` reports which was served); requires the Match Facts add-on (403 → `authentication_error`); on zero facts, `/football/fixtures/{fixture_id}` distinguishes no-coverage from an unknown fixture |
| `get_rivals` | `/football/rivals/teams/{team_id}?include=rival` (the `rival` include nests the rival team so names/short_codes resolve; the `team` include would nest the queried team itself, not the rival). Coverage is partial — a real team with no rival data returns an empty list; on empty, `/football/teams/{team_id}` probes existence so unknown team ids return `not_found` |
| `get_commentaries` | `/football/commentaries/fixtures/{fixture_id}` — all lines returned in one response (the endpoint ignores page/per_page), then filtered MCP-side to `is_important` (goals + cards) and sorted by `order`. On zero commentary, `/football/fixtures/{fixture_id}` distinguishes no-coverage (empty list) from an unknown fixture (`not_found`) — the commentary endpoint returns 200 + `data:[]` for unknown ids |
| `get_totw` | `/football/team-of-the-week/leagues/{league_id}/latest?include=player;team;round` — 11 rows returned unordered, sorted MCP-side by `formation_position`; formation/round (repeated per row) lifted to the top level; `position` resolved from the player's `position_id` via the types cache (24 GK / 25 Def / 26 Mid / 27 Attacker). Requires the Team of the Week add-on; on empty, `/football/leagues/{league_id}` probes existence — a real uncovered/round-less league returns an empty result, an unknown league id returns `not_found` |

Plus startup-only:
- `/core/types` — fully walked once at startup for the shared type mapping
- `/football/states` — fully walked once at startup for the shared state mapping

Multi-page walks (`get_match_facts`, and the two startup fetches above) follow the API's **cursor** when the response provides a `next_cursor` (more stable under concurrent inserts, no COUNT overhead, flat deep-page cost), and fall back to offset paging (`page`/`per_page`) when it doesn't. In a debug URL trace this shows as a first request with `page=1&per_page=50` followed by `cursor=…`-only requests (the API rejects `per_page` alongside `cursor`).

## Reproducing a Tool Call Locally

```bash
# Launch the server with a clean log path
SPORTMONKS_API_TOKEN="your-token" \
SPORTMONKS_LOG_FILE="$(pwd)/mcp-debug.log" \
node dist/index.js
```

Then send a `tools/call` from your MCP client and inspect `mcp-debug.log`.

## Environment Variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `SPORTMONKS_API_TOKEN` | Yes | — | Sportmonks API token |
| `SPORTMONKS_LOG_FILE` | No | `<os.tmpdir()>/sportmonks-football-mcp.log` | Absolute path for the local log file. Set to `off`, `none`, or empty to disable file logging |
| `SPORTMONKS_DEBUG_URLS` | No | `off` | Set to `1`, `true`, `yes`, or `on` to log every outbound Sportmonks URL to stderr (with `api_token` redacted). Useful for confirming which endpoint actually served a response (e.g. live vs. season fallback in `get_standings`) |
