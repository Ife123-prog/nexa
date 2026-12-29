"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { getSportsData, getLeagueSchedule, getLeagueCatalog, searchTeams } = require("../api/events");

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("rejects invalid dates before calling the sports data API", async () => {
  let called = false;
  const result = await getSportsData({ date: "2026-02-30" }, {}, async () => {
    called = true;
    return jsonResponse({});
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, "invalid_date");
  assert.equal(called, false);
});

test("loads a fixed daily schedule and merges worldwide TV listings by event ID", async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed);
    if (parsed.pathname.endsWith("/eventsday.php")) {
      return jsonResponse({
        events: [{
          idEvent: "event-1",
          strEvent: "Home Club vs Away Club",
          strSport: "Soccer",
          strLeague: "Premier League",
          idLeague: "4328",
          strHomeTeam: "Home Club",
          strAwayTeam: "Away Club",
          intHomeScore: "2",
          intAwayScore: "1",
          strStatus: "FT",
          strTimestamp: "2026-12-29T18:00:00",
        }],
      });
    }
    return jsonResponse({
      tvevents: [
        { idEvent: "event-1", strChannel: "Sports Network", strCountry: "United Kingdom" },
        { idEvent: "event-1", strChannel: "Sports Network", strCountry: "Ireland" },
        { idEvent: "unmatched", strChannel: "Other Network", strCountry: "Canada" },
      ],
    });
  };

  const result = await getSportsData({ date: "2026-12-29" }, { SPORTSDB_API_KEY: "test-key" }, fetchImpl);
  assert.equal(result.status, 200);
  assert.equal(result.body.events.length, 1);
  assert.equal(result.body.events[0].homeScore, "2");
  assert.equal(result.body.events[0].startAt, "2026-12-29T18:00:00.000Z");
  assert.deepEqual(result.body.events[0].broadcasters.map((item) => item.country), ["United Kingdom", "Ireland"]);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((url) => url.origin === "https://www.thesportsdb.com"));
  assert.ok(requests.every((url) => url.pathname.includes("/api/v1/json/test-key/")));
});

test("loads daily fixtures and TV listings for the selected sport", async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed);
    if (parsed.pathname.endsWith("/eventsday.php") && parsed.searchParams.get("l") === "4387") {
      return jsonResponse({
        events: [{
          idEvent: "nba-event",
          strEvent: "Home NBA vs Away NBA",
          strSport: "Basketball",
          strLeague: "NBA",
          idLeague: "4387",
          strHomeTeam: "Home NBA",
          strAwayTeam: "Away NBA",
        }],
      });
    }
    if (parsed.pathname.endsWith("/eventsday.php")) {
      return jsonResponse({
        events: [{
          idEvent: "basketball-event",
          strEvent: "Home vs Away",
          strSport: "Basketball",
          strLeague: "Australian NBL",
          idLeague: "league-1",
          strHomeTeam: "Home",
          strAwayTeam: "Away",
        }],
      });
    }
    return jsonResponse({
      tvevents: [{
        idEvent: "basketball-event",
        strChannel: "Sports Network",
        strCountry: "Australia",
      }],
    });
  };

  const result = await getSportsData(
    { date: "2027-01-11", sport: "Basketball" },
    { SPORTSDB_API_KEY: "basketball-test-key" },
    fetchImpl,
  );

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.events.map((event) => event.league).sort(), ["Australian NBL", "NBA"]);
  assert.equal(result.body.events.find((event) => event.league === "Australian NBL").broadcasters[0].name, "Sports Network");
  assert.equal(requests.length, 3);
  assert.ok(requests.some((url) => url.pathname.endsWith("/eventsday.php") && url.searchParams.get("s") === "Basketball"));
  assert.ok(requests.some((url) => url.pathname.endsWith("/eventsday.php") && url.searchParams.get("l") === "4387"));
  assert.ok(requests.some((url) => url.pathname.endsWith("/eventstv.php") && url.searchParams.get("s") === "Basketball"));
});

test("rejects an empty sport filter before calling the sports data API", async () => {
  let called = false;
  const result = await getSportsData({ date: "2027-01-12", sport: " " }, {}, async () => {
    called = true;
    return jsonResponse({});
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, "invalid_sport");
  assert.equal(called, false);
});

test("keeps fixtures available and reports a broadcast lookup failure", async () => {
  const fetchImpl = async (url) => {
    if (new URL(url).pathname.endsWith("/eventsday.php")) {
      return jsonResponse({ events: [{ idEvent: "event-2", strEvent: "Fixture" }] });
    }
    return jsonResponse({ message: "unavailable" }, 503);
  };

  const result = await getSportsData({ date: "2026-12-30" }, {}, fetchImpl);
  assert.equal(result.status, 200);
  assert.equal(result.body.events.length, 1);
  assert.deepEqual(result.body.warnings, ["Broadcast listings are temporarily unavailable; fixtures are still shown."]);
});

test("loads and normalizes the full league catalogue without exposing its key", async () => {
  let requestUrl;
  const result = await getLeagueCatalog({ SPORTSDB_API_KEY: "catalog-test-key" }, async (url) => {
    requestUrl = new URL(url);
    return jsonResponse({
      leagues: [
        { idLeague: "4328", strLeague: "English Premier League", strSport: "Soccer" },
        { idLeague: "4332", strLeague: "Italian Serie A", strSport: "Soccer" },
        { idLeague: "4328", strLeague: "Duplicate", strSport: "Soccer" },
        { idLeague: "4387", strLeague: "NBA", strSport: "Basketball" },
        null,
      ],
    });
  });

  assert.equal(result.status, 200);
  assert.equal(requestUrl.pathname, "/api/v1/json/catalog-test-key/all_leagues.php");
  assert.ok(result.body.leagues.some((league) =>
    league.id === "4328" && league.name === "English Premier League",
  ));
  assert.ok(result.body.leagues.some((league) =>
    league.id === "4332" && league.name === "Italian Serie A",
  ));
  assert.ok(result.body.leagues.some((league) =>
    league.id === "4387" && league.name === "NBA" && league.sport === "Basketball",
  ));
  assert.equal(result.body.limited, false);
});

test("adds popular cross-sport leagues when the free catalogue omits them", async () => {
  const result = await getLeagueCatalog({}, async () => jsonResponse({
    leagues: [
      { idLeague: "4328", strLeague: "English Premier League", strSport: "Soccer" },
    ],
  }));

  assert.equal(result.status, 200);
  for (const [id, sport] of [
    ["4387", "Basketball"],
    ["4391", "American Football"],
    ["4424", "Baseball"],
    ["4380", "Ice Hockey"],
    ["4461", "Cricket"],
    ["4416", "Rugby"],
    ["4464", "Tennis"],
    ["4517", "Tennis"],
    ["4370", "Motorsport"],
  ]) {
    assert.ok(result.body.leagues.some((league) => league.id === id && league.sport === sport));
  }
  assert.equal(result.body.limited, true);
});

test("loads the selected sport's full league list from the sport-filtered endpoint", async () => {
  let requestUrl;
  const result = await getLeagueCatalog(
    { SPORTSDB_API_KEY: "sport-catalog-test-key" },
    async (url) => {
      requestUrl = new URL(url);
      return jsonResponse({
        countries: [
          { idLeague: "5165", strLeague: "URBA Top 13", strSport: "Rugby" },
          { idLeague: "5169", strLeague: "Super Liga Americana", strSport: "Rugby" },
        ],
      });
    },
    "Rugby",
  );

  assert.equal(result.status, 200);
  assert.equal(requestUrl.pathname, "/api/v1/json/sport-catalog-test-key/search_all_leagues.php");
  assert.equal(requestUrl.searchParams.get("s"), "Rugby");
  assert.ok(result.body.leagues.some((league) =>
    league.id === "5169" && league.name === "Super Liga Americana",
  ));
  assert.ok(result.body.leagues.some((league) =>
    league.id === "5165" && league.name === "URBA Top 13",
  ));
  assert.ok(result.body.leagues.every((league) => league.sport === "Rugby"));
});

test("returns normalized team suggestions from partial search input", async () => {
  let requestUrl;
  const result = await searchTeams(
    { query: "  Los   Angeles  " },
    { SPORTSDB_API_KEY: "team-search-test-key" },
    async (url) => {
      requestUrl = new URL(url);
      return jsonResponse({
        teams: [
          {
            idTeam: "team-1",
            strTeam: "Los Angeles Lakers",
            strSport: "Basketball",
            strLeague: "NBA",
            idLeague: "4387",
          },
          null,
          { idTeam: "team-1", strTeam: "Duplicate result" },
          { strTeam: "Missing team ID" },
        ],
      });
    },
  );

  assert.equal(result.status, 200);
  assert.equal(requestUrl.pathname, "/api/v1/json/team-search-test-key/searchteams.php");
  assert.equal(requestUrl.searchParams.get("t"), "Los Angeles");
  assert.deepEqual(result.body.teams, [{
    id: "team-1",
    name: "Los Angeles Lakers",
    sport: "Basketball",
    league: "NBA",
    leagueId: "4387",
  }]);
});

test("rejects too-short team searches before calling the sports data API", async () => {
  let called = false;
  const result = await searchTeams({ query: "A" }, {}, async () => {
    called = true;
    return jsonResponse({});
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, "invalid_team_query");
  assert.equal(called, false);
});

test("reports an invalid league catalogue response", async () => {
  const result = await getLeagueCatalog(
    { SPORTSDB_API_KEY: "invalid-catalog-test-key" },
    async () => jsonResponse(null),
  );

  assert.equal(result.status, 502);
  assert.equal(result.body.error.code, "league_catalog_invalid");
});

test("loads a league's next seven days of fixtures and merges TV listings", async () => {
  const requests = [];
  const result = await getLeagueSchedule(
    { leagueId: "4328", from: "2027-01-01" },
    { SPORTSDB_API_KEY: "league-schedule-test-key" },
    async (url) => {
      const parsed = new URL(url);
      requests.push(parsed);
      if (parsed.pathname.endsWith("/eventsday.php")) {
        const date = parsed.searchParams.get("d");
        return jsonResponse({
          events: date === "2027-01-03" ? [{
            idEvent: "league-event-1",
            idLeague: "4328",
            strEvent: "Home vs Away",
            strSport: "Soccer",
            strLeague: "English Premier League",
            strHomeTeam: "Home",
            strAwayTeam: "Away",
            strTimestamp: "2027-01-03T16:00:00",
            dateEvent: date,
          }] : [],
        });
      }
      return jsonResponse({
        tvevents: [{
          idEvent: "league-event-1",
          strChannel: "Sports Network",
          strCountry: "United Kingdom",
        }],
      });
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.through, "2027-01-07");
  assert.equal(result.body.events.length, 1);
  assert.equal(result.body.events[0].startAt, "2027-01-03T16:00:00.000Z");
  assert.deepEqual(result.body.events[0].broadcasters, [{
    name: "Sports Network",
    country: "United Kingdom",
  }]);
  assert.equal(requests.length, 14);
  assert.ok(requests.filter((url) => url.pathname.endsWith("/eventsday.php")).every((url) =>
    url.searchParams.get("l") === "4328",
  ));
});

test("rejects invalid league IDs and date ranges before requesting fixtures", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return jsonResponse({});
  };
  const invalidLeague = await getLeagueSchedule({ leagueId: "4328x", from: "2027-01-01" }, {}, fetchImpl);
  const invalidDate = await getLeagueSchedule({ leagueId: "4328", from: "2027-02-30" }, {}, fetchImpl);

  assert.equal(invalidLeague.status, 400);
  assert.equal(invalidLeague.body.error.code, "invalid_league");
  assert.equal(invalidDate.status, 400);
  assert.equal(invalidDate.body.error.code, "invalid_date");
  assert.equal(called, false);
});
