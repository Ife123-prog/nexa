"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { getArchiveFilm } = require("../api/archive");

const title = "Night of the Living Dead";
const identifier = "night-of-the-living-dead-1968_202401";

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function searchResponse(docs) {
  return jsonResponse({ response: { docs } });
}

function metadataResponse(overrides = {}) {
  return jsonResponse({
    metadata: {
      title,
      year: "1968",
      mediatype: "movies",
      licenseurl: "https://creativecommons.org/publicdomain/mark/1.0/",
      creator: "George A. Romero",
      ...overrides,
    },
    files: [{ name: "feature.webm", size: "100000000", format: "WebM" }],
  });
}

test("requires an exact title and four-digit year", async () => {
  const invalidRequests = [
    { title: "x", year: "1968" },
    { title, year: "1968 OR mediatype:movies" },
    { title: ["Night of the Living Dead"], year: "1968" },
  ];
  for (const params of invalidRequests) {
    const result = await getArchiveFilm(params);
    assert.equal(result.status, 400);
  }
});

test("returns an exact public-domain Archive match with a playable embed URL", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  const requests = [];
  global.fetch = async (url) => {
    const requestUrl = new URL(url);
    requests.push(requestUrl);
    if (requestUrl.hostname === "archive.org" && requestUrl.pathname === "/advancedsearch.php") {
      return searchResponse([{ identifier, title, year: 1968 }]);
    }
    return metadataResponse();
  };

  const result = await getArchiveFilm({ title, year: "1968" });
  assert.equal(result.status, 200);
  assert.equal(result.body.film.title, title);
  assert.equal(result.body.film.license.name, "Public domain");
  assert.equal(result.body.film.embedUrl, `https://archive.org/embed/${identifier}`);
  assert.equal(requests[0].origin, "https://archive.org");
  assert.match(requests[0].searchParams.get("q"), /mediatype:movies/);
});

test("returns supported Creative Commons items with their attribution license", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  global.fetch = async (url) => {
    if (new URL(url).pathname === "/advancedsearch.php") {
      return searchResponse([{ identifier, title, year: 1968 }]);
    }
    return metadataResponse({ licenseurl: "https://creativecommons.org/licenses/by/4.0/" });
  };

  const result = await getArchiveFilm({ title, year: "1968" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.film.license, {
    name: "CC BY 4.0",
    url: "https://creativecommons.org/licenses/by/4.0/",
  });
});

test("does not return similar titles, non-public-domain licenses, or items without video files", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  global.fetch = async (url) => {
    const requestUrl = new URL(url);
    if (requestUrl.pathname === "/advancedsearch.php") {
      return searchResponse([
        { identifier: "similar-title", title: `${title} Trailer`, year: 1968 },
        { identifier: "unlicensed", title, year: 1968 },
        { identifier: "no-video", title, year: 1968 },
      ]);
    }
    if (requestUrl.pathname.endsWith("/unlicensed")) {
      return metadataResponse({ licenseurl: "" });
    }
    const response = metadataResponse();
    response.json = async () => ({
      metadata: { title, year: "1968", mediatype: "movies", licenseurl: "https://creativecommons.org/publicdomain/mark/1.0/" },
      files: [{ name: "thumbnail.jpg", size: "100000000" }],
    });
    return response;
  };

  const result = await getArchiveFilm({ title, year: "1968" });
  assert.equal(result.status, 200);
  assert.equal(result.body.film, null);
});

test("rejects non-video files and non-commercial Creative Commons licenses", async (context) => {
  const previousFetch = global.fetch;
  context.after(() => { global.fetch = previousFetch; });
  global.fetch = async (url) => {
    const requestUrl = new URL(url);
    if (requestUrl.pathname === "/advancedsearch.php") return searchResponse([{ identifier, title, year: 1968 }]);
    const response = metadataResponse({ licenseurl: "https://creativecommons.org/licenses/by-nc/4.0/" });
    response.json = async () => ({
      metadata: { title, year: "1968", mediatype: "movies", licenseurl: "https://creativecommons.org/licenses/by-nc/4.0/" },
      files: [{ name: "feature.webm", size: "100000000" }],
    });
    return response;
  };

  const result = await getArchiveFilm({ title, year: "1968" });
  assert.equal(result.status, 200);
  assert.equal(result.body.film, null);
});
