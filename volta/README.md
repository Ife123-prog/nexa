# Volta

Volta is a local-first, multi-sport fixture and official broadcaster guide. It combines daily events with TV listings from TheSportsDB, filters by sport, league and broadcaster country, and links recognized channels to their official websites. Fixture cards open an in-app watch page that reports streaming unavailable until an authorized provider is connected. The league catalogue is loaded from TheSportsDB and filtered by the selected sport. It does not host, scrape, or embed live streams.

## Run locally

Requires Node.js 20 or newer. From this folder:

```sh
npm start
```

Open `http://localhost:4179`. The server uses TheSportsDB's public development key by default. To use a different key, set `SPORTSDB_API_KEY` in the environment or in an ignored `.env.local` file.

## Data and publishing

TheSportsDB supplies the daily fixtures, scores, TV schedule, team suggestions and league catalogue. Its free API is intended for development and testing and has limited results, including a limited league catalogue and a three-event daily schedule limit, plus a 30-request-per-minute limit. Volta supplements the free catalogue with selected major leagues across sports and loads the provider's sport-filtered league directory when a sport is selected. NBA fixtures are queried separately so the daily event cap is less likely to hide them. Team suggestions search TheSportsDB after two characters, with a short debounce and five-minute cache. Set a Premium `SPORTSDB_API_KEY` in `.env.local` to load the complete league catalogue. The page indicates when the free-key catalogue is limited. The `Next 7 days` control loads upcoming fixtures for the selected league, starting from the chosen date, with one daily schedule request per date. TheSportsDB's current terms require a Premium or Business plan before publishing an app-store app; check its current terms and plan limits before any public launch. Frequent two-minute live-score updates are a paid feature. Volta therefore presents the feed as potentially delayed or incomplete and does not promise real-time coverage.

Broadcaster availability varies by event and country. Channel names are shown when the data feed supplies them; only recognized broadcaster names get a direct official-site link. Those links may still be geo-restricted or may not carry a particular event.

## Tests

```sh
npm test
```

The API proxy keeps the upstream URL fixed, validates the requested date, caches responses briefly, and never sends an API key to the browser.
