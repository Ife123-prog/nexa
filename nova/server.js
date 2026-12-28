"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { getTmdbData } = require("./api/movies");
const { getArchiveFilm } = require("./api/archive");

const ROOT = __dirname;
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

function loadLocalEnvironment() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(TMDB_READ_ACCESS_TOKEN|TMDB_API_KEY)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]]) continue;
    const value = match[2].replace(/^(["'])(.*)\1$/, "$2");
    process.env[match[1]] = value;
  }
}

function sendJson(res, status, body, cacheControl) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl });
  res.end(JSON.stringify(body));
}

async function handleRequest(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/movies") {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return sendJson(res, 405, { error: { code: "method_not_allowed", message: "Use GET for catalog requests." } }, "no-store");
    }
    const result = await getTmdbData(Object.fromEntries(url.searchParams.entries()));
    return sendJson(res, result.status, result.body, result.status === 200 ? "public, max-age=60, s-maxage=300" : "no-store");
  }
  if (url.pathname === "/api/archive") {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return sendJson(res, 405, { error: { code: "method_not_allowed", message: "Use GET for Archive.org availability checks." } }, "no-store");
    }
    const result = await getArchiveFilm(Object.fromEntries(url.searchParams.entries()));
    return sendJson(res, result.status, result.body, result.status === 200 ? "public, max-age=300, s-maxage=900" : "no-store");
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end();
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT, relativePath);
  if (!filePath.startsWith(`${ROOT}${path.sep}`) || path.basename(filePath).startsWith(".") || relativePath.split(path.sep).includes("api")) {
    res.writeHead(404);
    return res.end();
  }

  const extension = path.extname(filePath).toLowerCase();
  if (!MIME_TYPES[extension]) {
    res.writeHead(404);
    return res.end();
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": MIME_TYPES[extension], "X-Content-Type-Options": "nosniff" });
    if (req.method === "HEAD") return res.end();
    res.end(content);
  });
}

loadLocalEnvironment();
const port = Number(process.env.PORT) || 4176;
http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error("Local NOVA server request failed.", error);
    if (!res.headersSent) sendJson(res, 500, { error: { code: "internal_error", message: "The local server could not complete this request." } }, "no-store");
    else res.destroy();
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`NOVA local server listening at http://127.0.0.1:${port}`);
});
