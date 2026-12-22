# Adding a watch source ("provider")

## Community streaming

### Instant play

The default **Instant play** tab embeds `https://megaplay.buzz/stream/ani/{anilistId}/{episode}/{sub|dub}`, the fallback used in Kitsune's watch player. Sub/dub choice is remembered across episodes. The `s=N` query selects the provider's numbered server; `autoplay=0|1` hints the player. This is a third-party iframe, not a bundled video server. The provider has rejected sandboxed embeds, so it defaults to an unsandboxed iframe (the normal cross-origin boundary still applies). An optional popup-protection button adds a sandbox that blocks new windows and top-level navigation but may break this provider: GitHub Pages does not fetch or proxy its video, so browser CORS is not needed for the embed.

**Enhanced mode:** before falling back to the embed, Neurem tries to read the provider's episode page and `getSources` JSON directly (or through the optional `instantProxy` deployment of `streaming/worker.js`). When that works — or when the worker is deployed — the raw stream plays in Neurem's built-in player with the provider's own subtitle tracks (reliable captions), intro/outro markers (skip intro + auto-skip), and outro-aware auto-next. The worker's `/instant` endpoint decrypts the source payload, mints CDN tokens at fetch time and proxies captions through the signed `/media` endpoint. Direct browser access depends on the provider's CORS headers; when it is blocked, the embed is used and captions stay under the provider's control. Its operator controls availability, content and embedding; autoplay, subtitle/dub coverage, network access, regional blocks, third-party cookies and browser support may vary. If it does not load, use another source tab.

### Additional episode-player embeds

SupaPlay (`/stream/ani/{id}/{episode}/{sub|dub}`), AniEmbed (`/e/{id}/{episode}?lang=sub|dub`), Movies Nexus (`/anime/{id}/{episode}/{sub|dub}`), MegaVid (`/ani/{id}/{episode}/{sub|dub}`), VidNest (`/anime/{id}/{episode}/{sub|dub}`), Zokoanime (`/stream/anilist/{id}/{episode}/{sub|dub}`) and Shonen (`/embed/anilist/{id}/{episode}?language=sub|dub&parentOrigin=…`) are separate episode-player iframe endpoints. They are sandboxed without popup or top-level navigation permissions. Source selection and audio are mock-tested. A Pages-origin CI probe observed progress for one SupaPlay episode; no video progress was observed for AniEmbed or Movies Nexus, which are labelled “may not work” and listed last. Neurem watches each embed: a server that never answers is marked failed and handled by the automatic source failover (quick-switch buttons plus a cancellable countdown to the next untried tab). Non-blocking CI probes attempt playback of one sampled episode inside the same sandbox; a failed probe does not establish universal failure, nor does a pass guarantee other episodes, regions, or ad-free behavior. The providers control their content, availability and player behavior.

### Open-source episode players added in the Obsidian Cinema release

These tabs are always listed (subject to the title having an AniList entry) and are built from public/open-source embed contracts. Each is a third-party cross-origin player; none of its media is proxied or hosted by Neurem. Availability, ads, regional blocks and episode coverage are controlled by each provider.

| Tab | Key | URL shape | Sandbox / notes |
| --- | --- | --- | --- |
| **VidLink** | MAL ID | `https://vidlink.pro/anime/{malId}/{ep}/{sub\|dub\|hindi}?fallback=true&nextbutton=true&…` | Sandboxed. Uses the AniList→MAL cross-ID (AniZip or AniList `idMal`); offers Sub, Dub and Hindi plus optional autoplay/colors/startAt. |
| **Strm.cx** | AniList ID | `https://strm.cx/stream/anilist/{id}/{ep}/{sub\|hsub\|ssub\|dub}?color=…&autoplay=0\|1&start=…` | Sandboxed (`allow-scripts allow-same-origin allow-forms allow-presentation`, no popups or top-level navigation). Four selectable tracks: Sub, Hardsub, Softsub and Dub; the track choice is remembered. Once loaded, the page connects to the player over a `MessageChannel` using the documented `strmcx/v1` host protocol (progress/completion sync back to Neurem, fullscreen requests, key forwarding) without calling the provider's availability API from the browser. |
| **Ani.pm** | AniList ID | `https://ani.pm/embed/ani/{id}/{ep}/{sub\|dub}` (+ `hardsub=1`) | Defaults to an unsandboxed iframe because Ani.pm checks `document.domain` and refuses sandboxed embeds (like Instant play); an optional popup-protection toggle is offered. |
| **BabaStream** | MAL ID | `https://babastream.top/embed/{malId}/{ep}/{sub\|dub}` | Sandboxed; MAL-keyed so it needs the title's MAL cross-ID. |
| **4Animo** | AniList ID | `https://cdn.4animo.xyz/embed/ani/{id}/{ep}/{sub\|dub}?k=1` | Embed fallback; when the optional streaming worker is configured, the **4Animo** tab first requests `/4animo` for a direct HLS/MP4 stream with subtitles and intro/outro markers for the built-in player. |
| **VidNest · Pahe** | AniList ID | `https://vidnest.fun/animepahe/{id}/{ep}/{sub\|dub}` | Sandboxed; AnimePahe-style route on VidNest. |
| **AniLink** | AniList ID | `https://anilink.cc/watch/{id}/{ep}?variant={sub\|dub}` | Sandboxed. |

### Automatic source failover

Neurem watches the active source so a dead server does not end the viewing session. A sandboxed or plain embed whose iframe has not loaded within 15 seconds triggers the watchdog, and a fatal error from the built-in player (HLS/network/media failure, not a browser autoplay block) is treated the same way. The failed tab is marked with a warning icon and “failed earlier” tooltip, and a notice appears with quick-switch buttons plus a cancellable countdown that moves to the next untried source automatically. **Stay here** or picking any tab cancels the switch; selecting a tab clears its failed mark. Autoplay refusals (“Playback could not start”) never count as a provider failure, and live provider availability remains outside Neurem's control. The embedded players are not end-to-end verified for every title, region or episode; the existing CI probe/mocks cover URL construction, failover wiring and watch-tab behaviour.

### Watch room player upgrades

The built-in player (enhanced Instant play, 4Animo worker streams, AniPub/AniZone/etc. direct sources) remembers playback speed in `localStorage` (`nx:speed`), shows intro/outro spans on the seek bar when AniSkip or provider markers are available, supports touch double-tap on the left/right half of the video to seek ∓10 seconds (with an on-screen flash), and shows an ended overlay with **Replay** and **Next episode** buttons alongside the existing cancellable auto-next countdown. Replay cancels any pending auto-next; the watch page clears provider state whenever the source changes. These are client-side conveniences and do not change what any provider streams.

### Open-source aggregator APIs (maintainer-configured)

#### Anivexa-API (`anivexaApi`)

[Anivexa-API](https://github.com/walterwhite-69/Anivexa-API) is an open-source multi-provider aggregator. Set `anivexaApi` in `js/config.js` to a separately hosted HTTPS deployment (CORS enabled for your Pages origin). Neurem's **Anivexa** tab speaks the same Kitsune-compatible API contract (`js/api/kitsune.js`):

- `GET {base}/episodes/{anilistId}` — provider episode index (`providers[slug].episodes[sub|dub]`)
- `GET {base}/watch/{provider}/{anilistId}/{sub|dub}/{provider}-{episode}` — stream listings (`streams` / `sources`, subtitles, downloads)
- `GET {base}/proxy?url=…` — optional media proxy using the same restricted `publicMediaUrl` validator (public HTTPS only)

The adapter recognises 14 providers: `anihq`, `pahenime`, `animesalt`, `animeheaven`, `mmani`, `reanime`, `anikoto`, `animegg`, `animenosub`, `anizone`, `kaa`, `animedunya`, `animeonsen`, `anipm` (overlapping names reuse the same Kitsune slug). Stream URLs and subtitle tracks are validated through `publicMediaUrl` and multi-language subtitles are normalised before mounting in the built-in player. If the deployment returns HLS/MP4 with CORS-permitted sources they play directly; otherwise fall back to another tab. The tab is hidden until `anivexaApi` is non-empty; nothing is deployed by this repository.

#### HiAnime-API (`hianimeApi`)

[hianime-api](https://github.com/ryanwtf7/hianime-api) is an open-source REST wrapper for HiAnime/Aniwatch. Set `hianimeApi` in `js/config.js` to a CORS-enabled HTTPS deployment. The **HiAnime** tab (`js/api/hianime.js`) calls:

- `GET /api/v2/hianime/search?q=…`
- `GET /api/v2/hianime/anime/{animeId}/episodes`
- `GET /api/v2/hianime/episode/servers?animeEpisodeId=…`
- `GET /api/v2/hianime/episode/sources?animeEpisodeId=…&server=hd-1&category=sub|dub|raw`

Sources (HLS/MP4), subtitle tracks, intro/outro markers and Referer are normalised; media URLs must pass `publicMediaUrl` (public HTTPS, no credentials/IPs/non-standard ports) and the worker/proxy requirements are the same as other direct-stream providers (CORS and Referer handling are controlled by the deployment). The tab is hidden until configured.

### Companion open-source APIs (client-side, no config)

These work directly from GitHub Pages, are optional and fail soft (the page remains usable if they are down):

- **AniZip** (`api.ani.zip/mappings?anilist_id=…`, from [Fribb/anime-lists](https://github.com/Fribb/anime-lists)) — episode titles, thumbnails, overviews, air dates, runtimes and AniList→MAL/Kitsu/AniDB/TMDB/IMDb cross-IDs. Used by the watch page episode overview card, sidebar episode titles and MAL-keyed players (VidLink, BabaStream), and by AniSkip.
- **AniSkip** (`api.aniskip.com/v2/skip-times/{malId}/{ep}?types[]=op&types[]=ed…`, from [lexesjan/aniskip](https://github.com/lexesjan/aniskip)) — community opening/ending intervals. Used for the Skip intro pill, auto-skip, outro skip and the `#aniskip-pill` badge.
- **trace.moe** (`api.trace.moe/search?anilistInfo`, from [soruly/trace.moe](https://github.com/soruly/trace.moe)) — visual scene search from an uploaded image (POST, ≤25 MB) or HTTPS image URL. The Scene finder modal filters adult results unless the local 18+ setting is enabled and links matches to `#/watch/{anilistId}/{episode}`.

Requests are sent directly with `credentials: 'omit'` and cached (AniZip 30 min, AniSkip 2 h). No API keys are embedded.

### AnimeGG provider (adapted from Kitsune)

`streaming/worker.js` implements a small, separately deployed Cloudflare Worker. The search, series/episode parsing and stream extraction are adapted from Kitsune's AnimeGG provider at commit `cd05752f01d3365fdd5a600445703084383f3c78`; the MIT notice is in `streaming/LICENSE.kitsune`. This is one Kitsune provider, not the entire Kitsune app or all of its providers. Neurem does not contact the Kitsune website for this provider.

GitHub Pages cannot execute the worker. To use it with Pages:

1. Have a Cloudflare account with Workers enabled and Node.js 20 or newer. Set `ALLOWED_ORIGINS` in `streaming/wrangler.toml` to your Pages origin (for this repo, `https://nuerem.github.io`; no `/neurem` or trailing slash). Additional origins can be comma-separated.
2. From the repo root, authenticate Wrangler and deploy:
   ```sh
   npx wrangler login
   npx wrangler deploy --config streaming/wrangler.toml
   npx wrangler secret put TOKEN_SECRET --config streaming/wrangler.toml
   ```
   Supply a random secret of at least 32 characters to the secret prompt; do not commit it. For example, generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
3. The site maintainer sets `streamWorker` in `js/config.js` to the HTTPS worker URL and redeploys the site. Once configured, viewers can select **AnimeGG** or **Senshi** without entering a URL.

The worker fetches provider HTML, issues time-limited signed URLs for sources, and proxies MP4 or HLS manifests, keys, segments and range requests. The token secret is required; arbitrary client-supplied proxy URLs are not accepted. The worker rejects literal IPs, credentials, local hostnames, non-HTTPS URLs and non-standard ports; provider pages and signed HLS manifests still determine which upstream domains it contacts. Origin checks are not authentication: configure Cloudflare access controls, rate limits and usage limits as appropriate for your deployment. Provider HTML, mirrors, CORS, URLs, availability and episode numbering can change. Some HLS formats or servers may not work; live provider access was not tested in this sandbox.

### AnimeHeaven & AniZone (streaming worker)

The same `streamWorker` deployment also exposes:

- `/animeheaven/search?q=…`, `/animeheaven/series?id=…`, `/animeheaven/watch?key=…` — searches AnimeHeaven, parses the series episode list and resolves a direct MP4 stream for the built-in player. Enabled automatically when `streamWorker` is configured (tab **AnimeHeaven**).
- `/anizone/search?q=…`, `/anizone/series?slug=…`, `/anizone/watch?slug=…&episode=…` — AniZone search, episode list and an HLS stream plus multi-language subtitle tracks. Enabled automatically when `streamWorker` is configured (tab **AniZone**).
- `/4animo?anilist=…&episode=…&audio=sub|dub` — enhanced 4Animo stream with captions and intro/outro markers (the 4Animo embed remains available without the worker).

The parsers in `streaming/worker.js` are adapted from Anivexa-API conventions (see upstream acknowledgements there). Redeploy the worker to pick them up. Provider HTML, mirrors and availability can change without notice; the worker's SSRF protections and signed media proxy still apply.

### Senshi mirrors (adapted from Kitsune)

The same worker exposes `/senshi?mal={id}&episode={number}&audio=sub|dub`, fetching Senshi's episode-embeds endpoint and returning validated HTTPS links for the `url`, `server2`, and `serverFM` fields (Senshi, StreamNin, and FileMoon). The watch tab looks up the title's AniList-provided MyAnimeList ID and lets users select returned mirrors. Update/redeploy the worker to use it; the repo does not include a hosted worker. Embed permissions, ads, CORS and subtitle/audio availability are controlled by the mirror. A GitHub Actions request to Senshi for a sample episode returned HTTP 403 without a CORS header; a deployed worker or other network may behave differently, but neither mirror playback nor bypass has been verified. These are embed fallbacks, not Kitsune's VidCloud stream extractor.

### More servers: compatible provider API

When configured by the site maintainer in `js/config.js`, the **More servers** tab speaks the Kitsune-compatible provider API contract: `/episodes/{anilistId}`, `/watch/{provider}/{anilistId}/{sub|dub}/{provider}-{episode}`, and `/proxy`. It displays reported providers and their individual mirrors and uses the configured API's proxy for HLS/MP4. The API base must be a trusted HTTPS URL ending in `/api`; viewers do not enter it. Nothing in this tab embeds the upstream website.

The adapter recognizes all 12 providers listed below, plus the 14 Anivexa-API provider slugs (see above), but this repository does **not** contain or host their full server-side extractors. The API must already be separately deployed and must allow your Pages origin with CORS; its proxy and providers need their own access controls, network protections and rate limits. The upstream proxy accepts arbitrary URLs and must not be exposed publicly without hardening. Media URLs, required headers, encrypted playlists, ads and subtitles vary; this frontend forwards a referer and playlist key but not arbitrary provider headers, so some streams may fail. Provider discovery and switching are mock-tested only. Without a compatible backend, use Instant play.

### MKissa anime and manga

When a backend is configured, the **MKissa** tab selects MKissa on the compatible provider API and uses its filtered `/episodes/mkissa/{anilistId}?map=false` endpoint. It understands MKissa's `sources` response, including extracted HLS/MP4 and supported embed mirrors. This is a frontend adapter, **not** an MKissa server: a separately hosted, CORS-enabled, hardened API with MKissa support and a working proxy is required. No MKissa backend is deployed by this repository, so the tab is hidden and real MKissa playback has not been verified. A public Anivexa endpoint observed in another project was paused, and the Anisurge scraper returned not-found for MKissa on several sample titles; neither is configured as a working substitute. Viewers are never asked to enter a URL. MKissa may require a security check; the app does not solve or bypass it. Complete any check through the provider, though that authorization may not transfer to the API host.

MKissa also has a manga catalogue (see [AllManga extension](https://github.com/keiyoushi/extensions-source/tree/main/src/en/allanime)), but its page extraction uses a protected browser flow, not the Kitsune anime API. **MKissa manga is not integrated**; Neurem has separate MangaDex and Asura catalogues and readers. No MKissa website is embedded. A future implementation needs a permitted, supported page source and must handle access checks without bypassing them.

### Upstream coverage

At Kitsune commit `cd05752f01d3365fdd5a600445703084383f3c78`, its backend lists mkissa, reanime, anikoto, animegg, animenosub, anizone, aniwaves, senshi, kaa, animedunya, animeonsen and anipm. Neurem implements the MegaPlay fallback, AnimeGG worker, and Senshi embed mirrors; the optional API client can discover the other providers only if a compatible backend is supplied. Their server-side extractors are **not** implemented or deployed here. They require different server-side extractors, dependencies, access and/or deployment; a static Pages site cannot run them. Mirror links are dynamic per title and episode, not a complete static list in the repository.

The third inspected repository, awesome-anime-sources, is a directory rather than a player API. Its sites cannot be assumed embeddable, ad-free, licensed, or currently online; the existing Discover directory is curated rather than a copy of every link.

### AniPub

AniPub's `backend/models/AniDB.js` stores the first video link and episode links in MongoDB; `views-ejs/AniPlayer.ejs` renders either an iframe or a video source. The repository does not contain that catalogue or the values of the `aniAPI` and `VIDEOAPI` deployment variables. The AniPub tab uses an AniPub deployment's search API and episode HTML, extracts the underlying player URL, and mounts that video or iframe instead of the whole AniPub page. Search or page fetch requires CORS; the source itself must allow embedding or playback. The AniPub tab is hidden unless a site-maintainer-configured deployment exists; an open-on-AniPub link is provided if extraction or playback fails. Episode indices on AniPub are zero-based; Neurem translates episode 1 to index 0.

Do not put credentials in deployment URLs. External providers and deployment operators control their content and permissions.

## Built-in sources

Episode players are configured in `js/pages/watch.js`. Aniweeb uses its documented `/embed/ani/{anilistId}/{episode}?track=sub|dub&server=1..2` player route. Its numbered servers do not identify themselves as MKissa. The browser contacts Aniweeb directly; its availability, content, ads, regional behavior and playback are outside this project. The sample player page responded during development, but live video playback was not verified.
Each tab on the watch page has a `kind`:

| kind | what it does |
| --- | --- |
| `instant` / `aniweeb` | documented episode-player embeds (third party) |
| `library` | Internet Archive search + custom player |

For maintainers: integrate a provider only where its access and embedding are permitted.


Asura's reader uses `https://api.asurascans.com/api` directly for catalogue, unlocked chapter metadata and page URLs; images are loaded directly as images. The implementation is independent of the Android extension and cannot install APKs. It does not bypass challenges or paid chapters. CORS, hotlinking and availability may change. Metadata and chapter JSON were observed for a sample title, but browser image rendering on the deployed origin has not been verified. MangaFire, Toonily and MKissa manga have no integrated reader here; several need different access, cross-origin handling or a server.

AniList data is fetched by `js/api/anilist.js`; adding fields to the `CARD` fragment makes them available on every card.

### Other manga sources

Omega Scans, Vortex Scans and Hivetoons have separate clients in `js/api/scans.js` and an image reader in `js/pages/scans.js`. They request public JSON directly, limit request rate, filter paid and locked chapters, validate series and image origins, and never embed an upstream website or execute its ad scripts. Omega's entire catalogue is behind the existing local 18+ self-attestation, including direct links. The Iken and HeanCMS API shapes were informed by the [Mangayomi Iken extension](https://github.com/m2k3a/mangayomi-extensions) and [Keiyoushi HeanCMS extension](https://github.com/keiyoushi/extensions-source); no extension APKs are installed. No login or bypass for paid chapters, access checks or CAPTCHA is implemented. Test fixtures cover catalogue, gating, locked chapters and image URLs. Live catalogue, chapter list and page URL JSON were observed. Earlier browser probes ran with web security disabled and did not establish CORS; the current non-blocking probe enables browser security and tests the Pages origin plus a sample cover and chapter page (not every title or region). Hivetoons sample cover did not load in CI and the catalogue is marked experimental. Providers can block or change access; Omega returned a 502 during one request. These source readers do not sync to the MangaDex tracker.

### Ads and redirects

Aniweeb and configured third-party mirrors run in sandboxed iframes without popup or top-navigation permissions. Instant play has an opt-in sandbox because the provider may refuse to play in one. Sandboxing can prevent popup windows and parent-page redirects; it cannot inspect or block ads, redirects within the frame, tracking, or embedded ad media. A third-party player or browser may still fail. No provider security challenges are automatically bypassed.

### Provider connection fallbacks (and optional JSON gateway)

The reader first requests each provider directly. When a provider blocks cross-origin reads (or rate-limits this device), the client automatically retries through public CORS relays (`api.allorigins.win`, then `r.jina.ai`) before giving up — so catalogues and chapters work from a plain GitHub Pages deployment with no extra infrastructure. Caption files use the same fallback so subtitles load even when a provider blocks them.

The operator may additionally deploy `manga-gateway/worker.js` as a trusted relay: when configured in `js/config.js`, it is tried before the public relays. A static GitHub Pages site cannot run it itself; the relay is only used when a direct request fails, and it may also be blocked by a provider.

To operate or replace it, the site operator needs a separate Cloudflare Workers deployment. Review the provider's terms and access restrictions, deploy `manga-gateway/wrangler.toml` using an authenticated operator account, set `mangaGateway` in `js/config.js` to the resulting HTTPS worker base, then redeploy Pages. The end user never enters an endpoint or credentials. Only the existing Pages origin is allowed in `manga-gateway/worker.js`; change that allowlist deliberately if hosting elsewhere. Never commit credentials.

The relay supports only a small allowlist of public Asura/Vortex JSON paths and bounded query parameters; it does not proxy arbitrary URLs, forward cookies or authorization, follow redirects, serve images, access MangaDex, solve challenges, or unlock paid content. Search terms and titles sent to the relay are visible to its operator. Origin checks are not authentication; before exposing it, configure Cloudflare-side rate limiting and usage controls to prevent abuse. Even after deployment, a provider can block the relay, alter its API, or deny image access. Test the catalogue, unlocked chapter list and actual images from the affected browser before describing it as working.

### Experimental direct episode players

MegaVid and Shonen are available as **experimental** episode-player tabs using documented AniList-ID embed URLs and sub/dub controls. They are separate player embeds, not whole-site embeds, and use a sandbox that blocks popups and top-level navigation. Shonen requires the exact embedding origin, which is generated from the current page. The provider's own domain/origin controls and the browser sandbox may prevent either player from loading. Endpoint documentation was reviewed, but actual Pages-origin video playback has not yet been verified; their inclusion does not guarantee any title or episode. A non-blocking CI probe tests a sample in the same sandbox with browser security enabled. In-player ads cannot be removed by the parent site.

AniXo documents an embed, but currently asks that its iframe not be sandboxed. VidHawk documents silently retrying the same numeric AniList ID as a MAL ID, which could play the wrong title. Neither has been enabled without resolving those problems. AniFrame's sampled URL showed an entire site with no playable streams, and two AniFlow/Miruro sample deployments returned 404; those are not presented as working sources.
