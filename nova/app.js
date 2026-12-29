"use strict";

const STORAGE_KEY = "nova-tmdb-list-v1";
const PROFILE_STORAGE_KEY = "nova-profile-v1";
const PRIVACY_POLICY_VERSION = "2";
const IMAGE_BASE = "https://image.tmdb.org/t/p/";
const MAX_TITLES_PER_SHELF = 6;
const MAX_GENRE_CHIPS = 10;
const PREFERRED_GENRES = [
  { name: "Action", value: "Action" },
  { name: "Adventure", value: "Adventure" },
  { name: "Animation", value: "Animation" },
  { name: "Comedy", value: "Comedy" },
  { name: "Crime", value: "Crime" },
  { name: "Documentary", value: "Documentary" },
  { name: "Drama", value: "Drama" },
  { name: "Family", value: "Family" },
  { name: "Fantasy", value: "Fantasy" },
  { name: "Horror", value: "Horror" },
  { name: "Mystery", value: "Mystery" },
  { name: "Romance", value: "Romance" },
  { name: "Sci-Fi", value: "Science Fiction" },
  { name: "Thriller", value: "Thriller" },
];

let watchlist = loadWatchlist();
let profile = loadProfile();
let preferredGenrePending = Boolean(profile);
let activeGenre = "All";
let activeNav = "home";
let mediaType = "movie";
let searchQuery = "";
let genreMap = new Map();
let catalogData = { trending: [], popular: [], series: [], search: [], genre: [] };
let catalogLoading = true;
let catalogError = null;
let requestNumber = 0;
let searchTimer = null;
let currentModalMovie = null;
let profileDraft = { name: "", preferredGenre: "" };
let onboardingStep = 0;
let editingProfile = false;
let privacyRead = false;

function loadWatchlist() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item) => item && Number.isSafeInteger(Number(item.id)) && Number(item.id) > 0
      && (item.type === "movie" || item.type === "tv"));
  } catch (error) {
    console.warn("Could not load the NOVA list; starting with an empty list.", error);
    return [];
  }
}

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || "null");
    if (!saved || typeof saved.name !== "string" || typeof saved.preferredGenre !== "string"
      || saved.policyVersion !== PRIVACY_POLICY_VERSION
      || typeof saved.acceptedAt !== "string"
      || !PREFERRED_GENRES.some((genre) => genre.value === saved.preferredGenre)) return null;
    const name = saved.name.trim();
    return name ? { name, preferredGenre: saved.preferredGenre } : null;
  } catch (error) {
    console.warn("Could not load the NOVA profile in this browser.", error);
    return null;
  }
}

function persistWatchlist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(watchlist));
  } catch (error) {
    console.error("Could not save the NOVA watchlist in this browser.", error);
    toast("Your list could not be saved in this browser.");
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function imageUrl(path, size) {
  return typeof path === "string" && /^\/[A-Za-z0-9_.-]+$/.test(path)
    ? `${IMAGE_BASE}${size}${path}`
    : "";
}

function normalizeMedia(item, fallbackType) {
  if (!item || !Number.isSafeInteger(Number(item.id)) || Number(item.id) < 1) return null;
  const type = item.media_type === "tv" || item.media_type === "movie" ? item.media_type : fallbackType;
  const genres = Array.isArray(item.genres) ? item.genres.map((genre) => genre.name).filter(Boolean) : [];
  return {
    id: String(item.id),
    type,
    title: item.title || item.name || "Untitled",
    overview: item.overview || "No synopsis is available.",
    year: (item.release_date || item.first_air_date || "").slice(0, 4) || "Year unavailable",
    genreIds: Array.isArray(item.genre_ids) ? item.genre_ids : [],
    genres,
    rating: Number.isFinite(Number(item.vote_average)) && Number(item.vote_average) > 0
      ? Number(item.vote_average).toFixed(1)
      : "",
    posterUrl: imageUrl(item.poster_path, "w500"),
    backdropUrl: imageUrl(item.backdrop_path, "w1280"),
    runtime: Number.isFinite(Number(item.runtime)) && Number(item.runtime) > 0 ? `${item.runtime} min` : "",
  };
}

async function fetchApi(endpoint, params) {
  const query = new URLSearchParams(params);
  const response = await fetch(`${endpoint}?${query.toString()}`, { headers: { Accept: "application/json" } });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("The service returned an unreadable response. Please try again.");
  }
  if (!response.ok) throw new Error(data?.error?.message || "The service could not complete this request. Please try again.");
  return data;
}

function fetchTmdb(params) {
  return fetchApi("/api/movies", params);
}

function setLoading(value) {
  catalogLoading = value;
  renderCatalog();
}

async function loadGenres(type, sequence) {
  const data = await fetchTmdb({ route: "genres", type });
  if (sequence !== requestNumber) return;
  const genres = data.genres || [];
  genreMap = new Map(genres.map((genre) => [Number(genre.id), genre.name]));
  if (preferredGenrePending && profile) {
    const preferredGenre = genres.find((genre) => genre.name === profile.preferredGenre);
    activeGenre = preferredGenre ? String(preferredGenre.id) : "All";
    preferredGenrePending = false;
  }
  renderGenres(genres);
}

function renderGenres(genres) {
  const label = mediaType === "tv" ? "All series" : "All movies";
  let visibleGenres = genres.slice(0, MAX_GENRE_CHIPS - 1);
  const selectedGenre = genres.find((genre) => String(genre.id) === activeGenre);
  if (selectedGenre && !visibleGenres.includes(selectedGenre)) {
    visibleGenres = [...visibleGenres.slice(0, MAX_GENRE_CHIPS - 2), selectedGenre];
  }
  document.getElementById("genre-list").innerHTML = [
    `<button class="genre-chip ${activeGenre === "All" ? "active" : ""}" type="button" data-genre="All">${label}</button>`,
    ...visibleGenres.map((genre) => `<button class="genre-chip ${String(genre.id) === activeGenre ? "active" : ""}" type="button" data-genre="${genre.id}">${escapeHTML(genre.name)}</button>`),
  ].join("");
}

function normalizeResults(items, type) {
  return (Array.isArray(items) ? items : []).map((item) => normalizeMedia(item, type)).filter(Boolean);
}

async function loadCatalog() {
  const sequence = ++requestNumber;
  catalogError = null;
  catalogLoading = true;
  renderCatalog();

  try {
    if (activeNav !== "list") await loadGenres(mediaType, sequence);
    if (sequence !== requestNumber) return;

    if (activeNav === "list") {
      catalogData.search = watchlist.map((item) => normalizeMedia(item, item.type)).filter(Boolean);
    } else if (searchQuery.trim()) {
      const data = await fetchTmdb({ route: "search", type: mediaType, query: searchQuery.trim() });
      if (sequence !== requestNumber) return;
      catalogData.search = normalizeResults(data.results, mediaType);
    } else if (activeGenre !== "All") {
      const data = await fetchTmdb({ route: "discover", type: mediaType, genre: activeGenre });
      if (sequence !== requestNumber) return;
      catalogData.genre = normalizeResults(data.results, mediaType);
    } else if (activeNav === "home") {
      const [trending, popular, series] = await Promise.all([
        fetchTmdb({ route: "trending", type: "movie" }),
        fetchTmdb({ route: "popular", type: "movie" }),
        fetchTmdb({ route: "trending", type: "tv" }),
      ]);
      if (sequence !== requestNumber) return;
      catalogData.trending = normalizeResults(trending.results, "movie");
      catalogData.popular = normalizeResults(popular.results, "movie");
      catalogData.series = normalizeResults(series.results, "tv");
      heroMarkup(catalogData.trending);
    } else {
      const [trending, popular] = await Promise.all([
        fetchTmdb({ route: "trending", type: mediaType }),
        fetchTmdb({ route: "popular", type: mediaType }),
      ]);
      if (sequence !== requestNumber) return;
      catalogData.trending = normalizeResults(trending.results, mediaType);
      catalogData.popular = normalizeResults(popular.results, mediaType);
    }
  } catch (error) {
    if (sequence !== requestNumber) return;
    catalogError = error;
  }
  if (sequence === requestNumber) {
    catalogLoading = false;
    renderCatalog();
    updateWatchlistCount();
  }
}

function heroMarkup(items) {
  const movies = items.slice(0, 18);
  const rows = [movies.slice(0, 6), movies.slice(6, 12), movies.slice(12, 18)];
  const mosaic = rows.map((row) => `<div class="mosaic-row">${row.map((movie) => {
    const image = movie.backdropUrl || movie.posterUrl;
    return `<div class="mosaic-card">${image ? `<img data-tmdb-image src="${escapeHTML(image)}" alt="" loading="lazy">` : `<span class="mosaic-placeholder"></span>`}<span class="mosaic-shade"></span><span class="mosaic-copy"><span>${escapeHTML(genreText(movie))} · ${escapeHTML(movie.year)}</span><strong>${escapeHTML(movie.title)}</strong></span></div>`;
  }).join("")}</div>`).join("");
  document.getElementById("hero-art").innerHTML = mosaic ? `<div class="hero-mosaic">${mosaic}</div>` : "";
}

function genreText(movie) {
  if (movie.genres.length) return movie.genres.join(", ");
  const names = movie.genreIds.map((id) => genreMap.get(Number(id))).filter(Boolean);
  return names.join(", ") || "Genre unavailable";
}

function cardMarkup(movie) {
  const saved = watchlist.some((item) => item.id === movie.id && item.type === movie.type);
  const image = movie.posterUrl || movie.backdropUrl;
  const typeLabel = movie.type === "tv" ? "Series" : "Film";
  return `<article class="poster-card">
    <div class="poster-visual">
      <button class="poster-button" type="button" data-action="details" data-id="${movie.id}" data-type="${movie.type}" aria-label="More about ${escapeHTML(movie.title)}">
        <span class="poster-art">${image ? `<img data-tmdb-image src="${escapeHTML(image)}" alt="" loading="lazy">` : `<span class="poster-placeholder"></span>`}<span class="poster-shade"></span><span class="poster-art-title">${escapeHTML(movie.title)}</span></span>
      </button>
      <div class="card-topline card-addline"><button class="add-button ${saved ? "saved" : ""}" type="button" data-action="toggle-list" data-id="${movie.id}" data-type="${movie.type}" aria-label="${saved ? "Remove" : "Add"} ${escapeHTML(movie.title)} ${saved ? "from" : "to"} My list" aria-pressed="${saved}">${saved ? "✓" : "+"}</button></div>
    </div>
    <div class="card-details"><strong>${escapeHTML(movie.title)}</strong><span class="card-meta">${escapeHTML(movie.year)} · ${typeLabel}</span></div>
    <div class="card-details"><span class="match-label">${movie.rating ? `${movie.rating}/10` : "Not rated"}</span><span class="card-meta">${escapeHTML(genreText(movie))}</span></div>
  </article>`;
}

function shelfMarkup(title, subtitle, items, shelfId) {
  if (!items.length) return "";
  const visibleItems = items.slice(0, MAX_TITLES_PER_SHELF);
  const countNote = items.length > visibleItems.length ? ` Showing ${visibleItems.length} of ${items.length}.` : "";
  return `<section class="shelf" id="${shelfId}"><div class="shelf-heading"><div><h2>${escapeHTML(title)}</h2><p>${escapeHTML(subtitle + countNote)}</p></div><button class="shelf-link" type="button" data-shelf="${shelfId}" aria-label="Scroll ${escapeHTML(title)} into view">Explore all →</button></div><div class="card-track">${visibleItems.map(cardMarkup).join("")}</div></section>`;
}

function emptyMarkup(title, description, showRetry = false) {
  return `<div class="empty-catalog"><h2>${escapeHTML(title)}</h2><p>${escapeHTML(description)}</p>${showRetry
    ? `<a class="api-setup-link" href="https://developer.themoviedb.org/docs/getting-started" target="_blank" rel="noopener noreferrer">API setup guide</a><button type="button" data-action="retry">Try again</button>`
    : `<button type="button" data-action="clear-filters">Show all titles</button>`}</div>`;
}

function renderCatalog() {
  const catalog = document.getElementById("catalog-content");
  if (catalogLoading) {
    catalog.innerHTML = `<div class="empty-catalog" role="status"><h2>Finding your next story</h2><p>Loading titles and details…</p></div>`;
    return;
  }
  if (catalogError) {
    const setupRequired = catalogError.message.includes("TMDB_READ_ACCESS_TOKEN");
    catalog.innerHTML = emptyMarkup(
      setupRequired ? "Set up catalog access" : "The catalog could not load",
      setupRequired ? "Add an API credential to the server environment to load real movie and series data." : catalogError.message,
      true,
    );
    return;
  }

  if (activeNav === "list") {
    catalog.innerHTML = catalogData.search.length
      ? shelfMarkup("Your list", `${catalogData.search.length} title${catalogData.search.length === 1 ? "" : "s"} saved for another time`, catalogData.search, "saved-stories")
      : emptyMarkup("Your list is ready for a story", "Tap + on any movie or series to save it here.");
  } else if (searchQuery.trim()) {
    catalog.innerHTML = catalogData.search.length
      ? shelfMarkup(`Results for “${searchQuery.trim()}”`, `${catalogData.search.length} title${catalogData.search.length === 1 ? " found" : "s found"}`, catalogData.search, "search-results")
      : emptyMarkup("No results found", "Try another title or search term.");
  } else if (activeGenre !== "All") {
    const selectedGenre = genreMap.get(Number(activeGenre)) || "Selected genre";
    catalog.innerHTML = catalogData.genre.length
      ? shelfMarkup(selectedGenre, `${mediaType === "tv" ? "Series" : "Films"} in this genre`, catalogData.genre, "genre-results")
      : emptyMarkup("No titles in this genre", "Choose another genre or come back later.");
  } else if (activeNav === "films") {
    catalog.innerHTML = [
      shelfMarkup("Trending films", "Movies trending this week.", catalogData.trending, "trending-films"),
      shelfMarkup("Popular films", "Popular movie picks.", catalogData.popular, "popular-films"),
    ].join("");
  } else if (activeNav === "series") {
    catalog.innerHTML = [
      shelfMarkup("Trending series", "TV series trending this week.", catalogData.trending, "trending-series"),
      shelfMarkup("Popular series", "Popular TV picks.", catalogData.popular, "popular-series"),
    ].join("");
  } else {
    catalog.innerHTML = [
      shelfMarkup("Trending now", "Movies people are talking about this week.", catalogData.trending, "trending-now"),
      shelfMarkup("Popular films", "Popular movie picks.", catalogData.popular, "popular-now"),
      shelfMarkup("Series worth a weekend", "TV series trending this week.", catalogData.series, "series-now"),
    ].join("");
  }
  if (!catalog.innerHTML) catalog.innerHTML = emptyMarkup("No titles to show", "Try another collection.");
}

function updateWatchlistCount() {
  document.getElementById("list-count").textContent = String(watchlist.length);
}

function setNavigation(nav) {
  activeNav = nav;
  activeGenre = "All";
  if (nav === "home" || nav === "films") mediaType = "movie";
  if (nav === "series") mediaType = "tv";
  searchQuery = "";
  document.getElementById("search-input").value = "";
  document.querySelectorAll(".nav-link").forEach((button) => {
    const selected = button.dataset.nav === nav;
    button.classList.toggle("active", selected);
    if (selected) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  loadCatalog();
}

function toggleWatchlist(movie) {
  const index = watchlist.findIndex((item) => item.id === movie.id && item.type === movie.type);
  if (index !== -1) {
    watchlist.splice(index, 1);
    toast(`Removed “${movie.title}” from your list.`);
  } else {
    watchlist.push({
      id: movie.id, type: movie.type, title: movie.title, overview: movie.overview,
      year: movie.year, genreIds: movie.genreIds,
      genres: movie.genres.length ? movie.genres : movie.genreIds.map((id) => genreMap.get(Number(id))).filter(Boolean),
      rating: movie.rating,
      posterUrl: movie.posterUrl, backdropUrl: movie.backdropUrl,
    });
    toast(`Added “${movie.title}” to your list.`);
  }
  persistWatchlist();
  updateWatchlistCount();
  if (activeNav === "list") loadCatalog();
  else renderCatalog();
}

function toast(message) {
  const region = document.getElementById("toast-region");
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  region.append(item);
  window.setTimeout(() => item.remove(), 3000);
}

function closeModal() {
  currentModalMovie = null;
  document.getElementById("modal-root").innerHTML = "";
}

function movieFor(id, type) {
  const collections = [catalogData.trending, catalogData.popular, catalogData.series, catalogData.search, catalogData.genre, watchlist];
  for (const collection of collections) {
    const found = collection.find((movie) => movie.id === id && movie.type === type);
    if (found) return found;
  }
  return null;
}

async function openDetails(movieId, type) {
  const movie = movieFor(movieId, type);
  if (!movie) return;
  currentModalMovie = movie;
  const root = document.getElementById("modal-root");
  root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="Title details"><button class="modal-close" type="button" aria-label="Close details">×</button><div class="empty-catalog" role="status"><h2>Loading title details…</h2></div></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", closeModal);
  root.querySelector(".modal-backdrop").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  try {
    const details = await fetchTmdb({ route: "details", type, id: movieId });
    if (currentModalMovie !== movie) return;
    const detailedMovie = normalizeMedia(details, type);
    detailedMovie.genres = (details.genres || []).map((genre) => genre.name).filter(Boolean);
    detailedMovie.runtime = details.runtime ? `${details.runtime} min` : details.number_of_seasons ? `${details.number_of_seasons} seasons` : "";
    currentModalMovie = detailedMovie;
    const image = detailedMovie.backdropUrl || detailedMovie.posterUrl;
    const saved = watchlist.some((item) => item.id === detailedMovie.id && item.type === detailedMovie.type);
    root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="movie-title"><button class="modal-close" type="button" aria-label="Close details">×</button><div class="player-screen"><div class="player-art">${image ? `<img src="${escapeHTML(image)}" alt="">` : ""}</div><div class="player-center"><strong>TITLE DETAILS</strong><span class="player-notice">ARCHIVE.ORG RIGHTS ARE DECLARED BY ITEM CONTRIBUTORS</span></div></div><div class="archive-availability" data-archive-status role="status">Checking Internet Archive for a rights-cleared full-length copy…</div><div class="archive-player" data-archive-player></div><div class="modal-info"><div><h2 id="movie-title">${escapeHTML(detailedMovie.title)}</h2><p>${escapeHTML(detailedMovie.overview)}</p><div class="modal-facts"><span class="modal-match">${detailedMovie.rating ? `${detailedMovie.rating}/10` : "Not rated"}</span><span>${escapeHTML(detailedMovie.year)}</span><span>${escapeHTML(detailedMovie.genres.join(", ") || genreText(detailedMovie))}</span><span>${escapeHTML(detailedMovie.runtime || (type === "tv" ? "Series" : "Film"))}</span></div></div><button class="button button-secondary" type="button" data-action="toggle-list" data-id="${detailedMovie.id}" data-type="${detailedMovie.type}">${saved ? "✓ In my list" : "+ My list"}</button></div></section></div>`;
    root.querySelector(".modal-close").addEventListener("click", closeModal);
    root.querySelector(".modal-backdrop").addEventListener("click", (event) => {
      if (event.target === event.currentTarget) closeModal();
    });
    root.querySelector("[data-action='toggle-list']").addEventListener("click", () => {
      toggleWatchlist(detailedMovie);
      const button = root.querySelector("[data-action='toggle-list']");
      const isSaved = watchlist.some((item) => item.id === detailedMovie.id && item.type === detailedMovie.type);
      button.textContent = isSaved ? "✓ In my list" : "+ My list";
    });
    root.querySelector(".modal-close").focus();
    loadWatchProviders(detailedMovie, type, root);
    loadArchiveAvailability(detailedMovie, type, root);
  } catch (error) {
    if (currentModalMovie !== movie) return;
    root.innerHTML = `<div class="modal-backdrop"><section class="modal about-modal" role="dialog" aria-modal="true"><button class="modal-close" type="button" aria-label="Close details">×</button><h2>Could not load title details</h2><p>${escapeHTML(error.message)}</p></section></div>`;
    root.querySelector(".modal-close").addEventListener("click", closeModal);
  }
}

function browserRegion() {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale || navigator.language || "";
  return locale.match(/[-_]([a-z]{2})(?:$|[-_])/i)?.[1].toUpperCase() || "US";
}

function regionName(code) {
  try {
    return new Intl.DisplayNames([navigator.language], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}

function providerMarkup(provider) {
  if (!provider || typeof provider.provider_name !== "string" || !provider.provider_name) return "";
  const logo = typeof provider.logo_path === "string" && provider.logo_path.startsWith("/")
    ? `${IMAGE_BASE}w92${provider.logo_path}`
    : "";
  return `<span class="watch-provider">${logo ? `<img src="${escapeHTML(logo)}" alt="" loading="lazy" />` : ""}<span>${escapeHTML(provider.provider_name)}</span></span>`;
}

function safeProviderLink(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function renderWatchProviders(data, status) {
  const results = data?.results && typeof data.results === "object" ? data.results : {};
  const regions = Object.keys(results)
    .filter((code) => /^[A-Z]{2}$/.test(code) && results[code] && typeof results[code] === "object")
    .sort((a, b) => regionName(a).localeCompare(regionName(b)));
  if (!regions.length) {
    status.textContent = "TMDb currently lists no official streaming, rental, or purchase options for this title.";
    return;
  }

  const requestedRegion = browserRegion();
  const selectedRegion = regions.includes(requestedRegion) ? requestedRegion : regions.includes("US") ? "US" : regions[0];
  const categories = [
    ["flatrate", "Streaming"],
    ["free", "Free"],
    ["ads", "With ads"],
    ["rent", "Rent"],
    ["buy", "Buy"],
  ];
  const options = regions.map((code) => `<option value="${code}" ${code === selectedRegion ? "selected" : ""}>${escapeHTML(regionName(code))}</option>`).join("");

  function renderRegion(region) {
    const regionData = results[region];
    const groups = categories.map(([key, label]) => {
      const providers = Array.isArray(regionData[key]) ? regionData[key].map(providerMarkup).filter(Boolean) : [];
      return providers.length
        ? `<div class="watch-provider-group"><strong>${label}</strong><div class="watch-provider-list">${providers.join("")}</div></div>`
        : "";
    }).filter(Boolean).join("");
    const link = safeProviderLink(regionData.link);
    status.innerHTML = `<div class="watch-provider-heading"><div><strong>Where to watch</strong><small>Availability only; playback opens with the provider.</small></div><label>Country<select data-provider-region aria-label="Country for watch availability">${options}</select></label></div>${groups || `<p class="watch-provider-empty">TMDb has no provider options listed for ${escapeHTML(regionName(region))}.</p>`}${link ? `<a class="watch-provider-link" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">View all options on TMDb ↗</a>` : `<p class="watch-provider-empty">TMDb did not provide a watch-options link for this country.</p>`}`;
    status.querySelector("[data-provider-region]").addEventListener("change", (event) => renderRegion(event.target.value));
  }

  renderRegion(selectedRegion);
}

async function loadWatchProviders(movie, type, root) {
  const status = root.querySelector("[data-watch-provider-status]");
  try {
    const data = await fetchTmdb({ route: "providers", type, id: movie.id });
    if (currentModalMovie !== movie) return;
    renderWatchProviders(data, status);
  } catch (error) {
    if (currentModalMovie !== movie) return;
    status.textContent = `Official watch options could not be loaded: ${error.message}`;
  }
}

async function loadArchiveAvailability(movie, type, root) {
  const status = root.querySelector("[data-archive-status]");
  if (type !== "movie") {
    status.textContent = "Full-length film playback is available for movies, not TV series.";
    return;
  }
  if (!/^\d{4}$/.test(movie.year)) {
    status.textContent = "An exact release year is needed to check Archive.org safely.";
    return;
  }

  try {
    const result = await fetchApi("/api/archive", { title: movie.title, year: movie.year });
    if (currentModalMovie !== movie) return;
    const film = result.film;
    if (!film) {
      status.textContent = "No exact, rights-cleared Archive.org video was found for this title and year.";
      return;
    }
    const attribution = film.creator ? `Shared by ${escapeHTML(film.creator)}` : "Shared by an Internet Archive contributor";
    status.innerHTML = `<div><strong>Available on Internet Archive</strong><p>${attribution} · <a href="${escapeHTML(film.license.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(film.license.name)}</a></p><p>Confirm the item and its rights on <a href="${escapeHTML(film.itemUrl)}" target="_blank" rel="noopener noreferrer">Archive.org</a>.</p></div><button class="button button-primary" type="button" data-action="play-archive">Watch full film</button>`;
    status.querySelector("[data-action='play-archive']").addEventListener("click", () => {
      const player = root.querySelector("[data-archive-player]");
      player.innerHTML = `<iframe src="${escapeHTML(film.embedUrl)}" title="Watch ${escapeHTML(film.title)} on Internet Archive" allow="fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
    });
  } catch (error) {
    if (currentModalMovie !== movie) return;
    status.textContent = `Archive.org availability check failed: ${error.message}`;
  }
}

function showAbout() {
  const root = document.getElementById("modal-root");
  root.innerHTML = `<div class="modal-backdrop"><section class="modal about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title"><button class="modal-close" type="button" aria-label="Close dialog">×</button><h2 id="about-title">About NOVA</h2><p>Discover movies and series, build a personal watchlist, and check for eligible Archive.org films. Archive.org rights are declared by item contributors, so check the source item before watching.</p><button class="button button-primary" id="about-close" type="button">Back to discovery</button></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", closeModal);
  root.querySelector("#about-close").addEventListener("click", closeModal);
  root.querySelector(".modal-backdrop").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  root.querySelector(".modal-close").focus();
}

function syncProfileButton() {
  const name = profile?.name || "Your profile";
  document.getElementById("profile-label").textContent = name;
  document.getElementById("profile-avatar").textContent = Array.from(name)[0]?.toUpperCase() || "N";
  document.getElementById("profile-button").setAttribute("aria-label", `Edit profile for ${name}`);
}

function renderOnboarding() {
  const root = document.getElementById("onboarding-root");
  const nameSlide = `<label class="onboarding-field" for="profile-name">Your name<input id="profile-name" type="text" name="name" value="${escapeHTML(profileDraft.name)}" maxlength="40" autocomplete="name" placeholder="What should we call you?" required /></label><p class="onboarding-hint">This profile stays in this browser. No password or Google account needed.</p>`;
  const genreSlide = `<div class="genre-options" role="radiogroup" aria-label="Preferred movie genre">${PREFERRED_GENRES.map((genre) => `<button class="genre-option ${profileDraft.preferredGenre === genre.value ? "selected" : ""}" type="button" role="radio" aria-checked="${profileDraft.preferredGenre === genre.value}" data-profile-genre="${escapeHTML(genre.value)}">${escapeHTML(genre.name)}</button>`).join("")}</div><p class="onboarding-hint">Choose one. We’ll use it to tailor your starting collection.</p>`;
  const privacySlide = `<div class="policy-reader" data-policy-reader tabindex="0" aria-label="Privacy notice. Read to the end to continue."><p><strong>What stays here</strong>Your name, preferred genre and watchlist are saved in this browser. Your name is not sent with catalog, watch-provider or film availability requests. There is no account, password or cloud sync.</p><p><strong>What gets shared</strong>Your selected genre, searches, and title IDs and types for details and official watch-provider lookups pass through NOVA’s server to TMDb; poster images load from TMDb directly. Film availability checks send the title and year through NOVA’s server to Internet Archive, whose player is embedded when available. NOVA also loads its Manrope font from Google Fonts. These services and NOVA’s host may receive request or connection data and handle it under their own privacy policies.</p><p><strong>Your choice</strong>You can change your profile from the button in the top bar. Clearing NOVA’s site data in this browser removes your saved profile and watchlist.</p></div><p class="policy-read-status" data-policy-read-status aria-live="polite">Scroll to the end of this notice to enable consent.</p><label class="consent-option"><input id="profile-consent" type="checkbox" disabled /><span>I’ve read and agree to this privacy notice.</span></label>`;
  const stepContent = [
    { title: "Welcome to NOVA", description: "Let’s set up your personal profile.", content: nameSlide },
    { title: "What do you like to watch?", description: "Choose the genre you reach for first.", content: genreSlide },
    { title: "Your privacy, in plain language", description: "Please read this short notice before continuing.", content: privacySlide },
  ][onboardingStep];
  const progress = [0, 1, 2].map((step) => `<span class="${step <= onboardingStep ? "active" : ""}"></span>`).join("");
  const backButton = onboardingStep > 0
    ? `<button class="onboarding-back" type="button" data-onboarding-action="back">Back</button>`
    : editingProfile
      ? `<button class="onboarding-back" type="button" data-onboarding-action="cancel">Cancel</button>`
      : `<span></span>`;
  const nextButton = onboardingStep === 2
    ? `<button class="button button-primary" type="button" data-onboarding-action="finish" disabled>Agree & finish</button>`
    : `<button class="button button-primary" type="button" data-onboarding-action="next" ${onboardingStep === 1 && !profileDraft.preferredGenre ? "disabled" : ""}>Continue</button>`;

  root.innerHTML = `<div class="onboarding-backdrop"><section class="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><header class="onboarding-header"><a class="brand" href="#" aria-label="NOVA home">NOVA</a><span>PROFILE SETUP</span></header><div class="onboarding-progress" aria-label="Step ${onboardingStep + 1} of 3">${progress}</div><div class="onboarding-slide"><p class="onboarding-step">STEP 0${onboardingStep + 1} / 03</p><h1 id="onboarding-title" tabindex="-1">${stepContent.title}</h1><p class="onboarding-description">${stepContent.description}</p>${stepContent.content}<p class="onboarding-error" id="onboarding-error" role="alert"></p><footer class="onboarding-actions">${backButton}${nextButton}</footer></div></section></div>`;
  document.body.classList.add("onboarding-open");
  (root.querySelector("#profile-name") || root.querySelector("#onboarding-title")).focus();

  const policyReader = root.querySelector("[data-policy-reader]");
  if (policyReader) {
    privacyRead = false;
    policyReader.addEventListener("scroll", updatePrivacyReadState);
    requestAnimationFrame(updatePrivacyReadState);
  }
}

function updatePrivacyReadState() {
  const root = document.getElementById("onboarding-root");
  const reader = root.querySelector("[data-policy-reader]");
  if (!reader || reader.scrollTop + reader.clientHeight < reader.scrollHeight - 3) return;
  privacyRead = true;
  root.querySelector("#profile-consent").disabled = false;
  root.querySelector("[data-policy-read-status]").textContent = "You’ve reached the end. You can now consent.";
}

function startOnboarding(edit = false) {
  profileDraft = profile
    ? { name: profile.name, preferredGenre: profile.preferredGenre }
    : { name: "", preferredGenre: "" };
  onboardingStep = 0;
  editingProfile = edit;
  renderOnboarding();
}

function closeOnboarding() {
  document.getElementById("onboarding-root").innerHTML = "";
  document.body.classList.remove("onboarding-open");
  editingProfile = false;
  document.getElementById("profile-button").focus();
}

function finishOnboarding() {
  const consent = document.getElementById("profile-consent");
  if (!privacyRead || !consent?.checked) return;
  const savedProfile = {
    name: profileDraft.name.trim(),
    preferredGenre: profileDraft.preferredGenre,
    policyVersion: PRIVACY_POLICY_VERSION,
    acceptedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(savedProfile));
  } catch (error) {
    console.error("Could not save the NOVA profile in this browser.", error);
    document.getElementById("onboarding-error").textContent = "Your profile could not be saved in this browser. Check available storage and try again.";
    return;
  }
  const wasEditing = editingProfile;
  profile = { name: savedProfile.name, preferredGenre: savedProfile.preferredGenre };
  preferredGenrePending = true;
  closeOnboarding();
  syncProfileButton();
  toast(wasEditing ? "Your profile has been updated." : "Your NOVA profile is ready.");
  setNavigation("home");
}

document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => setNavigation(button.dataset.nav)));

document.getElementById("profile-button").addEventListener("click", () => startOnboarding(true));

document.getElementById("onboarding-root").addEventListener("click", (event) => {
  const genreButton = event.target.closest("[data-profile-genre]");
  if (genreButton) {
    profileDraft.preferredGenre = genreButton.dataset.profileGenre;
    renderOnboarding();
    Array.from(document.querySelectorAll("[data-profile-genre]"))
      .find((button) => button.dataset.profileGenre === profileDraft.preferredGenre)?.focus();
    return;
  }
  const action = event.target.closest("[data-onboarding-action]")?.dataset.onboardingAction;
  if (action === "cancel") {
    closeOnboarding();
  } else if (action === "back") {
    onboardingStep -= 1;
    renderOnboarding();
  } else if (action === "next") {
    if (onboardingStep === 0) {
      const nameInput = document.getElementById("profile-name");
      profileDraft.name = nameInput.value.trim();
      if (!profileDraft.name) {
        nameInput.setCustomValidity("Enter your name to continue.");
        nameInput.reportValidity();
        nameInput.setCustomValidity("");
        return;
      }
    }
    if (onboardingStep === 1 && !profileDraft.preferredGenre) return;
    onboardingStep += 1;
    renderOnboarding();
  } else if (action === "finish") {
    finishOnboarding();
  }
});

document.getElementById("onboarding-root").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && editingProfile) {
    closeOnboarding();
    return;
  }
  if (event.target.matches("[data-profile-genre]") && ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    const options = Array.from(document.querySelectorAll("[data-profile-genre]"));
    const index = options.indexOf(event.target);
    const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + delta + options.length) % options.length;
    options[nextIndex].click();
    return;
  }
  if (event.key === "Tab") {
    const root = document.getElementById("onboarding-root");
    const focusable = Array.from(root.querySelectorAll("a[href], button:not(:disabled), input:not(:disabled)"));
    if (!focusable.length) return;
    if (event.shiftKey && document.activeElement === focusable[0]) {
      event.preventDefault();
      focusable.at(-1).focus();
    } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
      event.preventDefault();
      focusable[0].focus();
    }
  }
});

document.getElementById("onboarding-root").addEventListener("change", (event) => {
  if (event.target.id === "profile-consent") {
    document.querySelector("[data-onboarding-action='finish']").disabled = !event.target.checked;
  }
});

document.getElementById("genre-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-genre]");
  if (!button) return;
  activeGenre = button.dataset.genre;
  activeNav = "home";
  searchQuery = "";
  document.getElementById("search-input").value = "";
  mediaType = mediaType === "tv" ? "tv" : "movie";
  document.querySelectorAll(".nav-link").forEach((nav) => {
    const selected = nav.dataset.nav === "home";
    nav.classList.toggle("active", selected);
    if (selected) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  });
  loadCatalog();
  document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("catalog-content").addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (actionButton) {
    if (actionButton.dataset.action === "toggle-list") {
      const movie = movieFor(actionButton.dataset.id, actionButton.dataset.type);
      if (movie) toggleWatchlist(movie);
    } else if (actionButton.dataset.action === "details") {
      openDetails(actionButton.dataset.id, actionButton.dataset.type);
    } else if (actionButton.dataset.action === "retry") {
      loadCatalog();
    } else if (actionButton.dataset.action === "clear-filters") {
      activeGenre = "All";
      searchQuery = "";
      document.getElementById("search-input").value = "";
      setNavigation("home");
    }
    return;
  }
  const shelfLink = event.target.closest("[data-shelf]");
  if (shelfLink) {
    const track = document.querySelector(`#${CSS.escape(shelfLink.dataset.shelf)} .card-track`);
    track?.scrollBy({ left: track.clientWidth * 0.75, behavior: "smooth" });
  }
});

document.getElementById("search-input").addEventListener("input", (event) => {
  searchQuery = event.currentTarget.value;
  activeGenre = "All";
  activeNav = "home";
  document.querySelectorAll(".nav-link").forEach((nav) => {
    const selected = nav.dataset.nav === "home";
    nav.classList.toggle("active", selected);
    if (selected) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  });
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(loadCatalog, searchQuery.trim() ? 300 : 0);
});

document.getElementById("search-input").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.currentTarget.value = "";
    searchQuery = "";
    window.clearTimeout(searchTimer);
    loadCatalog();
    event.currentTarget.blur();
  }
  if (event.key === "Enter") document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
  if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
    event.preventDefault();
    document.getElementById("search-input").focus();
  }
});

document.getElementById("explore-catalog").addEventListener("click", () => {
  document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.getElementById("about-button").addEventListener("click", showAbout);
document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.hasAttribute("data-tmdb-image")) return;
  const placeholder = document.createElement("span");
  placeholder.className = image.closest(".mosaic-card") ? "mosaic-placeholder" : "poster-placeholder";
  image.replaceWith(placeholder);
}, true);

updateWatchlistCount();
syncProfileButton();
heroMarkup([]);
if (profile) loadCatalog();
else startOnboarding();
