"use strict";

const SEARCH_API = "https://archive.org/advancedsearch.php";
const METADATA_API = "https://archive.org/metadata/";
const VIDEO_FILE = /\.(?:mp4|m4v|webm|ogv|ogg|avi|mov|mpeg|mpg|mkv)$/i;
// Archive records do not consistently expose runtime, so exclude small preview files.
const MIN_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_CANDIDATES = 12;

class ArchiveRequestError extends Error {
  constructor(status, code, message, upstreamStatus) {
    super(message);
    this.status = status;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

function failure(status, code, message) {
  return { status, body: { error: { code, message } } };
}

function normalizedTitle(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim();
}

function getYear(value) {
  const match = String(value ?? "").match(/\b\d{4}\b/);
  return match ? match[0] : "";
}

function allowedLicense(value) {
  if (typeof value !== "string") return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.hostname !== "creativecommons.org") return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/publicdomain/mark/1.0" || path === "/publicdomain/zero/1.0") {
    return { name: "Public domain", url: `https://creativecommons.org${path}/` };
  }
  const match = path.match(/^\/licenses\/by(-sa)?\/(1\.0|2\.0|2\.5|3\.0|4\.0)$/);
  if (!match) return null;
  return {
    name: `CC BY${match[1] ? "-SA" : ""} ${match[2]}`,
    url: `https://creativecommons.org${path}/`,
  };
}

function hasPlayableFeatureFile(files) {
  if (!Array.isArray(files)) return false;
  return files.some((file) => {
    if (!file || typeof file.name !== "string" || !VIDEO_FILE.test(file.name)) return false;
    if (String(file.private).toLowerCase() === "true") return false;
    const size = Number(file.size);
    return Number.isFinite(size) && size >= MIN_VIDEO_BYTES;
  });
}

async function requestArchiveJson(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    console.error(`Internet Archive request failed (${typeof error?.name === "string" ? error.name : "unknown error"}).`);
    throw new ArchiveRequestError(502, "archive_unavailable", "Internet Archive could not be reached. Please try again.");
  }
  if (!response.ok) {
    const status = response.status === 404 ? 404 : response.status === 429 ? 503 : 502;
    throw new ArchiveRequestError(status, response.status === 404 ? "archive_item_missing" : "archive_upstream_error",
      response.status === 404 ? "An Archive.org search result is no longer available." : "Internet Archive could not complete this request. Please try again.",
      response.status);
  }
  try {
    return await response.json();
  } catch (error) {
    console.error("Internet Archive returned invalid JSON.");
    throw new ArchiveRequestError(502, "archive_invalid_response", "Internet Archive returned an unreadable response.");
  }
}

async function inspectCandidate(candidate, requestedTitle, requestedYear) {
  if (!/^[A-Za-z0-9._-]+$/.test(candidate.identifier)) return null;
  const url = new URL(`${METADATA_API}${encodeURIComponent(candidate.identifier)}`);
  let record;
  try {
    record = await requestArchiveJson(url);
  } catch (error) {
    if (error instanceof ArchiveRequestError && error.upstreamStatus === 404) return null;
    throw error;
  }

  const metadata = record.metadata;
  if (!metadata || metadata.mediatype !== "movies"
    || normalizedTitle(String(metadata.title || "")) !== requestedTitle) return null;
  const year = getYear(metadata.year || metadata.date) || getYear(candidate.year);
  if (year !== requestedYear) return null;

  const license = allowedLicense(metadata.licenseurl);
  if (!license || !hasPlayableFeatureFile(record.files)) return null;

  const creator = Array.isArray(metadata.creator) ? metadata.creator.join(", ") : metadata.creator;
  const identifier = candidate.identifier;
  return {
    identifier,
    title: String(metadata.title).slice(0, 200),
    year,
    creator: typeof creator === "string" ? creator.slice(0, 200) : "",
    license,
    itemUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    embedUrl: `https://archive.org/embed/${encodeURIComponent(identifier)}`,
  };
}

async function getArchiveFilm(params) {
  const title = typeof params.title === "string" ? params.title.trim().slice(0, 120) : "";
  const year = typeof params.year === "string" ? params.year : "";
  if (title.length < 2 || !/^\d{4}$/.test(year)) {
    return failure(400, "invalid_request", "A title and four-digit release year are required.");
  }

  const escapedTitle = title.replace(/[\\"]/g, "\\$&");
  const searchUrl = new URL(SEARCH_API);
  searchUrl.searchParams.set("q", `mediatype:movies AND title:"${escapedTitle}"`);
  searchUrl.searchParams.set("output", "json");
  searchUrl.searchParams.set("rows", "50");
  for (const field of ["identifier", "title", "year"]) searchUrl.searchParams.append("fl[]", field);

  try {
    const searchData = await requestArchiveJson(searchUrl);
    const docs = searchData.response?.docs;
    if (!Array.isArray(docs)) {
      throw new ArchiveRequestError(502, "archive_invalid_response", "Internet Archive returned an unreadable search response.");
    }
    const exactMatches = docs.filter((item) => item && typeof item.identifier === "string"
      && typeof item.title === "string" && normalizedTitle(item.title) === normalizedTitle(title)
      && (!getYear(item.year) || getYear(item.year) === year)).slice(0, MAX_CANDIDATES);
    const candidates = await Promise.all(exactMatches.map((item) => inspectCandidate(item, normalizedTitle(title), year)));
    return { status: 200, body: { film: candidates.find(Boolean) || null } };
  } catch (error) {
    if (!(error instanceof ArchiveRequestError)) throw error;
    console.error(`Internet Archive request returned ${error.upstreamStatus || error.code}.`);
    return failure(error.status, error.code, error.message);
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
    return res.status(405).json({ error: { code: "method_not_allowed", message: "Use GET for Archive.org availability checks." } });
  }
  const result = await getArchiveFilm(requestParams(req));
  res.setHeader("Cache-Control", result.status === 200 ? "public, s-maxage=900, stale-while-revalidate=3600" : "no-store");
  return res.status(result.status).json(result.body);
}

module.exports = handler;
module.exports.getArchiveFilm = getArchiveFilm;
