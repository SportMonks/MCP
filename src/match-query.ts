import { SportmonksToolError, type ToolDefinition } from "./tool.js";
import {
  requireDateString, requireEnumValue, requireNonEmptyString,
  requirePositiveInteger, requirePositiveIntegerWithMaximum, requirePageOffset,
} from "./validation.js";

export const MAX_MATCH_RESULTS = 20;
export const UPCOMING_WINDOW_DAYS = 14;
export const HISTORIC_WINDOW_DAYS = 30;

const date = { type: "string", format: "date" };
const positive = { type: "integer", minimum: 1 };

export const matchInputs: ToolDefinition["inputSchema"] = {
  type: "object",
  properties: {
    id: { ...positive, description: "Team or league ID. Supply type with id." },
    type: { type: "string", enum: ["team", "league"] },
    timeframe: { type: "string", enum: ["live", "historic", "upcoming", "finished"], description: "Default upcoming. Use finished for latest results (100 days), historic for the past 30 days including today, or live alone for all in-play games. Dates override the window." },
    opponent_id: { ...positive, description: "Second team for past head-to-head matches. Use with type=team." },
    date: { ...date, description: "Single day, instead of start_date and end_date." },
    start_date: date, end_date: date,
    timezone: { type: "string", description: "IANA timezone, e.g. Europe/Amsterdam." },
    limit: { ...positive, default: MAX_MATCH_RESULTS, maximum: 50 },
    page: { ...positive, default: 1 },
  },
  required: [],
};

function invalid(message: string, help: string): never {
  throw new SportmonksToolError("validation_error", message, help);
}

function timezoneName(value: unknown): string | undefined {
  const name = requireNonEmptyString(value, "timezone");
  try {
    if (!/^[a-zA-Z][a-zA-Z0-9_+./-]{0,80}$/.test(name)) throw new RangeError();
    const canonical = new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
    // Intl can map modern IANA names back to aliases that PHP rejects (e.g. Kolkata).
    if (canonical === "UTC" || canonical.toLowerCase() === name.toLowerCase()) {
      if (canonical === "UTC" || canonical.includes("/")) return canonical;
    }
    if (!name.includes("/") || /^(US|Canada|Etc|SystemV)\//i.test(name)) throw new RangeError();
    return name;
  } catch {
    invalid("Unrecognised timezone.", "Use an IANA timezone such as Europe/Amsterdam or UTC.");
  }
}

function todayIn(timeZone?: string) {
  // Select a calendar date first, then do calendar arithmetic independent of DST.
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone,
  }).formatToParts(new Date());
  const part = (key: string) => parts.find(v => v.type === key)!.value;
  return [part("year"), part("month"), part("day")].join("-");
}

function shift(day: string, amount: number) {
  const value = new Date(day);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

export function matchQuery(args: Record<string, unknown>) {
  if (args.id === undefined && args.type === undefined &&
      Object.keys(args).some(key => !Object.hasOwn(matchInputs.properties, key))) {
    // A misspelt team or league selector must not broaden a live query to all matches.
    invalid("Unrecognised match input.", "Use type with id for a team or league. Check the get_matches input schema.");
  }
  const id = args.id === undefined ? undefined : requirePositiveInteger(args.id, "id");
  const type = args.type === undefined ? undefined : requireEnumValue(args.type, "type", ["team", "league"] as const);
  // A legacy scoped call can include null placeholders for unused options.
  const scoped = id !== undefined && type !== undefined;
  const supplied = (value: unknown) => value !== undefined && (!scoped || value !== null);
  const opponent = supplied(args.opponent_id) ? requirePositiveInteger(args.opponent_id, "opponent_id") : undefined;
  const timeframe = requireEnumValue(args.timeframe, "timeframe", ["live", "historic", "upcoming", "finished"] as const,
    opponent ? "historic" : "upcoming");
  const timezone = supplied(args.timezone) ? timezoneName(args.timezone) : undefined;
  const page = requirePositiveIntegerWithMaximum(args.page, "page", 1, 100000);
  const limit = requirePositiveIntegerWithMaximum(args.limit, "limit", MAX_MATCH_RESULTS, 50);
  const single = supplied(args.date);
  const range = supplied(args.start_date) || supplied(args.end_date);
  const live = timeframe === "live";
  const finished = timeframe === "finished";

  if (!!id !== !!type || (!id && !live && !single && !range)) {
    invalid("A team or league needs both id and type.", "Supply both, a calendar date or range, or timeframe=live.");
  }
  if (opponent && (type !== "team" || id === opponent || (timeframe !== "historic" && !finished))) {
    invalid("Invalid head-to-head request.", "Use two different team IDs and omit timeframe or choose historic or finished.");
  }
  if ((single && range) || (live && (single || range))) {
    invalid("Conflicting match windows.", "Choose one date, a date range or live.");
  }

  let window: { start: string; end: string } | undefined;
  if (single) {
    const day = requireDateString(args.date, "date");
    window = { start: day, end: day };
  } else if (range) {
    const start = requireDateString(args.start_date, "start_date");
    const end = requireDateString(args.end_date, "end_date");
    if (start > end || (type !== "team" && Date.parse(end) - Date.parse(start) > 100 * 86400000)) {
      invalid("Invalid match date range.", "Use ordered dates at most 100 days apart for league or all-fixture searches.");
    }
    window = { start, end };
  } else if (!live && !opponent) {
    const today = todayIn(timezone);
    window = timeframe === "historic" || finished
      ? { start: shift(today, finished ? -100 : -HISTORIC_WINDOW_DAYS), end: today }
      : { start: today, end: shift(today, UPCOMING_WINDOW_DAYS) };
  }

  // Live and head-to-head endpoints return collections. Only date queries accept server pagination.
  const localPage = live || !!opponent;
  if (!localPage) requirePageOffset(page, limit);
  const filters = [
    type === "league" && "fixtureLeagues:" + id,
    // Documented FT, AET and FT_PEN. Filter upstream so upcoming games cannot displace results.
    finished && "fixtureStates:5,7,8",
  ].filter(Boolean).join(";");
  const endpoint = live ? "/livescores/inplay"
    : opponent ? `/fixtures/head-to-head/${id}/${opponent}`
    : single && type !== "team" ? `/fixtures/date/${window!.start}`
    : `/fixtures/between/${window!.start}/${window!.end}` + (type === "team" ? "/" + id : "");
  const params = {
    include: "participants;league;scores;state",
    timezone,
    filters: filters || undefined,
    ...(!localPage && { per_page: limit, page: page === 1 ? undefined : page,
      order: (timeframe === "historic" || finished) && (!single || type === "team") ? "desc" : undefined }),
  };
  return { id, type, opponent, live, window, page, limit, localPage, endpoint, params };
}
