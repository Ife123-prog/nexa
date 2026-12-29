"use strict";

const API_BASE = "https://www.thesportsdb.com/api/v1/json";
const DEVELOPMENT_API_KEY = "123";
const NBA_LEAGUE_ID = "4387";
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 40;
const LEAGUE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const LEAGUE_CACHE_LIMIT = 8;
const TEAM_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const TEAM_SEARCH_CACHE_LIMIT = 100;
const FALLBACK_LEAGUES = [
  { id: "4480", name: "UEFA Champions League", sport: "Soccer" },
  { id: "4481", name: "UEFA Europa League", sport: "Soccer" },
  { id: "4346", name: "Major League Soccer", sport: "Soccer" },
  { id: "4391", name: "NFL", sport: "American Football" },
  { id: NBA_LEAGUE_ID, name: "NBA", sport: "Basketball" },
  { id: "4434", name: "Australian NBL", sport: "Basketball" },
  { id: "4441", name: "German BBL", sport: "Basketball" },
  { id: "5706", name: "Adriatic ABA League 2", sport: "Basketball" },
  { id: "4424", name: "MLB", sport: "Baseball" },
  { id: "4380", name: "NHL", sport: "Ice Hockey" },
  { id: "5534", name: "Shpageeza Cricket League", sport: "Cricket" },
  { id: "5530", name: "Sheffield Shield", sport: "Cricket" },
  { id: "5990", name: "Australian Womens Big Bash League", sport: "Cricket" },
  { id: "4461", name: "Australian Big Bash League", sport: "Cricket" },
  { id: "5529", name: "Bangladesh Premier League", sport: "Cricket" },
  { id: "4416", name: "Australian National Rugby League", sport: "Rugby" },
  { id: "5165", name: "URBA Top 13", sport: "Rugby" },
  { id: "5169", name: "Super Liga Americana", sport: "Rugby" },
  { id: "5171", name: "Australian Shute Shield", sport: "Rugby" },
  { id: "4417", name: "Australian National Rugby Championship", sport: "Rugby" },
  { id: "5872", name: "United Cup", sport: "Tennis" },
  { id: "4464", name: "ATP World Tour", sport: "Tennis" },
  { id: "4517", name: "WTA Tour", sport: "Tennis" },
  { id: "4581", name: "Laver Cup", sport: "Tennis" },
  { id: "5040", name: "Olympics Tennis", sport: "Tennis" },
  { id: "4370", name: "Formula 1", sport: "Motorsport" },
];
const responseCache = new Map();
const leagueCatalogCache = new Map();
const teamSearchCache = new Map();

function failure(status, code, message) {
  return { status, body: { error: { code, message } } };
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function cleanText(value, maxLength = 120) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function eventStart(event, date) {
  const rawTime = cleanText(event.strTimestamp || event.strTimeStamp || "");
  const raw = rawTime || `${date}T${cleanText(event.strTime) || "00:00:00"}`;
  const timestamp = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
  const parsed = new Date(timestamp);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

function scoreText(value) {
  if (value === null || value === undefined) return null;
  const score = String(value).trim().slice(0, 20);
  return score ? score : null;
}

function normalizeBroadcasters(rows) {
  const byEvent = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const eventId = cleanText(row.idEvent || row.id, 40);
    const name = cleanText(row.strChannel, 100);
    if (!eventId || !name) continue;
    const country = cleanText(row.strCountry, 80) || "Region not listed";
    const channels = byEvent.get(eventId) || [];
    const dedupeKey = `${name.toLowerCase()}|${country.toLowerCase()}`;
    if (channels.some((channel) => channel.key === dedupeKey)) continue;
    channels.push({ key: dedupeKey, name, country });
    byEvent.set(eventId, channels);
  }
  return byEvent;
}

function normalizeEvent(event, date, broadcasters) {
  const id = cleanText(event.idEvent, 40);
  if (!id) return null;
  const homeTeam = cleanText(event.strHomeTeam, 100);
  const awayTeam = cleanText(event.strAwayTeam, 100);
  return {
    id,
    title: cleanText(event.strEvent, 180) || [homeTeam, awayTeam].filter(Boolean).join(" vs "),
    sport: cleanText(event.strSport, 80) || "Other",
    league: cleanText(event.strLeague, 100) || "Competition",
    leagueId: cleanText(event.idLeague, 40),
    homeTeam,
    awayTeam,
    homeScore: scoreText(event.intHomeScore),
    awayScore: scoreText(event.intAwayScore),
    status: cleanText(event.strStatus, 40),
    startAt: eventStart(event, cleanText(event.dateEvent, 10) || date),
    venue: cleanText(event.strVenue, 120),
    country: cleanText(event.strCountry, 80),
    broadcasters: (broadcasters.get(id) || []).map(({ name, country }) => ({ name, country })),
  };
}

function normalizeLeague(league) {
  if (!league || typeof league !== "object") return null;
  const id = cleanText(league.idLeague, 40);
  const name = cleanText(league.strLeague, 100);
  const sport = cleanText(league.strSport, 80);
  if (!id || !name || !sport) return null;
  return { id, name, sport };
}

async function fetchEndpoint(endpoint, query, apiKey, fetchImpl) {
  const url = new URL(`${API_BASE}/${encodeURIComponent(apiKey)}/${endpoint}`);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    console.error(`Sports data request failed for ${endpoint} (${typeof error?.name === "string" ? error.name : "unknown error"}).`);
    throw new Error("The sports data service could not be reached.");
  }

  if (!response.ok) {
    console.error(`TheSportsDB returned HTTP ${response.status} for ${endpoint}.`);
    throw new Error("The sports data service returned an error.");
  }

  try {
    return await response.json();
  } catch (error) {
    console.error(`TheSportsDB returned invalid JSON for ${endpoint}.`, error);
    throw new Error("The sports data service returned unreadable data.");
  }
}

async function getSportsData(params = {}, env = process.env, fetchImpl = fetch) {
  const date = params.date === undefined ? new Date().toISOString().slice(0, 10) : params.date;
  if (!isValidDate(date)) {
    return failure(400, "invalid_date", "Choose a valid date in YYYY-MM-DD format.");
  }
  const sport = params.sport === undefined
    ? ""
    : typeof params.sport === "string" ? params.sport.trim() : "";
  if (params.sport !== undefined && (!sport || sport.length > 80)) {
    return failure(400, "invalid_sport", "Choose a valid sport.");
  }

  const apiKey = typeof env.SPORTSDB_API_KEY === "string" && env.SPORTSDB_API_KEY.trim()
    ? env.SPORTSDB_API_KEY.trim()
    : DEVELOPMENT_API_KEY;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(apiKey)) {
    return failure(500, "sports_config_invalid", "The sports data API key has an invalid format.");
  }

  const cacheKey = `${apiKey}:${date}:sport:${sport}`;
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.body };
  }
  if (cached) responseCache.delete(cacheKey);

  const scheduleQueries = [
    fetchEndpoint("eventsday.php", { d: date, ...(sport ? { s: sport } : {}) }, apiKey, fetchImpl),
  ];
  if (sport.toLowerCase() === "basketball") {
    scheduleQueries.push(fetchEndpoint("eventsday.php", { d: date, l: NBA_LEAGUE_ID }, apiKey, fetchImpl));
  }
  const [scheduleResults, broadcastResults] = await Promise.all([
    Promise.allSettled(scheduleQueries),
    Promise.allSettled([
      fetchEndpoint("eventstv.php", { d: date, ...(sport ? { s: sport } : {}) }, apiKey, fetchImpl),
    ]),
  ]);
  const broadcastResult = broadcastResults[0];
  if (scheduleResults.every((result) => result.status === "rejected")) {
    return failure(502, "sports_data_unavailable", "Fixtures could not be loaded. Try again shortly.");
  }

  const warnings = [];
  if (scheduleResults.some((result) => result.status === "rejected")) {
    warnings.push("Some fixtures are temporarily unavailable.");
  }
  const tvEvents = broadcastResult.status === "fulfilled"
    ? broadcastResult.value.tvevents
    : (warnings.push("Broadcast listings are temporarily unavailable; fixtures are still shown."), []);
  const broadcasters = normalizeBroadcasters(tvEvents);
  const eventsById = new Map();
  for (const result of scheduleResults) {
    if (result.status !== "fulfilled") continue;
    for (const rawEvent of Array.isArray(result.value.events) ? result.value.events : []) {
      const event = normalizeEvent(rawEvent, date, broadcasters);
      if (event) eventsById.set(event.id, event);
    }
  }
  const events = [...eventsById.values()]
    .sort((a, b) => (a.startAt || "").localeCompare(b.startAt || ""));
  const body = { date, events, warnings, source: "TheSportsDB" };

  if (responseCache.size >= CACHE_LIMIT) {
    responseCache.delete(responseCache.keys().next().value);
  }
  responseCache.set(cacheKey, { body, expiresAt: Date.now() + CACHE_TTL_MS });
  return { status: 200, body };
}

async function getLeagueSchedule(params = {}, env = process.env, fetchImpl = fetch) {
  const leagueId = typeof params.leagueId === "string" ? params.leagueId : "";
  if (!/^\d{1,10}$/.test(leagueId)) {
    return failure(400, "invalid_league", "Choose a valid league before loading its upcoming matches.");
  }
  const from = params.from === undefined ? new Date().toISOString().slice(0, 10) : params.from;
  if (!isValidDate(from)) {
    return failure(400, "invalid_date", "Choose a valid start date in YYYY-MM-DD format.");
  }

  const apiKey = typeof env.SPORTSDB_API_KEY === "string" && env.SPORTSDB_API_KEY.trim()
    ? env.SPORTSDB_API_KEY.trim()
    : DEVELOPMENT_API_KEY;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(apiKey)) {
    return failure(500, "sports_config_invalid", "The sports data API key has an invalid format.");
  }

  const cacheKey = `league-week:${apiKey}:${leagueId}:${from}`;
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.body };
  }
  if (cached) responseCache.delete(cacheKey);

  const dates = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(`${from}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
  const warnings = new Set();
  const dailyResults = await Promise.all(dates.map(async (date) => {
    const [scheduleResult, broadcastResult] = await Promise.allSettled([
      fetchEndpoint("eventsday.php", { d: date, l: leagueId }, apiKey, fetchImpl),
      fetchEndpoint("eventstv.php", { d: date }, apiKey, fetchImpl),
    ]);
    if (scheduleResult.status === "rejected") {
      warnings.add("Some fixture dates could not be loaded.");
      return [];
    }
    if (broadcastResult.status === "rejected") {
      warnings.add("Some broadcaster listings are temporarily unavailable.");
    }
    const broadcasters = normalizeBroadcasters(
      broadcastResult.status === "fulfilled" ? broadcastResult.value.tvevents : [],
    );
    return (Array.isArray(scheduleResult.value.events) ? scheduleResult.value.events : [])
      .map((event) => normalizeEvent(event, date, broadcasters))
      .filter(Boolean);
  }));

  const events = dailyResults.flat().sort((first, second) =>
    (first.startAt || "").localeCompare(second.startAt || ""),
  );
  if (warnings.has("Some fixture dates could not be loaded.") && dailyResults.every((day) => day.length === 0)) {
    return failure(502, "league_schedule_unavailable", "Upcoming league fixtures could not be loaded. Try again shortly.");
  }
  const body = {
    leagueId,
    from,
    through: dates.at(-1),
    events,
    warnings: [...warnings],
    limited: apiKey === DEVELOPMENT_API_KEY,
    source: "TheSportsDB",
  };
  if (responseCache.size >= CACHE_LIMIT) {
    responseCache.delete(responseCache.keys().next().value);
  }
  responseCache.set(cacheKey, { body, expiresAt: Date.now() + CACHE_TTL_MS });
  return { status: 200, body };
}

async function getLeagueCatalog(env = process.env, fetchImpl = fetch, sport = "") {
  if (typeof sport !== "string" || sport.length > 80 || /[\u0000-\u001f\u007f]/.test(sport)) {
    return failure(400, "invalid_sport", "Choose a valid sport.");
  }
  sport = sport.trim();

  const apiKey = typeof env.SPORTSDB_API_KEY === "string" && env.SPORTSDB_API_KEY.trim()
    ? env.SPORTSDB_API_KEY.trim()
    : DEVELOPMENT_API_KEY;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(apiKey)) {
    return failure(500, "sports_config_invalid", "The sports data API key has an invalid format.");
  }

  const cacheKey = `${apiKey}:${sport.toLowerCase() || "all"}`;
  const cached = leagueCatalogCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.body };
  }
  if (cached) leagueCatalogCache.delete(cacheKey);

  let data;
  try {
    data = sport
      ? await fetchEndpoint("search_all_leagues.php", { s: sport }, apiKey, fetchImpl)
      : await fetchEndpoint("all_leagues.php", {}, apiKey, fetchImpl);
  } catch {
    return failure(502, "league_catalog_unavailable", "The league catalogue could not be loaded. Try again shortly.");
  }
  const rows = Array.isArray(data?.leagues)
    ? data.leagues
    : Array.isArray(data?.countries) ? data.countries : null;
  if (!rows) {
    console.error("TheSportsDB returned an invalid league catalogue.");
    return failure(502, "league_catalog_invalid", "The sports data service returned an unreadable league catalogue.");
  }

  const leaguesById = new Map();
  for (const entry of rows) {
    const league = normalizeLeague(entry);
    if (league && !leaguesById.has(league.id)) leaguesById.set(league.id, league);
  }
  for (const league of FALLBACK_LEAGUES) {
    if (sport && league.sport.toLowerCase() !== sport.toLowerCase()) continue;
    if (!leaguesById.has(league.id)) leaguesById.set(league.id, league);
  }
  const leagues = [...leaguesById.values()].sort((first, second) =>
    first.sport.localeCompare(second.sport) || first.name.localeCompare(second.name),
  );
  const body = {
    leagues,
    limited: apiKey === DEVELOPMENT_API_KEY,
    source: "TheSportsDB",
  };

  if (leagueCatalogCache.size >= LEAGUE_CACHE_LIMIT) {
    leagueCatalogCache.delete(leagueCatalogCache.keys().next().value);
  }
  leagueCatalogCache.set(cacheKey, { body, expiresAt: Date.now() + LEAGUE_CACHE_TTL_MS });
  return { status: 200, body };
}

async function searchTeams(params = {}, env = process.env, fetchImpl = fetch) {
  const query = typeof params.query === "string" ? params.query.trim().replace(/\s+/g, " ") : "";
  if (query.length < 2 || query.length > 60 || /[\u0000-\u001f\u007f]/.test(query)) {
    return failure(400, "invalid_team_query", "Enter at least two characters to search for a team.");
  }

  const apiKey = typeof env.SPORTSDB_API_KEY === "string" && env.SPORTSDB_API_KEY.trim()
    ? env.SPORTSDB_API_KEY.trim()
    : DEVELOPMENT_API_KEY;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(apiKey)) {
    return failure(500, "sports_config_invalid", "The sports data API key has an invalid format.");
  }

  const cacheKey = `${apiKey}:${query.toLowerCase()}`;
  const cached = teamSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.body };
  }
  if (cached) teamSearchCache.delete(cacheKey);

  let data;
  try {
    data = await fetchEndpoint("searchteams.php", { t: query }, apiKey, fetchImpl);
  } catch {
    return failure(502, "team_search_unavailable", "Team suggestions are temporarily unavailable. Try again shortly.");
  }
  if (!data || typeof data !== "object" || !Object.hasOwn(data, "teams")) {
    console.error("TheSportsDB returned an invalid team search response.");
    return failure(502, "team_search_invalid", "The sports data service returned unreadable team suggestions.");
  }

  const teams = new Map();
  for (const team of Array.isArray(data.teams) ? data.teams : []) {
    if (!team || typeof team !== "object") continue;
    const id = cleanText(team.idTeam, 40);
    const name = cleanText(team.strTeam, 100);
    if (!id || !name || teams.has(id)) continue;
    teams.set(id, {
      id,
      name,
      sport: cleanText(team.strSport, 80),
      league: cleanText(team.strLeague, 100),
      leagueId: cleanText(team.idLeague, 40),
    });
    if (teams.size >= 10) break;
  }
  const body = { teams: [...teams.values()], source: "TheSportsDB" };
  if (teamSearchCache.size >= TEAM_SEARCH_CACHE_LIMIT) {
    teamSearchCache.delete(teamSearchCache.keys().next().value);
  }
  teamSearchCache.set(cacheKey, { body, expiresAt: Date.now() + TEAM_SEARCH_CACHE_TTL_MS });
  return { status: 200, body };
}

module.exports = { getSportsData, getLeagueSchedule, getLeagueCatalog, searchTeams };
