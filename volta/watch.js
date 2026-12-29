"use strict";

const params = new URLSearchParams(window.location.search);

function readParameter(name, maxLength = 120) {
  return (params.get(name) || "").trim().slice(0, maxLength);
}

function formatStart(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return "Time TBC";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

const home = readParameter("home", 100);
const away = readParameter("away", 100);
const title = home && away ? `${home} vs ${away}` : home || "Fixture details unavailable";
const details = [
  readParameter("league"),
  readParameter("sport", 80),
  formatStart(readParameter("startAt", 40)),
  readParameter("venue"),
].filter(Boolean);

document.getElementById("watch-title").textContent = title;
document.getElementById("watch-meta").textContent = details.join(" · ");
document.title = `${title} — Watch on Volta`;
