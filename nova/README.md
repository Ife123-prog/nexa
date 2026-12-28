# NOVA

**Author:** Ife

NOVA is a responsive movie and TV discovery prototype. Catalog titles, descriptions, release dates, ratings, genres and artwork come from TMDb. Users can search and filter the catalog and save a watchlist in their browser. Eligible full-length movies are embedded from Internet Archive.

## Run locally

1. Create a TMDb account and generate an API Read Access Token or v3 API key in your TMDb account settings.
2. Copy `.env.example` to `.env.local` and add the credential:

   ```sh
   cp .env.example .env.local
   ```

   Add the value to the matching `TMDB_READ_ACCESS_TOKEN` or `TMDB_API_KEY` entry. `.env.local` is git-ignored.
3. Start the local server:

   ```sh
   npm start
   ```

4. Open `http://localhost:4176`.

The local server reads the credential from `.env.local` and proxies catalog requests through `/api/movies`. The browser never receives the credential. Without a credential, NOVA shows a setup message instead of sample or fictional titles.

## Deploy to Vercel

Import the `nova` folder as a Vercel project. Add `TMDB_READ_ACCESS_TOKEN` (preferred) or `TMDB_API_KEY` as a server-side Environment Variable in the Vercel project settings, then redeploy. The `api/movies.js` serverless function proxies requests to TMDb; do not put credentials in frontend JavaScript or commit them to the repository.

## Catalog and attribution

Discover, Films and Series use TMDb trending, popular, search, genre and title-detail endpoints. Each shelf shows at most six titles as portrait cards. The genre bar shows at most ten options, including All. My list is stored locally in the current browser.

On first visit, a three-step profile setup asks for a name, one preferred genre and consent to a short privacy notice. The profile and watchlist are saved in the current browser; this is not an account or authentication system. The preferred genre and searches are sent through the server to the catalog provider, poster art loads directly from TMDb, and film availability checks send a title and year to Internet Archive. The page also loads Manrope from Google Fonts. The profile can be edited from the top-bar profile button.

When opening a movie, NOVA searches Internet Archive for an exact title/year match. It only offers the Archive player when the item metadata declares Public Domain, CC0, CC BY or CC BY-SA rights and contains a substantial video file. Non-commercial, unclear and unmatched items are not made playable. Rights metadata is supplied by the Archive item contributor, so check the linked item and license before watching. The player is embedded from Archive.org; NOVA does not host or copy the video.

The interface shows the official TMDb logo and the required attribution notice once in the footer: “This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.” See [TMDb API terms](https://www.themoviedb.org/api-terms-of-use) for API and branding requirements.

## Limitations

This is a discovery frontend, not a production streaming service. It has no user accounts, shared watchlists, payments or DRM. TMDb metadata and artwork do not grant rights to stream titles. Archive.org availability depends on its items and rights declarations; verify each item before use. Secure appropriate distribution rights and add reviewed authentication, privacy, payments, content delivery, security and accessibility before launching a streaming service.

## Test

```sh
npm test
```
