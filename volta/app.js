"use strict";

const CHANNEL_LINKS = [
  { match: /\bESPN\b/i, url: "https://www.espn.com/watch/" },
  { match: /Sky Sports/i, url: "https://www.skysports.com/watch" },
  { match: /\bDAZN\b/i, url: "https://www.dazn.com/" },
  { match: /Peacock/i, url: "https://www.peacocktv.com/sports" },
  { match: /Prime Video/i, url: "https://www.primevideo.com/sports/" },
  { match: /TNT Sports|BT Sport/i, url: "https://www.tntsports.co.uk/" },
  { match: /beIN Sports/i, url: "https://www.beinsports.com/" },
  { match: /F1 TV/i, url: "https://www.formula1.com/en/subscribe-to-f1-tv" },
  { match: /NBA League Pass|NBA TV/i, url: "https://www.nba.com/watch/league-pass" },
  { match: /NFL\+|NFL Network/i, url: "https://www.nfl.com/ways-to-watch/" },
  { match: /MLB\.TV/i, url: "https://www.mlb.com/live-stream-games" },
  { match: /NHL\.TV|NHL Network/i, url: "https://www.nhl.com/info/where-to-watch" },
  { match: /UFC Fight Pass/i, url: "https://www.ufc.com/watch" },
  { match: /NBC Sports/i, url: "https://www.nbcsports.com/watch" },
  { match: /Fox Sports/i, url: "https://www.foxsports.com/" },
];

const COMMON_SPORTS = [
  "Soccer",
  "American Football",
  "Basketball",
  "Baseball",
  "Ice Hockey",
  "Cricket",
  "Rugby",
  "Tennis",
  "Motorsport",
];

const state = {
  events: [],
  warnings: [],
  sport: "",
  leagueCatalog: [],
  leagueCatalogError: "",
  scheduleLoaded: false,
  mode: "day",
  requestId: 0,
  leagueCatalogRequestId: 0,
  teamSearchTimer: null,
  teamSearchRequestId: 0,
};

const elements = {
  date: document.getElementById("event-date"),
  upcoming: document.getElementById("upcoming-button"),
  sports: document.getElementById("sport-filter"),
  league: document.getElementById("league-filter"),
  country: document.getElementById("country-filter"),
  catalogMessage: document.getElementById("league-catalog-message"),
  search: document.getElementById("search-input"),
  searchSuggestions: document.getElementById("team-suggestions"),
  loginLink: document.getElementById("login-link"),
  message: document.getElementById("data-message"),
  list: document.getElementById("event-list"),
  count: document.getElementById("event-count"),
  liveCount: document.getElementById("live-count"),
  heroDate: document.getElementById("hero-date"),
  heroCount: document.getElementById("hero-count"),
  spotlight: document.getElementById("spotlight-event"),
  scheduleTitle: document.getElementById("schedule-title"),
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function localDateString(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatDay(value) {
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(date);
}

function formatTime(value) {
  if (!value) return "Time TBC";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time TBC";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

function formatEventDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date TBC";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
}

function formatStatus(status, hasScore) {
  const normalized = String(status || "").trim().toLowerCase();
  if (["ft", "final", "aet", "pen", "full time"].includes(normalized)) return { text: "FINAL", className: "final" };
  if (["postponed", "cancelled", "canceled"].includes(normalized)) return { text: normalized.toUpperCase(), className: "" };
  if (hasScore && /^(live|in progress|in play|1h|2h|ht|half time|q[1-4]|period [1-3]|set [1-5])$/i.test(normalized)) {
    return { text: "LIVE", className: "live" };
  }
  return { text: "SCHEDULED", className: "" };
}

function setOptions(select, defaultLabel, values, selectedValue) {
  const options = [new Option(defaultLabel, "")];
  for (const option of values) options.push(new Option(option.label, option.value));
  select.replaceChildren(...options);
  if (values.some((option) => option.value === selectedValue)) select.value = selectedValue;
}

function renderSportFilters() {
  const availableSports = [
    ...state.events.map((event) => event.sport),
    ...state.leagueCatalog.map((league) => league.sport),
  ].filter(Boolean);
  const additionalSports = [...new Set(availableSports.filter((sport) => !COMMON_SPORTS.includes(sport)))].sort((a, b) => a.localeCompare(b));
  const sports = [...COMMON_SPORTS, ...additionalSports];
  if (state.sport && !sports.includes(state.sport)) state.sport = "";
  elements.sports.innerHTML = [
    `<button class="sport-filter ${state.sport ? "" : "active"}" type="button" data-sport="" aria-pressed="${!state.sport}"><span class="sport-mark">ALL</span>All sports</button>`,
    ...sports.map((sport) => `<button class="sport-filter ${state.sport === sport ? "active" : ""}" type="button" data-sport="${escapeHtml(sport)}" aria-pressed="${state.sport === sport}"><span class="sport-mark">${escapeHtml(sport.split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase())}</span>${escapeHtml(sport)}</button>`),
  ].join("");
}

function filteredBySport() {
  return state.events.filter((event) => !state.sport || event.sport === state.sport);
}

function eventLeagueOptions(events, includeSport = false) {
  const options = new Map();
  for (const event of events) {
    const value = event.leagueId || event.league;
    if (value && event.league) {
      options.set(value, {
        value,
        label: includeSport ? `${event.league} · ${event.sport}` : event.league,
      });
    }
  }
  return [...options.values()].sort((first, second) => first.label.localeCompare(second.label));
}

function renderLeagueCatalogStatus() {
  let message = "";
  if (state.leagueCatalogError) {
    message = `The league catalogue could not be loaded: ${state.leagueCatalogError}`;
  }
  elements.catalogMessage.textContent = message;
  elements.catalogMessage.hidden = !message;
}

function updateFilters() {
  const previousLeague = elements.league.value;
  const sportEvents = filteredBySport();
  const catalogLeagues = state.leagueCatalog
    .filter((league) => !state.sport || league.sport.toLowerCase() === state.sport.toLowerCase())
    .map((league) => ({
      value: league.id,
      label: state.sport ? league.name : `${league.name} · ${league.sport}`,
    }));
  const leaguesByValue = new Map(catalogLeagues.map((league) => [league.value, league]));
  for (const league of eventLeagueOptions(sportEvents, !state.sport)) {
    if (!leaguesByValue.has(league.value)) leaguesByValue.set(league.value, league);
  }
  const leagues = [...leaguesByValue.values()].sort((first, second) => first.label.localeCompare(second.label));
  setOptions(elements.league, "All leagues", leagues, previousLeague);

  const previousCountry = elements.country.value;
  const leagueEvents = sportEvents.filter((event) =>
    !elements.league.value || (event.leagueId || event.league) === elements.league.value,
  );
  const countries = [...new Set(leagueEvents.flatMap((event) => event.broadcasters.map((channel) => channel.country)))].sort((a, b) => a.localeCompare(b));
  setOptions(elements.country, "All countries", countries, previousCountry);
  renderLeagueCatalogStatus();
}

function channelDestination(channel) {
  const name = String(channel.name || "");
  const country = String(channel.country || "");
  if (/\bESPN\b/i.test(name) && /New Zealand|Australia/i.test(country)) return "https://www.espn.com.au/";
  return CHANNEL_LINKS.find((provider) => provider.match.test(name))?.url || "";
}

function renderBroadcaster(channel) {
  const url = channelDestination(channel);
  const name = String(channel.name || "Unknown channel");
  const country = String(channel.country || "");
  const label = country && name.toLowerCase().includes(country.toLowerCase())
    ? name
    : [name, country].filter(Boolean).join(" · ");
  return `<span class="broadcast-chip"><span class="broadcast-initial" aria-hidden="true">${escapeHtml(name.charAt(0).toUpperCase())}</span><span>${escapeHtml(label)}</span>${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">OFFICIAL SITE ↗</a>` : ""}</span>`;
}

function spotlightEvent(events) {
  const live = events.find((event) => formatStatus(event.status, event.homeScore !== null || event.awayScore !== null).className === "live");
  if (live) return live;
  const upcoming = events
    .filter((event) => Number.isFinite(new Date(event.startAt).getTime()) && new Date(event.startAt).getTime() >= Date.now())
    .sort((first, second) => new Date(first.startAt) - new Date(second.startAt));
  return upcoming[0] || events[0];
}

function renderSpotlight(events) {
  const event = spotlightEvent(events);
  if (!event) {
    elements.spotlight.innerHTML = `<div class="feature-empty"><strong>No featured fixture</strong><span>Try another date or clear your filters.</span></div>`;
    return;
  }

  const hasScore = event.homeScore !== null || event.awayScore !== null;
  const status = formatStatus(event.status, hasScore);
  const home = event.homeTeam || event.title || "Sports event";
  const away = event.awayTeam || "Opponent TBC";
  const score = hasScore
    ? `<span class="feature-scoreline"><strong>${escapeHtml(event.homeScore || "—")}</strong><span>–</span><strong>${escapeHtml(event.awayScore || "—")}</strong></span>`
    : `<span class="feature-scoreline"><span class="versus">VS</span></span>`;
  const channel = event.broadcasters.find((item) => channelDestination(item));
  const destination = channel ? channelDestination(channel) : "";
  elements.spotlight.innerHTML = `<div class="feature-top"><span class="feature-league">${escapeHtml(event.league)} · ${escapeHtml(event.sport)}</span><span class="event-status ${status.className}">${status.text}</span></div><div class="feature-matchup"><div class="feature-team"><span class="feature-mark">${escapeHtml(home.charAt(0).toUpperCase())}</span><strong>${escapeHtml(home)}</strong></div><div class="feature-score">${score}<span class="feature-time">${formatTime(event.startAt)}</span></div><div class="feature-team"><span class="feature-mark">${escapeHtml(away.charAt(0).toUpperCase())}</span><strong>${escapeHtml(away)}</strong></div></div><div class="feature-foot"><span>${escapeHtml(event.venue || "Venue TBC")}</span>${channel ? `<a href="${destination}" target="_blank" rel="noopener noreferrer">OFFICIAL ${escapeHtml(channel.name)} ↗</a>` : `<span>No official TV listing</span>`}</div>`;
}

function renderEvent(event) {
  const hasScore = event.homeScore !== null || event.awayScore !== null;
  const status = formatStatus(event.status, hasScore);
  const home = event.homeTeam || event.title || "Sports event";
  const away = event.awayTeam || "Details TBC";
  const score = hasScore
    ? `<span class="scoreline"><strong>${escapeHtml(event.homeScore || "—")}</strong><span>–</span><strong>${escapeHtml(event.awayScore || "—")}</strong></span>`
    : `<span class="versus">VS</span>`;
  const channels = event.broadcasters.length
    ? `<div class="broadcast-list">${event.broadcasters.map(renderBroadcaster).join("")}</div>`
    : `<span class="broadcast-empty">No TV listing supplied</span>`;
  const dateAndTime = state.mode === "upcoming"
    ? `${formatEventDate(event.startAt)} · ${formatTime(event.startAt)}`
    : formatTime(event.startAt);
  const watchParams = new URLSearchParams({
    home,
    away,
    league: event.league,
    sport: event.sport,
    startAt: event.startAt || "",
    venue: event.venue || "",
  });
  const watchUrl = `./watch.html?${watchParams}`;
  return `<article class="event-card"><a class="event-card-open" href="${escapeHtml(watchUrl)}" aria-label="Open watch page for ${escapeHtml(home)} vs ${escapeHtml(away)}"></a><div class="event-card-top"><span class="event-card-league">${escapeHtml(event.league)} · ${escapeHtml(event.sport)}</span><span class="event-status ${status.className}">${status.text}</span></div><div class="event-card-teams"><div class="card-team"><span class="team-mark" aria-hidden="true">${escapeHtml(home.charAt(0).toUpperCase())}</span><strong>${escapeHtml(home)}</strong></div><div class="card-score">${score}</div><div class="card-team away"><span class="team-mark" aria-hidden="true">${escapeHtml(away.charAt(0).toUpperCase())}</span><strong>${escapeHtml(away)}</strong></div></div><div class="event-card-bottom"><div class="event-details"><strong>${escapeHtml(dateAndTime)}</strong><span>${escapeHtml(event.venue || "Venue TBC")}</span></div>${channels}</div></article>`;
}

function visibleEvents() {
  return state.events.filter((event) => {
    if (state.sport && event.sport !== state.sport) return false;
    if (elements.league.value && (event.leagueId || event.league) !== elements.league.value) return false;
    if (elements.country.value && !event.broadcasters.some((channel) => channel.country === elements.country.value)) return false;
    const query = elements.search.value.trim().toLowerCase();
    if (query && ![event.title, event.homeTeam, event.awayTeam, event.league, event.sport].some((value) => value?.toLowerCase().includes(query))) return false;
    return true;
  });
}

function renderEvents() {
  const events = visibleEvents();
  elements.count.textContent = `${events.length} ${events.length === 1 ? "event" : "events"}`;
  elements.heroCount.textContent = `${events.length} ${events.length === 1 ? "fixture" : "fixtures"} on the board`;
  renderSpotlight(events);
  elements.liveCount.textContent = String(events.filter((event) => {
    const hasScore = event.homeScore !== null || event.awayScore !== null;
    return formatStatus(event.status, hasScore).className === "live";
  }).length);
  if (!events.length) {
    const message = state.events.length
      ? "No fixtures match those filters. Try another sport, league, search, or broadcast region."
      : state.mode === "upcoming"
        ? "No upcoming fixtures were returned for this league in this 7-day window."
        : "No events were returned for this date. Choose another day to check the schedule.";
    elements.list.innerHTML = `<div class="empty-state"><strong>Nothing on the board</strong><span>${message}</span></div>`;
    return;
  }
  elements.list.innerHTML = `<div class="match-grid">${events.map(renderEvent).join("")}</div>`;
}

function showMessage(text, kind = "") {
  elements.message.className = `data-message${kind ? ` ${kind}` : ""}`;
  elements.message.textContent = text;
}

function closeTeamSuggestions() {
  elements.searchSuggestions.hidden = true;
  elements.search.setAttribute("aria-expanded", "false");
}

function showTeamSuggestionStatus(message) {
  elements.searchSuggestions.innerHTML = `<div class="search-suggestion-status">${escapeHtml(message)}</div>`;
  elements.searchSuggestions.hidden = false;
  elements.search.setAttribute("aria-expanded", "true");
}

function scheduleTeamSuggestions(query) {
  clearTimeout(state.teamSearchTimer);
  const requestId = ++state.teamSearchRequestId;
  if (query.length < 2) {
    closeTeamSuggestions();
    return;
  }

  showTeamSuggestionStatus("Searching teams and clubs…");
  state.teamSearchTimer = setTimeout(async () => {
    try {
      const params = new URLSearchParams({ query });
      const response = await fetch(`/api/team-search?${params}`);
      const data = await response.json();
      if (requestId !== state.teamSearchRequestId) return;
      if (!response.ok) throw new Error(data.error?.message || `Request failed with HTTP ${response.status}.`);
      if (!Array.isArray(data.teams)) throw new Error("The sports data service returned invalid team suggestions.");

      if (!data.teams.length) {
        showTeamSuggestionStatus("No teams or clubs found. Try another name.");
        return;
      }
      elements.searchSuggestions.innerHTML = data.teams.map((team) => {
        const name = String(team.name || "");
        const details = [team.league, team.sport].filter(Boolean).join(" · ");
        return `<button class="search-suggestion" type="button" data-team-name="${escapeHtml(name)}" data-team-sport="${escapeHtml(team.sport || "")}" data-team-league="${escapeHtml(team.league || "")}" data-team-league-id="${escapeHtml(team.leagueId || "")}"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(details)}</span></button>`;
      }).join("");
      elements.searchSuggestions.hidden = false;
      elements.search.setAttribute("aria-expanded", "true");
    } catch (error) {
      if (requestId !== state.teamSearchRequestId) return;
      showTeamSuggestionStatus(`${error.message} Suggestions will return when the service is available.`);
    }
  }, 300);
}

function selectTeamSuggestion(button) {
  const name = button.dataset.teamName || "";
  const sport = button.dataset.teamSport || "";
  const league = button.dataset.teamLeague || "";
  const leagueId = button.dataset.teamLeagueId || "";
  elements.search.value = name;
  closeTeamSuggestions();
  elements.country.value = "";

  if (sport) state.sport = sport;
  if (league && /^\d{1,10}$/.test(leagueId)) {
    state.leagueCatalog = [
      ...state.leagueCatalog.filter((item) => item.id !== leagueId),
      { id: leagueId, name: league, sport: sport || state.sport },
    ];
  }
  renderSportFilters();
  updateFilters();
  if (leagueId && /^\d{1,10}$/.test(leagueId)) {
    elements.league.value = leagueId;
    loadUpcomingLeague();
  } else {
    loadSchedule();
  }
}

async function loadLeagueCatalog(sport = "") {
  const requestId = ++state.leagueCatalogRequestId;
  try {
    const params = new URLSearchParams({ _: String(Date.now()) });
    if (sport) params.set("sport", sport);
    const response = await fetch(`/api/leagues?${params}`);
    const data = await response.json();
    if (requestId !== state.leagueCatalogRequestId) return;
    if (!response.ok) throw new Error(data.error?.message || `Request failed with HTTP ${response.status}.`);
    if (!Array.isArray(data.leagues)) throw new Error("The sports data service returned an invalid league catalogue.");
    const leagues = data.leagues.filter((league) =>
      league
      && typeof league.id === "string"
      && typeof league.name === "string"
      && typeof league.sport === "string",
    );
    const leaguesById = new Map(state.leagueCatalog.map((league) => [league.id, league]));
    for (const league of leagues) leaguesById.set(league.id, league);
    state.leagueCatalog = [...leaguesById.values()];
    state.leagueCatalogError = "";
  } catch (error) {
    if (requestId !== state.leagueCatalogRequestId) return;
    state.leagueCatalogError = error.message;
  }

  renderSportFilters();
  updateFilters();
  if (state.scheduleLoaded) renderEvents();
}

async function loadSchedule() {
  const date = elements.date.value;
  const requestId = ++state.requestId;
  if (!date) {
    showMessage("Choose a date to load its fixtures.", "error");
    return;
  }
  state.mode = "day";
  elements.scheduleTitle.textContent = "Fixtures & scores";
  elements.heroDate.textContent = formatDay(date);
  updateDateTabs();
  state.scheduleLoaded = false;
  elements.upcoming.disabled = true;
  elements.list.innerHTML = `<div class="empty-state"><strong>Loading the board</strong><span>Fetching fixtures and TV listings.</span></div>`;
  showMessage("Loading fixtures and broadcaster listings…");

  try {
    const query = new URLSearchParams({ date });
    if (state.sport) query.set("sport", state.sport);
    const response = await fetch(`/api/events?${query}`);
    const data = await response.json();
    if (requestId !== state.requestId) return;
    if (!response.ok) throw new Error(data.error?.message || `Request failed with HTTP ${response.status}.`);
    state.events = Array.isArray(data.events) ? data.events : [];
    state.warnings = Array.isArray(data.warnings) ? data.warnings : [];
    state.scheduleLoaded = true;
    renderSportFilters();
    updateFilters();
    renderEvents();
    const updatedAt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date());
    const message = state.warnings.length
      ? `${state.warnings.join(" ")} Schedule refreshed at ${updatedAt}.`
      : `Schedule refreshed at ${updatedAt}. Scores and TV listings may be delayed or incomplete.`;
    showMessage(message, state.warnings.length ? "warning" : "");
  } catch (error) {
    if (requestId !== state.requestId) return;
    state.events = [];
    state.warnings = [];
    state.scheduleLoaded = true;
    renderSportFilters();
    updateFilters();
    elements.count.textContent = "— events";
    elements.liveCount.textContent = "0";
    elements.heroCount.textContent = "Schedule unavailable";
    renderSpotlight([]);
    elements.list.innerHTML = `<div class="empty-state"><strong>Could not load the schedule</strong><span>${escapeHtml(error.message)} Check your connection or try again shortly.</span></div>`;
    showMessage(error.message, "error");
  } finally {
    if (requestId === state.requestId) elements.upcoming.disabled = false;
  }
}

async function loadUpcomingLeague() {
  const leagueId = elements.league.value;
  if (!leagueId) {
    showMessage("Choose a sport and league first, then load its next 7 days.", "error");
    elements.league.focus();
    return;
  }

  const startDate = elements.date.value || localDateString();
  const leagueName = elements.league.selectedOptions[0]?.textContent || "League";
  const requestId = ++state.requestId;
  state.mode = "upcoming";
  state.scheduleLoaded = false;
  updateDateTabs();
  elements.upcoming.disabled = true;
  elements.upcoming.textContent = "Loading";
  elements.list.innerHTML = `<div class="empty-state"><strong>Loading upcoming fixtures</strong><span>Checking this league for the next 7 days.</span></div>`;
  showMessage(`Loading ${leagueName} fixtures…`);

  try {
    const query = new URLSearchParams({ leagueId, from: startDate });
    const response = await fetch(`/api/league-schedule?${query}`);
    const data = await response.json();
    if (requestId !== state.requestId) return;
    if (!response.ok) throw new Error(data.error?.message || `Request failed with HTTP ${response.status}.`);
    state.events = Array.isArray(data.events) ? data.events : [];
    state.warnings = Array.isArray(data.warnings) ? data.warnings : [];
    state.scheduleLoaded = true;
    renderSportFilters();
    updateFilters();
    elements.scheduleTitle.textContent = `${leagueName} · next 7 days`;
    elements.heroDate.textContent = `Next 7 days from ${formatDay(startDate)}`;
    renderEvents();
    const warnings = [...state.warnings];
    if (data.limited === true) warnings.push("The free sports-data key may limit the fixtures returned.");
    const message = warnings.length
      ? warnings.join(" ")
      : `Upcoming fixtures loaded through ${formatDay(data.through)}.`;
    showMessage(message, warnings.length ? "warning" : "");
  } catch (error) {
    if (requestId !== state.requestId) return;
    state.events = [];
    state.warnings = [];
    state.scheduleLoaded = true;
    elements.scheduleTitle.textContent = `${leagueName} · next 7 days`;
    elements.heroDate.textContent = `Next 7 days from ${formatDay(startDate)}`;
    elements.count.textContent = "— events";
    elements.heroCount.textContent = "Schedule unavailable";
    renderSpotlight([]);
    elements.list.innerHTML = `<div class="empty-state"><strong>Could not load upcoming fixtures</strong><span>${escapeHtml(error.message)} Check your connection or try again shortly.</span></div>`;
    showMessage(error.message, "error");
  } finally {
    if (requestId === state.requestId) {
      elements.upcoming.disabled = false;
      elements.upcoming.textContent = "Next 7 days";
    }
  }
}

function updateDateTabs() {
  const today = new Date(`${localDateString()}T12:00:00`);
  const selected = new Date(`${elements.date.value}T12:00:00`);
  const offset = Math.round((selected - today) / 86400000);
  document.querySelectorAll("[data-day-offset]").forEach((button) => {
    const active = state.mode === "day" && Number(button.dataset.dayOffset) === offset;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.upcoming.classList.toggle("active", state.mode === "upcoming");
  elements.upcoming.setAttribute("aria-pressed", String(state.mode === "upcoming"));
}

elements.date.value = localDateString();
elements.heroDate.textContent = formatDay(elements.date.value);
elements.heroCount.textContent = "Loading fixtures";
try {
  const displayName = sessionStorage.getItem("volta-display-name");
  if (displayName) {
    elements.loginLink.textContent = `Hi, ${displayName.slice(0, 40)}`;
    elements.loginLink.setAttribute("aria-label", "Change display name");
  }
} catch (error) {
  console.error("Could not read the saved Volta display name.", error);
}
renderSportFilters();
updateDateTabs();
elements.upcoming.addEventListener("click", loadUpcomingLeague);
elements.date.addEventListener("change", () => {
  state.mode = "day";
  updateDateTabs();
  loadSchedule();
});
document.querySelector(".date-tabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-day-offset]");
  if (!button) return;
  const date = new Date(`${localDateString()}T12:00:00`);
  date.setDate(date.getDate() + Number(button.dataset.dayOffset));
  elements.date.value = localDateString(date);
  state.mode = "day";
  updateDateTabs();
  loadSchedule();
});
elements.sports.addEventListener("click", (event) => {
  const button = event.target.closest("[data-sport]");
  if (!button) return;
  if (state.sport === button.dataset.sport) return;
  state.sport = button.dataset.sport;
  state.mode = "day";
  elements.league.value = "";
  elements.country.value = "";
  renderSportFilters();
  updateFilters();
  loadLeagueCatalog(state.sport);
  loadSchedule();
});
elements.league.addEventListener("change", () => {
  updateFilters();
  if (state.mode === "upcoming") {
    loadUpcomingLeague();
  } else {
    renderEvents();
  }
});
elements.country.addEventListener("change", renderEvents);
elements.search.addEventListener("input", () => {
  renderEvents();
  scheduleTeamSuggestions(elements.search.value.trim());
});
elements.search.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeTeamSuggestions();
  } else if (event.key === "ArrowDown" && !elements.searchSuggestions.hidden) {
    elements.searchSuggestions.querySelector("button")?.focus();
  }
});
elements.searchSuggestions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-team-name]");
  if (button) selectTeamSuggestion(button);
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-control")) closeTeamSuggestions();
});

loadSchedule();
loadLeagueCatalog();
