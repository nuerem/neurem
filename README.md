<p align="center"><img src="assets/icon-192.png" width="84" alt="Neurem"></p>

# Neurem

**Obsidian Cinema** for anime + manga: a sharp, film-grade dark hub with open-source streaming providers, a screenshot scene finder, manga readers, captions studio and local tracking. No account required and no ads added by Neurem; third-party players may contain ads or tracking. It's a static site (plain ES modules, **no build step**) that runs on GitHub Pages.

**Live:** https://nuerem.github.io/neurem/ (after the first deploy — see [Deploy](#deploy))

## Features

| Area | What you get |
| --- | --- |
| **Anime** | Hero carousel, a **Top 10 ranking** right under it (trending / most popular / top rated / this season), **New releases** (episodes that just aired, linking straight to the episode), **New series**, **Airing soon** and **Upcoming anime with premiere dates**, plus airing / seasonal / top-rated rails, full search + filters (genre, format, status, season, year, sort), detail pages with episodes, characters, relations, recommendations, tags, staff. Data: [AniList](https://anilist.co). |
| **Watch** | No-setup **Instant play** — with an enhanced mode that loads the provider’s own caption tracks, intro/outro markers and raw stream into the built-in player when available (falling back to the embedded player). Open-source episode players include Aniweeb, SupaPlay, MegaVid, **VidLink** (MAL-keyed, Sub/Dub/Hindi), **Strm.cx** (AniList-keyed Sub/Hardsub/Softsub/Dub with host-protocol progress sync and fullscreen), **Ani.pm** (hardsub toggle), **BabaStream**, **4Animo**, **VidNest · Pahe**, **AniLink**, VidNest, Zokoanime, AniEmbed, Movies Nexus and Shonen — with audio and server choices, **automatic source failover** when a tab stalls or errors (marked failed tabs, countdown notice, Stay here / switch now), and optional **Anivexa-API** (14 providers), **HiAnime-API**, AnimeGG, Senshi, AnimeHeaven and AniZone adapters when the site operator configures a backend. **AniZip** adds episode synopses and titles, **AniSkip** drives community intro/outro skip times, and **theater mode** (T) widens the stage. The built-in player remembers speed, shows intro/outro spans on the seek bar, adds touch double-tap ±10s seeking with an on-screen flash, and ends with Replay / Next episode buttons. A seek-bar time tooltip, **caption studio** (size and backdrop), per-episode **notes**, **local collections**, servers/strip sliders, **up next** + cancellable auto-next, and a compact **free sources** panel round it out. The public-domain / CC [Internet Archive](https://archive.org) library is also available. Providers control playback, ads and availability. |
| **Scene finder** | Press the camera button, pick it from the command palette, or tap the home tile to upload a screenshot (or paste an image URL). Open-source [trace.moe](https://github.com/soruly/trace.moe) matches the frame and links straight to the AniList episode. |
| **Free streaming** | A searchable directory of legal free places to watch: ad-supported streamers (Crunchyroll's free rotation, Tubi, Pluto TV, Roku Channel, Plex, RetroCrush, Bilibili, iQIYI), official studio/distributor YouTube channels (Muse Asia, Ani-One Asia, AnimeLog), library-card services (Kanopy, hoopla) and the Internet Archive. Filter by how it stays free, search every source for a title, and find the same strip on anime detail pages, the watch page and empty search results. Neurem never proxies or embeds these catalogues. |
| **Manga** | MangaDex search and reader plus separate Asura, Vortex, Hivetoons and Omega Scans catalogues and vertical readers. MangaDex manga, manhwa and manhua include safe/suggestive ratings by default; adult-rated titles require local 18+ opt-in. Omega is an 18+ source and is hidden until opt-in; source catalogues are separate from MangaDex. |
| **Tracker** | One list for anime + manga: status, progress, score, history, stats, JSON backup/restore, MyAnimeList/AniList XML export. Lives in `localStorage`. |
| **Schedule** | Per-day airing calendar in your timezone, "only my list" filter. |
| **Discover** | Curated directory of trackers, schedules, official sources and tools (derived from [awesome-anime-sources](https://github.com/anshumanv/awesome-anime-sources), legal sources only). |
| **Polish** | **Obsidian Cinema** design: cut-slate panels, prism-lit identity and a new icon set, command-palette search (`/` or `Ctrl+K`), dark / OLED / light themes, 8 accents, installable PWA + offline shell, mobile tab bar, remembered browse filters, keyboard shortcuts (`?`), optional TV mode with arrow-key navigation across carousels, servers and episodes. |
| **Personal** | Local **collections** (Favorites, Rewatch Queue or your own), episode **notes**, **Picked for you** genre recommendations, XP level badge on the profile button, and private on-device storage throughout. |

## Community streaming

The watch page starts with **Instant play**, a direct episode embed using the same fallback endpoint as Kitsune. When the provider allows direct access (CORS) or the optional streaming worker is configured, Instant play switches to **enhanced playback**: the provider’s own subtitle tracks load through Neurem’s caption pipeline (so captions work reliably), the intro/outro markers drive the Skip intro button and auto-next, and the raw stream plays in the built-in player. Otherwise the embedded player is used, with per-server chips (`s` parameter), autoplay hints and a watchdog that flags servers which never answer. **Aniweeb** offers a separate episode-player embed with two numbered servers. Additional open-source episode players include **VidLink** (MAL-keyed, Sub/Dub/Hindi), **Strm.cx** (AniList-keyed; Sub, Hardsub, Softsub and Dub tracks, sandboxed, with an optional host bridge that syncs progress, completion, fullscreen requests and key forwarding from the player back to Neurem), **Ani.pm** (optional hardsub, unsandboxed like Instant play), **BabaStream** (MAL-keyed), **4Animo** (with optional enhanced worker stream), **VidNest · Pahe**, **AniLink**, SupaPlay, MegaVid, VidNest, Zokoanime, AniEmbed, Movies Nexus and Shonen. No server URL is required, but the provider may be unavailable, block embedding or lack a particular episode.

**Automatic source failover:** if an embed does not load within 15 seconds, or the built-in player hits a fatal stream error, the tab is marked as failed and a notice offers quick-switch buttons plus a short countdown before moving to the next untried source. Choose **Stay here** or select any tab to cancel, and re-selecting a tab clears its failed mark. Autoplay blocks (“Playback could not start”) are not treated as provider failures.

Optional aggregator tabs appear only when the site maintainer configures a backend: an AnimeGG/Senshi/4Animo/AnimeHeaven/AniZone worker, an **Anivexa-API** deployment (14 providers incl. AniHQ, PaheAnime, AnimeHeaven, AniZone, AniPM and Senshi), a **HiAnime-API** deployment and the **Kitsune-compatible API**. The [AniPub](https://github.com/AnimePub/AniPub) adapter extracts a video or iframe source rather than embedding its full site and is hidden until configured. Viewers are never asked for a server URL.

**Companion open-source APIs** work directly from static Pages with no deployment: [AniZip](https://github.com/Fribb/anime-lists) episode metadata and cross-IDs, [AniSkip](https://github.com/lexesjan/aniskip) community OP/ED timings and [trace.moe](https://github.com/soruly/trace.moe) visual scene search. All are optional enrichment — if an API is unavailable the watch page and scene finder degrade gracefully.

## Obsidian Cinema

The interface was rebuilt around a dark, film-grade palette (`#06060c`) with cut-slate surfaces, prism accents and Cinzel display typography. New icon set: `assets/logo.svg`, `icon-maskable.svg` and regenerated PNG sizes (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-touch-icon`, `astral-emblem`, `og`). The watch page adds theater mode (`T`), a seek-bar time tooltip, caption size/backdrop presets (remembered in Settings), AniZip episode cards, AniSkip skip pills, episode notes and collections. The built-in player adds remembered playback speed, intro/outro seek-bar spans, touch double-tap ±10s seeking and an ended overlay with Replay / Next episode; the top bar gains a one-click theme cycle (dark → OLED → light), and the command palette (`Ctrl/Cmd+K`) gains quick actions for continuing a watch, a random pick from My List, switching theme, viewing shortcuts and installing the app. See [docs/PROVIDERS.md](docs/PROVIDERS.md) for every provider’s status.

## Free and official streaming

`#/free` collects the legal places a title can be watched without a subscription, and the same list appears on every anime detail page and under the watch page's player. Sources fall into four groups:

| Group | Examples | Notes |
| --- | --- | --- |
| Free with ads | Crunchyroll free rotation, Tubi, Pluto TV, The Roku Channel, Plex, RetroCrush, Bilibili, iQIYI | Free tier; some content is paid, an account may be required. |
| Official uploads | Muse Asia, Ani-One Asia, AnimeLog (YouTube) | Uploaded by rights holders or licensed distributors; region-locked. |
| Library card | Kanopy, hoopla | Free with a participating library card. |
| Open video | Internet Archive | Public-domain / Creative-Commons video, playable in the built-in player. |

The directory only builds search links — nothing is embedded, scraped or proxied, and Neurem does not host any video. Region availability, catalogue changes and in-service ads are controlled by each provider. Edit `js/data/freeStreams.js` to add or reorder services; `js/ui/freeStreams.js` renders the shared strip and `tests/free.mjs` checks the data and carousel helpers.

Both integrations depend on third-party services and were not tested against live providers in this environment. See [docs/PROVIDERS.md](docs/PROVIDERS.md) for deployment, licensing, and limitations.

## Run locally

```bash
npm install        # only needed for tests
npm start          # → http://localhost:8080  (any static server works)
npm test           # headless-Chrome end-to-end tests with mocked APIs
```

## Deploy

GitHub Pages is deployed by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Project layout

```
index.html            app shell
css/                  base (tokens, shell) · components · pages
js/main.js            bootstrap, shortcuts, PWA
js/router.js          hash router (lazy page modules)
js/store.js           settings, library, history, backups (localStorage)
js/api/               AniList · MangaDex · scan-source · archive · companion (AniZip/AniSkip/trace.moe) · hianime clients
js/sources.js         episode metadata and external information-link helpers
js/data/freeStreams.js legal free streaming directory (data only)
js/ui/freeStreams.js  shared “Where to watch free” strip and chips
js/ui/sceneSearch.js  trace.moe screenshot scene-finder modal
js/ui/scrollRail.js   carousel/slider behaviour shared by rails and watch page
js/player.js          custom video player (MP4/WebM/HLS) with reliable captions, seek tooltip + intro/outro spans, remembered speed, touch double-tap seek, ended overlay (Replay / Next), theater mode, AniSkip skip pills
js/pages/             one module per route
js/ui/                icons, cards/rails/toasts/popovers, search palette
tests/                static server, API mocks, e2e
```

## Credits

[Cinzel](https://github.com/google/fonts/tree/main/ofl/cinzel) (SIL Open Font License 1.1; see `assets/fonts/OFL-Cinzel.txt`); AniList, MangaDex, AniZip, AniSkip, trace.moe and the Internet Archive for their open APIs; [Kitsune](https://github.com/Dovakiin0/Kitsune), [Anivexa-API](https://github.com/walterwhite-69/Anivexa-API) and [hianime-api](https://github.com/ryanwtf7/hianime-api) for provider adapters; [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0, vendored in `vendor/`). All anime, manga and artwork belong to their owners — please support official releases.

### Device and player notes

The layout adapts to the viewport and touch input. Recognizable TV user agents enable remote navigation automatically; Settings can override TV mode. Detection is local and best-effort, not a guarantee for every device. The watch page includes episode filtering, retry, and share-link controls. The Recent episodes page browses AniList airing events newest first with automatic and manual pagination (up to 500 pages); an aired episode may not yet be available at a provider. MangaDex can deny requests in some browsers or regions: the manga home keeps other sources accessible and offers an Asura fallback, but cannot unblock MangaDex itself.

The optional Senshi tab retrieves available Senshi/StreamNin/FileMoon mirrors from the updated separately deployed worker using the title's MyAnimeList ID. Availability, embedding, audio, ads and permissions depend on each external provider; no provider backend is hosted by GitHub Pages. See [provider notes](docs/PROVIDERS.md) for what is and is not implemented.

**More servers** can discover Kitsune-compatible providers and mirrors when the site operator configures an API. The **MKissa** tab is hidden because no backend is deployed; MKissa manga is not integrated. The app does not make all upstream servers ready by itself. Third-party streams may require unavailable headers or be blocked. See [provider notes](docs/PROVIDERS.md).

**Performance:** Lightweight effects automatically reduce expensive blur on phones, TVs, data-saving connections and devices reporting low memory. Override it under Settings. This reduces rendering work but cannot guarantee a particular frame rate.

### Reading sources and mature content

Asura's public JSON API supplies its own catalogue and chapter images; chapter listings omit paid or early-access chapters. Asura access and image loading can vary by browser, region, and provider changes. The Asura reader currently uses vertical scrolling and does not sync with the MangaDex tracker. The source was informed by [Yūzōnō's Android extensions](https://github.com/yuzono/anime-extensions) and [Kagi's Asura integration](https://github.com/Jocseh07/kagi), but APK extensions cannot run inside a browser.

Omega Scans, Vortex Scans and Hivetoons use their public JSON APIs and direct image URLs. Only free/unlocked chapters are listed; the readers do not execute source-site ads or scripts. These integrations are mock-tested and their public JSON responses were observed live. A Pages-origin CI probe loaded JSON and sample covers from Asura, Vortex and Omega; Hivetoons JSON loaded but its sample cover failed, so Hivetoons is marked experimental. Chapter images and availability can vary. Source restrictions, checks, image hotlink rules and 502 errors can prevent use. They currently do not sync to the MangaDex tracker. MangaFire, Toonily and MKissa manga are **not integrated**.

The optional adult setting enables MangaDex adult ratings and Omega's catalogue only after the viewer self-attests they are 18 or older; it is off by default and is not age verification. Turn it off again in Settings. The source controls content and availability.

Aniweeb and the new alternate players are sandboxed against popup and top-level navigation; Instant play offers an optional popup-protection toggle because its provider has refused sandboxed embeds. This may stop new tabs or redirects but **does not remove in-player ads**, and enabling it may break playback. Neurem cannot block all ads or browser checks inside a cross-origin player.

### Finding chapters and seasons
The manga home combines a first page of recently updated titles from Asura, Vortex and MangaDex when each is reachable. Open a title, select a provider, confirm the matching title, and choose an unlocked chapter. Search with another spelling if necessary. Results are not a complete catalogue and provider access can vary by browser or region. Hivetoons is experimental; MangaFire is unavailable because the public services tested did not provide working browser-accessible chapter images. No provider website is embedded.

Anime detail and watch pages show AniList prequel/sequel installments where available. Episode counts for airing shows use AniList's next-airing information and represent episodes that have aired, not confirmed inventory on a player. Airing times use the viewer's device timezone and locale; streaming providers can release at different times.

### Release notifications
Update `js/data/release.js` with a short title and user-facing changes for each release. The Pages workflow stamps the deployed commit as its release ID, so visitors see the violet update window once per release and can revisit it from “What’s new” in the footer. If curated notes were not changed, the build uses commit titles instead of repeating stale notes. A new service worker offers a reload rather than interrupting playback. Acknowledgement is stored on the device; clearing or blocking local storage can make the window reappear.

### App update recovery
The service worker keeps each release's app files together instead of refreshing modules independently. During the one-time migration from the older cache, open app tabs reload to repair mixed files; browser library, settings and reading history are not deleted. Later updates wait for you to reload, and other open tabs keep using their original version until they reload. If an app module cannot load, the recovery button performs a full page reload.

### Optional 18+ content

Adult content is off by default. In Settings, an adult may opt in by declaring they are at least 18 and solving the displayed arithmetic challenge. This is a local browser preference, **not age verification**, and it is not a substitute for parental controls or a legally required age check. Previously enabled settings require the new confirmation; imports never enable it. Turning it off hides the Hentai navigation and adult-rated library/history entries and blocks the adult routes. Browser storage and backups are not encrypted or deleted by turning the setting off.

The opt-in Hentai page searches adult anime **metadata** from AniList; the app does not host video. Existing player tabs are experimental for adult titles and their playback or correct episode mapping has not been verified. No HentaiHaven, Hanime, or Hentaigasm integration is claimed. Adult manga remains available via MangaDex and Omega Scans where the providers permit access.

Anime search and the combined manga catalogue offer persistent grid/list views. The reader tools panel provides fit-width sizing, jump-to-page and fullscreen on MangaDex, Asura and scan readers. MangaDex also supports paged LTR/RTL and data saver; availability depends on the source.

The adult anime catalogue has Popular, Latest, Trending and Top rated sorting, plus title, genre, format and status filters. Latest means AniList's title start date, not a provider's new episode uploads, and may include upcoming titles. AniList does not identify censored or uncensored editions, so no edition filter is advertised. Adult episodes use a separate set of in-page third-party player tabs. A single adult-cast test of MegaVid showed video progress and a duration close to AniList metadata, but the exact episode was not independently verified; other tested players did not show progress on that sample. None of these observations guarantees playback or identity for another title. AniList does not identify uncensored editions.

### Featured anime and catalogue sources
The anime hero has previous, next, and pause controls, and starts paused when reduced motion is enabled. Manga, manhwa and manhua discovery can be filtered to Asura, Vortex or MangaDex while retaining the search and sort. Each provider controls its own catalogue and availability. Anime alternatives are prioritized based on a single sample, not proof of correct episode identity or reliable availability; third-party players can contain ads.

### Reader studio
MangaDex, Asura and scan readers share a compact dock with previous/next page, jump, fullscreen and a settings sheet. Choose long strip or left-to-right/right-to-left pages, width/height/original fit, page spacing and a user-controlled auto-scroll speed. Fullscreen depends on the browser and may be unavailable on some devices. Comic format tabs filter by source-reported format and only the returned results; unknown formats are excluded. Hivetoons is available as an explicitly experimental source filter, not included in the all-sources mix; its images were blocked in a prior sample. No new source is claimed working solely from a catalogue response.
