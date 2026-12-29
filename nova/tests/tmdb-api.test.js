"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { getTmdbData } = require("../api/movies");

test("missing TMDb credentials return an explicit setup error", async () => {
  const result = await getTmdbData({ route: "trending", type: "movie" }, {});
  assert.equal(result.status, 503);
  assert.equal(result.body.error.code, "tmdb_not_configured");
});

test("rejects unsupported routes, media types and malformed IDs before calling TMDb", async () => {
  const invalidRequests = [
    { route: "custom", type: "movie" },
    { route: "trending", type: "other" },
    { route: ["trending", "search"], type: "movie" },
    { route: "details", type: "movie", id: "1/../../search" },
    { route: "providers", type: "movie", id: "0" },
    { route: "search", type: "tv", query: "x" },
    { route: "discover", type: "movie", genre: "1&api_key=bad" },
    { route: "discover", type: "movie", genre: ["28", "12"] },
  ];

  for (const params of invalidRequests) {
    const result = await getTmdbData(params, { TMDB_READ_ACCESS_TOKEN: "test-token" });
    assert.equal(result.status, 400);
  }
});

test("uses a fixed TMDb API origin and sends the read token only in the authorization header", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  let requestUrl;
  let requestOptions;
  global.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return { ok: true, status: 200, json: async () => ({ results: [{ id: 12, title: "API film" }] }) };
  };

  const result = await getTmdbData({ route: "search", type: "movie", query: "blue hour" }, { TMDB_READ_ACCESS_TOKEN: "test-token" });
  const parsedUrl = new URL(requestUrl);
  assert.equal(result.status, 200);
  assert.equal(result.body.results[0].title, "API film");
  assert.equal(parsedUrl.origin, "https://api.themoviedb.org");
  assert.equal(parsedUrl.pathname, "/3/search/movie");
  assert.equal(parsedUrl.searchParams.get("query"), "blue hour");
  assert.equal(parsedUrl.searchParams.has("api_key"), false);
  assert.equal(requestOptions.headers.Authorization, "Bearer test-token");
});

test("supports a server-side TMDb v3 API key without returning it to the client", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  let requestUrl;
  let requestOptions;
  global.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return { ok: true, status: 200, json: async () => ({ genres: [] }) };
  };

  const result = await getTmdbData({ route: "genres", type: "tv" }, { TMDB_API_KEY: "test-api-key" });
  assert.equal(result.status, 200);
  assert.equal(new URL(requestUrl).searchParams.get("api_key"), "test-api-key");
  assert.deepEqual(requestOptions.headers, { Accept: "application/json" });
  assert.equal(JSON.stringify(result.body).includes("test-api-key"), false);
});

test("routes watch-provider lookups through the fixed TMDb title endpoint", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  let requestUrl;
  global.fetch = async (url) => {
    requestUrl = String(url);
    return { ok: true, status: 200, json: async () => ({ id: 456, results: { GB: { flatrate: [] } } }) };
  };

  const result = await getTmdbData({ route: "providers", type: "tv", id: "456" }, { TMDB_READ_ACCESS_TOKEN: "test-token" });
  const parsedUrl = new URL(requestUrl);
  assert.equal(result.status, 200);
  assert.equal(parsedUrl.origin, "https://api.themoviedb.org");
  assert.equal(parsedUrl.pathname, "/3/tv/456/watch/providers");
});
