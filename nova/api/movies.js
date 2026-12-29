"use strict";

const API_BASE = "https://api.themoviedb.org/3";
const TYPES = new Set(["movie", "tv"]);
const ROUTES = new Set(["trending", "popular", "search", "discover", "genres", "details", "providers"]);

function failure(status, code, message) {
  return { status, body: { error: { code, message } } };
}

async function getTmdbData(params, env = process.env) {
  const route = params.route === undefined ? "trending" : params.route;
  const type = params.type === undefined ? "movie" : params.type;
  if (typeof route !== "string" || !ROUTES.has(route) || typeof type !== "string" || !TYPES.has(type)) {
    return failure(400, "invalid_request", "Choose a supported catalog request.");
  }

  const id = Number(params.id);
  if ((route === "details" || route === "providers") && (!Number.isSafeInteger(id) || id < 1)) {
    return failure(400, "invalid_request", "A valid title ID is required.");
  }

  const searchQuery = typeof params.query === "string" ? params.query.trim().slice(0, 120) : "";
  if (route === "search" && searchQuery.length < 2) {
    return failure(400, "invalid_request", "Enter at least two characters to search.");
  }

  const genre = params.genre === undefined ? "" : params.genre;
  if (typeof genre !== "string" || (route === "discover" && genre && !/^\d+(,\d+)*$/.test(genre))) {
    return failure(400, "invalid_request", "Choose a valid genre.");
  }

  const accessToken = typeof env.TMDB_READ_ACCESS_TOKEN === "string" ? env.TMDB_READ_ACCESS_TOKEN.trim() : "";
  const apiKey = typeof env.TMDB_API_KEY === "string" ? env.TMDB_API_KEY.trim() : "";
  if (!accessToken && !apiKey) {
    return failure(503, "tmdb_not_configured", "Add an API credential to the server environment.");
  }

  const path = route === "trending"
    ? `/trending/${type}/week`
    : route === "popular"
      ? `/${type}/popular`
      : route === "search"
        ? `/search/${type}`
        : route === "discover"
          ? `/discover/${type}`
          : route === "genres"
            ? `/genre/${type}/list`
            : route === "providers"
              ? `/${type}/${id}/watch/providers`
              : `/${type}/${id}`;
  const url = new URL(`${API_BASE}${path}`);
  url.searchParams.set("language", "en-US");
  if (route === "search") {
    url.searchParams.set("query", searchQuery);
    url.searchParams.set("include_adult", "false");
  }
  if (route === "discover") {
    url.searchParams.set("sort_by", "popularity.desc");
    url.searchParams.set("include_adult", "false");
    if (genre) url.searchParams.set("with_genres", genre);
  }
  if (apiKey) url.searchParams.set("api_key", apiKey);

  let response;
  try {
    response = await fetch(url, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } : { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    console.error(`TMDb request failed (${typeof error?.name === "string" ? error.name : "unknown error"}).`);
    return failure(error.name === "TimeoutError" ? 504 : 502, "tmdb_unavailable", "The catalog service could not be reached. Please try again.");
  }

  if (!response.ok) {
    const status = response.status === 401 || response.status === 403 ? 502 : response.status === 429 ? 503 : 502;
    console.error(`TMDb returned HTTP ${response.status} for ${route}/${type}.`);
    return failure(status, response.status === 401 || response.status === 403 ? "tmdb_auth_failed" : "tmdb_upstream_error",
      response.status === 401 || response.status === 403
        ? "The catalog service rejected its API credential. Check your server environment settings."
        : response.status === 429
          ? "The catalog service is receiving too many requests. Please try again shortly."
          : "The catalog service could not complete this request. Please try again.");
  }

  try {
    return { status: 200, body: await response.json() };
  } catch (error) {
    console.error("TMDb returned invalid JSON.", error);
    return failure(502, "tmdb_invalid_response", "The catalog service returned an unreadable response.");
  }
}

function requestParams(req) {
  if (req.query) return req.query;
  const url = new URL(req.url, "http://localhost");
  return Object.fromEntries(url.searchParams.entries());
}

async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: { code: "method_not_allowed", message: "Use GET for catalog requests." } });
  }
  const result = await getTmdbData(requestParams(req));
  res.setHeader("Cache-Control", result.status === 200 ? "public, s-maxage=300, stale-while-revalidate=900" : "no-store");
  return res.status(result.status).json(result.body);
}

module.exports = handler;
module.exports.getTmdbData = getTmdbData;
