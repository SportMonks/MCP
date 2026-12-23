// Starter Kit prompts for the Football API. Only known placeholders are filled at runtime.
export const design = "Colour: navy #010028 for text and headings, page background #F4F4F8, cards white with a\n1px #E1E1E9 border and an 8px radius. #FF0F50 is an accent only — a small label, one\nactive state, a single emphasised number — never a fill behind running text. #4ED79F\nmarks a positive or highlighted row.\n\nType: one sans-serif family throughout. Headings at 600 weight, body at 400, no more\nthan four sizes on the page. Any column of numbers uses tabular figures so the digits\nline up.\n\nSpacing: an 8px rhythm. Cards carry 16-24px of internal padding, and sibling blocks are\nseparated with gap on the container rather than margins on each child.\n\nCrests and photos come from the `image_path` field, rendered 24-32px inline and never\nstretched. Anything that fails to load falls back to the club's initials or short code\non a neutral chip.\n\nCharts are inline SVG or styled divs — never a charting library. Scale the series so the\nlargest value fills the chart area, and label every bar with its value. A row of\nnear-identical stubs means the values were not read correctly.\n\nIt reads well on a phone and on a desktop, and the footer credits \"Data by Sportmonks\", linked\nto https://www.sportmonks.com.";

export const recipes = {
    "odds_predictions": {
        "value": "odds & predictions",
        "label": "Odds & predictions",
        "create": "Build a production-quality {TEAM} odds and predictions app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID}\nGET /fixtures/between/start-date/end-date/{TEAM_ID}\n  ?include=participants;odds.market;odds.bookmaker;predictions.type\n  &filters=markets:1\n  // start-date = today, end-date = 14 days ahead, both YYYY-MM-DD",
        "features": "One row per fixture: both teams, kick-off time, the best available price per outcome (home/draw/away), and the predicted win/draw/loss split. Skip a fixture rather than rendering blank cells when it has no odds or predictions yet. Show the best price per outcome as the emphasised number in its row. Compare only Fulltime Result (market 1). Exclude stopped rows, group by label and compare value numerically. Use predictions.home, draw and away from FULLTIME_RESULT_PROBABILITY (type 237)."
    },
    "historical": {
        "value": "historical",
        "label": "Historical data",
        "create": "Build a production-quality {TEAM} results app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID}\nGET /fixtures/between/start-date/end-date/{TEAM_ID}\n  ?include=participants;scores;state\n  // end-date = 5 years ago, start-date = 300 days before that,\n  // both YYYY-MM-DD. This is the archive, not recent form.",
        "features": "Keep only fixtures whose state is finished. One row per match: date including the year, opponent, home/away and final score, most recent first. Each row carries a win, draw or loss chip from {TEAM}'s point of view. The year is not decoration — these matches are five seasons old, and a date without one reads as this week."
    },
    "schedules": {
        "value": "schedules",
        "label": "Schedules & results",
        "create": "Build a production-quality {TEAM} fixtures and results app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID}\nGET /fixtures/between/start-date/end-date/{TEAM_ID}\n  ?include=participants;league;scores;state\n  // start-date = 60 days ago, end-date = 60 days ahead, both YYYY-MM-DD",
        "features": "Two sections. First the last 3 finished matches, most recent first: date, opponent, home/away, final score and a win, draw or loss chip from {TEAM}'s point of view. Then the next 3 fixtures, soonest first: kick-off date and time, opponent, competition and home/away, with the next fixture highlighted."
    },
    "livescores": {
        "value": "livescores",
        "label": "Livescores & events",
        "create": "Build a production-quality live scores app, with {TEAM} pinned to the top.",
        "extend": "Add a live scores view to the app I already run, for leagues {LEAGUE_IDS}, with {TEAM} pinned to the top. Match the conventions the existing code already uses.",
        "data": "base: https://api.sportmonks.com/v3/football\nleague_ids {LEAGUE_IDS} · team_id {TEAM_ID}\nGET /livescores/inplay\n  ?include=participants;scores;periods;events.type;league.country\n  &filters=fixtureLeagues:{LEAGUE_IDS}",
        "features": "Per fixture: both teams, current score, match minute and the latest goal and card events. Any fixture involving {TEAM} goes first. Respect the API clock and its ticking flag while the page is open, and goals and cards render as chips. Have the client poll your backend for in-play fixtures for leagues {LEAGUE_IDS} every 15-30 seconds while the view is visible. Keep client polling in its own module, stopped cleanly on unmount."
    },
    "xg": {
        "value": "xG",
        "label": "Expected Goals (xG)",
        "create": "Build a production-quality {TEAM} expected goals app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID}\nGET /fixtures/between/start-date/end-date/{TEAM_ID}\n  ?include=xGFixture.type;participants;scores;state\n  // start-date = 90 days ago, end-date = today, both YYYY-MM-DD",
        "features": "Plot each fixture's xG against the goals {TEAM} actually scored, most recent first, so the gap between the two is easy to read at a glance. Over-performance reads positive, under-performance reads in the app’s accent colour. Keep finished fixtures only. In xgfixture match participant_id to {TEAM_ID} and type.developer_name to EXPECTED_GOALS (type 5304). Read data.value. Skip fixtures without this value."
    },
    "statistics": {
        "value": "statistics",
        "label": "Statistics",
        "create": "Build a production-quality {TEAM} season stats app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID} · season_id {SEASON_ID}{SEASON_NOTE}\nGET /teams/seasons/{SEASON_ID}\n  ?include=statistics.details.type\n  &filters=teamstatisticSeasons:{SEASON_ID}\n  // the response lists every team in the season; find yours by id.\n  // each count is keyed by type.developer_name and holds its figure\n  // at value.all.count. The names are singular and are exactly:\n  // WIN, DRAW, LOST, GOALS, GOALS_CONCEDED, CLEANSHEET.\n  // WINS, LOSSES or GOALS_FOR match nothing and read as an empty season.",
        "features": "Filter the response to {TEAM}'s entry. Stat cards for wins, draws, losses, goals scored, goals conceded, clean sheets and possession, with {TEAM}'s crest in the header. Read BALL_POSSESSION from value.average. Preserve explicit zeros. For an omitted count display a dash with a “Zero or unreported” hint because the API may omit both zero and untracked counts."
    },
    "standings": {
        "value": "standings",
        "label": "Standings",
        "create": "Build a production-quality {TEAM} standings app.",
        "extend": "Add {FEATURE} for {TEAM} to the app I already run. Match the conventions the existing code already uses rather than introducing new ones.",
        "data": "base: https://api.sportmonks.com/v3/football\nteam_id {TEAM_ID} · season_id {SEASON_ID}{SEASON_NOTE}\nGET /standings/seasons/{SEASON_ID}\n  ?include=participant;details.type;form;rule.type",
        "features": "Position, club, played, won, drawn, lost, goal difference and points. {TEAM}'s own row is highlighted, and each row carries win/draw/loss form chips."
    }
} as const;

export const leagueOnlyLivescores = {
    "label": "Livescores & events",
    "create": "Build a production-quality live scores app for leagues {LEAGUE_IDS}.",
    "extend": "Add a live scores view to the app I already run, for leagues {LEAGUE_IDS}. Match the conventions the existing code already uses.",
    "data": "base: https://api.sportmonks.com/v3/football\nleague_ids {LEAGUE_IDS}\nGET /livescores/inplay\n  ?include=participants;scores;periods;events.type;league.country\n  &filters=fixtureLeagues:{LEAGUE_IDS}",
    "features": "Per fixture: both teams, current score, match minute and the latest goal and card events. Respect the API clock and its ticking flag while the page is open, and goals and cards render as chips. Have the client poll your backend for in-play fixtures for leagues {LEAGUE_IDS} every 15-30 seconds while the view is visible. Keep client polling in its own module, stopped cleanly on unmount."
} as const;
