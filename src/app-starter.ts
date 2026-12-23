import { z } from "zod";
import { design, recipes, leagueOnlyLivescores } from "./starter-recipes.js";
import { readOnlyTool, SportmonksToolError } from "./tool.js";

type Interest = keyof typeof recipes;
const interests = Object.keys(recipes) as Interest[];
const id = z.int().positive();
const maxLeagues = 100;
const leaguesPerFilter = 50; // API3 validates fixtureLeagues as an integer list with at most 50 values.
const leagueIds = z.array(id).min(1).max(maxLeagues).refine(ids => new Set(ids).size === ids.length);

const input = z.strictObject({
  mode: z.enum(["create", "extend"]).default("create").describe("Start a new app or add a view to an existing project."),
  interest: z.enum(interests).optional().describe("Which app or view the customer wants."),
  team_id: id.optional().describe("Team ID. Optional for live scores. Resolve names with search."),
  league_ids: leagueIds.optional().describe("Distinct leagues to follow for livescores only."),
  season_id: id.optional().describe("Season for statistics or standings. Resolve with get_historic_seasons."),
});

type Choices = {
  interest: Interest;
  team_id?: number;
  league_ids?: number[];
  season_id?: number;
};

function buildPrompt(mode: "create" | "extend", choices: Choices) {
  const { interest, team_id, league_ids, season_id } = choices;
  const recipe = interest === "livescores" && !team_id ? leagueOnlyLivescores : recipes[interest];
  const split = league_ids && league_ids.length > leaguesPerFilter;
  const render = (text: string, leagues = split ? "in both groups" : league_ids?.join(",") ?? "") => text
    .replaceAll("{FEATURE}", recipe.label)
    .replaceAll("{TEAM}", "team " + team_id)
    .replaceAll("{TEAM_ID}", String(team_id))
    .replaceAll("{LEAGUE_IDS}", leagues)
    .replaceAll("{SEASON_ID}", String(season_id ?? ""))
    .replaceAll("{SEASON_NOTE}", "");

  const requests = split ? [
    render(recipe.data, league_ids.slice(0, leaguesPerFilter).join(",")),
    render(recipe.data, league_ids.slice(leaguesPerFilter).join(",")),
    "Fetch the two groups separately on the backend. Keep each fixtureLeagues filter at 50 IDs or fewer. Combine results by fixture ID and flag partial results if either request fails. Share polling across clients to stay within the rate limit.",
  ].join("\n\n") : render(recipe.data);

  const project = mode === "extend"
    ? "Follow the existing app's stack, design and tests. Preserve existing behavior."
    : "Agree on the target directory and stack before creating files.";
  const team = team_id ? " Use Sportmonks football team ID " + team_id + ". Resolve team names from returned data." : "";
  return [
    render(recipe[mode]) + " " + project + team,
    "Only change files with permission. Keep the API request in a server-side module. Read SPORTMONKS_API_TOKEN from the backend environment and send its raw value in the Authorization header without a Bearer prefix. Never put its value in chat, client code, logs, URLs or committed files.",
    requests,
    render(recipe.features),
    "Use the API data array. Follow pagination.has_more where provided. Respect rate limits. Use participant IDs and meta.location for sides, CURRENT scores for the result, and display UTC times in the user's local zone. Mark unknown values as unavailable. Never invent statistics or assume plan access.",
    mode === "create" ? design : "Check mobile and desktop layouts and link Data by Sportmonks to https://www.sportmonks.com.",
    "Handle loading, empty results, missing access and service errors distinctly.",
    "Test a successful response and the empty and error states. Give setup and run instructions. Leave deployment to the user.",
  ].join("\n\n");
}

export const appStarterTool = readOnlyTool(
  "get_app_starter",
  "Create or extend an app with a Sportmonks AI Onboarding prompt. Ask for missing choices. The assistant needs permission to edit files.",
  input,
  async ({ mode, ...choices }) => {
    const { interest, team_id, league_ids, season_id } = choices;
    const context = { mode, source: "explicit" };
    const needsSeason = interest === "statistics" || interest === "standings";
    const needsLeagues = interest === "livescores";
    if (interest && ((!needsSeason && season_id) || (!needsLeagues && league_ids))) {
      throw new SportmonksToolError(
        "validation_error", "These identifiers do not apply to the selected interest.",
        "Provide season_id only for statistics or standings and league_ids only for livescores.",
      );
    }
    const missing: string[] = [];
    if (!interest) missing.push("interest");
    if (interest && !team_id && !needsLeagues) missing.push("team_id");
    if (needsSeason && !season_id) missing.push("season_id");
    if (needsLeagues && !league_ids) missing.push("league_ids");
    if (!interest || missing.length) {
      return {
        ...context, status: "needs_input", missing, choices,
        interests: !interest ? interests : undefined,
        guidance: "Ask only for missing choices. Resolve team and league names with search and seasons with get_historic_seasons. Repeat any explicit choices on retry.",
      };
    }
    return { ...context, status: "ready", choices, prompt: buildPrompt(mode, { ...choices, interest }) };
  },
);
