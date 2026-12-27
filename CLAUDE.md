# Claude.md - Wubby Parasocial Workbench

## Project Overview

**Wubby Parasocial Workbench** - Web tool for analyzing Wubby stream content with AI-powered video summaries, transcripts, and smart tagging. The UI is themed as an editorial "archive periodical": **The Wubby Archive**.

**Target Audience:** Wubby community
**Data Source:** archive.wubby.tv
**Location:** `/web-new` directory

### Out of scope — `wubby-pleb-titles-extension/`

A **standalone browser extension with its own git history**, living at the repo root and
gitignored. It is not part of the Next.js app and shares no build, deps, or tests with it.

**Do not read, modify, or refactor it.** The only reason to touch it is a breaking change
to core shared tech that the extension genuinely depends on (e.g. a Supabase schema or
API contract change that would break it). Cleanups, lint sweeps, dependency bumps, and
"while I'm here" edits do not qualify — leave it alone.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router), with the React Compiler (`babel-plugin-react-compiler`).
  **Keep Next ≥ 16.4.** On 16.0.x, `output: 'export'` prefetch fetched each linked page's
  HTML with `Range: bytes=0-63`; GitHub Pages answers `206` with `max-age=600` over the
  *gzipped* bytes, Chromium caches that fragment, and the next full load of that URL (a
  card opens `/watch` in a new tab) rendered a blank white page. 16.4 uses `HEAD` instead.
- **UI:** React 19 + shadcn/ui + Tailwind CSS 4
- **Typography:** Fraunces (display serif), Hanken Grotesk (body), Geist Mono (mono) — via `next/font/google`.
  Their variable classes go on `<html>`, not `<body>`: Tailwind's `--font-sans` lives on `:root` and can't
  see a variable set lower down (body text was the system font until 2026-12-27). `tests/fonts.spec.ts`
  checks the painted fonts on a production build (`--project=pixel`).
- **Theming:** HSL CSS variables in `globals.css`; `next-themes` (app is dark by default)
- **Animation:** Framer Motion (page transitions, masthead, staggered list) + tw-animate-css
- **Video:** Vidstack Player (CDN-loaded)
- **Backend:** Supabase (PostgreSQL + Storage)
- **Unit testing:** Vitest + Testing Library + jsdom
- **E2E testing:** Playwright

---

## Core Features

### 1. VOD Diary (Browse)
- `VodDiaryScreen` rendered at `/`; the legacy `/vod-diary` route is a client-side
  redirect to `/` that keeps the query string (static export can't redirect server-side)
- **Filters live in the URL** — `/?q=cooking`, `/?from=2026-09-01&to=2026-09-30`. No
  `from` means "This Week". Search writes with `router.replace`, a completed date range
  with `router.push`. `useSearchParams` needs the `<Suspense>` in `app/page.tsx`.
- Editorial `Masthead` — wordmark, issue number (= total records in the range, not the
  page loaded), date-range meta line
- Date range filtering via `react-day-picker` (`DateRangePicker`). Ranges are **whole
  local calendar days**, queried `gte` start-of-from / `lt` start-of-day-after-to
  (`lib/utils/date-range.ts`) — never `lte` a midnight
- Paging: 50 per page, "Showing N of M records" + "Load more" at the list foot
- Toggleable, debounced real-time search (`SearchInput`) across title / URL (tags only
  narrow server matches — see Remaining Tasks)
- Superseded loads are aborted (`AbortController` per filter change), so a slow old
  response can never overwrite newer results
- Archive-record cards: running `№` number, Fraunces title, 1-2 line hook, expand-in-place full summary
- Lazy-loaded thumbnails, grayscale by default and colorizing on hover, with black-box fallback

> **Removed:** the Twitch/Kick **platform toggle** (`PlatformSlider`) no longer exists.
> The diary shows all platforms together. `fetchRecentVideos` still accepts a `platform`
> param (default `'both'`) for programmatic filtering, but no UI exposes it.

### 2. Two-Tier UX (Progressive Disclosure)
- **Browse View:** Scannable 1-2 line hooks + "Read more" (expands the full summary in place)
- **Detail View:** Full AI summary + player at `/watch?id=HASH` (open via card thumbnail)
- Single quiet-green play-button glow (no per-platform color theming anymore)
- Tag display (3 mobile, 6 desktop) with click handlers

### 3. Video Player
- Vidstack player with custom community skin; `/watch?id=HASH` is the only player route
- **Subtitles** (`lib/video/subtitles.ts`): on `can-play` the `.vtt` is fetched with CORS and
  handed to Vidstack's own `player.textTracks.add()` as a same-origin `blob:` URL; Vidstack draws
  it in `<media-captions>` (CC button). Not a `<track>` in `<media-outlet>`: in 0.6.15 the
  `<video>` renders inside Vidstack's `<shadow-root>` element, so that track never showed, and
  Vidstack's native `<track>` mirror of a cross-origin URL is blocked without `crossorigin` on
  the 27 GB video. Newer VODs often have no `.vtt` yet (storage answers 400): no CC, no error.
- Position: `/watch` saves and resumes through `lib/listen/positions` (shared with Listen;
  see below). The old Vidstack `vds-` saving was deleted (2026-11-10).
- Media Session API (lock screen controls, background playback)
- Touch gestures (mobile only): drag up = fullscreen, drag down = PiP
- **Start time:** set through `<media-player>`, never the raw `<video>`. Vidstack writes its
  own pending start (~0.1 s) to the `<video>` just after `can-play`, overwriting a raw seek.
- **Vidstack CDN is pinned** (`VIDSTACK_CDN` = `vidstack@0.6.15`). Bump it deliberately.
- **Loads on the first tap** (`load="custom"`), so opening `/watch` downloads nothing (it
  was ~31 MB). In 0.6.15 the `preload` prop never reaches the `<video>`; don't try that
  again.

### 3b. Listen mode (`lib/listen/`, `components/listen/`)
- **Listen** on `/watch` streams only the VOD's AAC audio: about 73 MB/h instead of
  ~4.5 GB/h, with no server change.
- **How:** it reads the MP4's `moov` by HTTP Range (it sits at the *end* of the 27 GB
  files), parses only the audio track into byte-contiguous *runs* (~4 s each), and wraps each
  fetched run as fragmented-MP4. Nothing is re-encoded. That is appended to MSE on a real
  `<audio>`.
- **Controls:** lock-screen controls (Media Session), a 1×↔1.5× toggle shared with video,
  auto-resume, "Resume h:mm:ss" on diary cards, and Watch↔Listen keeps the timestamp.
- **`range-fetch.ts` is the only audio HTTP:**
  - every request is a bounded Range;
  - a non-206 answer is aborted before its body is read (a 200 would be the whole 27 GB);
  - idle timeout, backoff retries, offline parking, and `Last-Modified` pinning.
- **Self-recovery:** after range-fetch runs out of attempts, the engine sits in "stalled" and
  retries by itself every 15 s and on `online`. That includes the audio index load, which
  gets 8 attempts.
- **Downloads auto-resume:** a round that failed resumes after 3 s, 10 s, 30 s and up to
  15 min, restarting the schedule whenever a round saved bytes (`AUTO_RESUME_DELAYS_MS`). A
  user's cancel never resumes on its own, and **nothing auto-resumes on mobile data**: Download
  and Resume ask first, so an automatic round waits for Wi-Fi (a connection change re-checks).
- **Background Fetch** retries inside a round, but eventually fails it.
- **A round can also stay alive with no bytes moving** (Lee's S22, battery saver on, locked
  overnight: stuck at 10% until morning). While the app is visible and online, a watchdog
  (`watchdogTick`, every 30 s) restarts a round with no new bytes for 2 min: it aborts with
  `restartRequested`, the worker pauses it as `stalled; restarting` (not `cancelled`), and
  auto-resume fetches the rest. It also turns a "downloading" whose fetch has gone into
  "paused". It can't make a locked phone download: that is Android's call (Chrome's battery
  setting, power saving). `chaos.spec` reproduces the stuck round with the proxy's `hang`.
- **Cross-origin limits:** only `cache-control`, `content-length`, `content-type` and
  `last-modified` are readable on archive responses, and `If-Range` is blocked by preflight.
- **Design and measured numbers:** `docs/superpowers/specs/2026-11-08-listen-mode-design.md`.
  Plans: `docs/superpowers/plans/2026-11-08-listen-mode-phase-{1,2}.md`. Phases 3a/3b are
  sections of the spec.
- **Downloads (Phase 2):** **Download** on `/watch` saves a VOD's audio to the phone using
  Chrome's **Background Fetch**. It keeps going with the phone locked or Chrome closed, and
  takes ~55 min for 6 h.
  - **One registration per part, ≤ 4,000 runs each** (`MAX_REQUESTS_PER_FETCH`): the page
    starts them all at once, a bounded Range request per missing run. Chrome's `matchAll()`
    **silently returns no records above ~8,000 requests** (measured 2026-11-21: OK at 8,500 and
    empty at 9,000 with a short URL, empty at 8,000 with a 254-char one), and the worker reads
    records with it: a 12 h VOD (~10,850 runs) in one fetch downloaded 880 MB and saved nothing.
    So a 6 h VOD is 2 parts, a 12 h one 3. Chrome runs parts **one after another**, so the
    watchdog and progress use the sum of all parts; cancel/delete abort every part; the worker
    pauses the VOD only once no other part of it is live, and cancelling one part (each has its
    own Android notification) aborts the rest. Ids are `listen:<hash>:<now>-<k>`.
  - **No records but bytes downloaded** pauses with `NO_RECORDS_REASON`, which never
    auto-resumes (another round would lose the same bytes).
  - **The service worker saves results:** `scripts/sw/service-worker.js` →
    `lib/listen/sw-handlers.ts`. It saves to IndexedDB on success, fail or abort, so a cancel
    keeps what finished and Resume fetches only what's missing.
  - **The worker can't start fetches** (Chrome forbids `backgroundFetch.fetch()` there).
  - **`public/sw.js` is generated** by `scripts/build-sw.mjs` on `prebuild`/`predev`, and
    gitignored. It has an empty shell, so **dev has no `fetch` handler** (HMR untouched).
  - **Listen reads stored runs first:** "Playing from your phone · 0 MB used".
  - **Limits:** a fixed 2 GB cap, with the least recently listened offered for deletion;
    auto-delete once finished; a diary chip `⬇ N offline · X GB` opens the list.
- **Offline app (Phase 3b, `lib/offline/`):** installable, and opens with no signal.
  - **App shell:** `postbuild` runs `build-sw.mjs --shell out`, which writes `out/sw.js` with
    every file of the static export (~74, 1.9 MB) and a content-hash version. Install precaches
    them (200 only, or the install fails and the old worker stays). Activate keeps this version
    and the previous one (GitHub Pages deletes old chunks on deploy).
  - **Rules** (`shell-rules.ts`, pure): pages and RSC `.txt` are network-first with a 3 s
    timeout, then the cached copy (`/watch?id=…` → `watch.html`); `_next/static` is cache-first;
    VOD thumbnails come from the `wubby-thumbs` cache. **Never** a Range request, the archive, or
    the Supabase REST API, and nothing but a 200 is ever cached.
  - **Saved details:** a download stores the full `Video` row on its manifest (`video`) and caches
    its thumbnail; older downloads are backfilled on app load. `/watch` shows a saved VOD at once
    (the API only refreshes the saved copy). Offline and not saved: "You're offline" + Retry.
  - **Diary offline** (`OfflineShelf`): with no signal, or after a network failure, the list
    becomes "Saved on your phone" (finished downloads as ordinary cards); back online, the live
    diary returns by itself.
  - **Installing:** `app/manifest.ts` (static), icons in `public/icons/` (rendered by
    `scripts/make-icons.mjs`), "Install app" in the menu when Chrome offers it. Inside the
    installed app, cards open `/watch` in the same window.
  - **Test it on a production build:** `npm run build`, then `tests/offline.spec.ts` serves `out/`
    under the real basePath (`tests/support/static-site.mjs`).

### 4. Transcript Extraction
- Manual URL input or dropdown selection
- Real-time SHA-256 hash computation
- Subtitle availability detection (HEAD request)
- Debug output with metadata display

### 5. Hash-Based Tracking
- SHA-256 hash of video URLs as unique identifier
- Used for: DB lookups, subtitle paths, thumbnail paths, position storage
- `isValidHash()` guards hash lookups (64-char hex) against query injection
- Format: `wubbytranscript/{hash}/en/subtitle.vtt`, `wubbytranscript/{hash}/thumbnail.webp`

---

## File Structure

```
web-new/
├── app/
│   ├── page.tsx              # Home — <Suspense> + <VodDiaryScreen>
│   ├── vod-diary/page.tsx    # Legacy route — client redirect to / (keeps query)
│   ├── watch/page.tsx        # Detail view + player (/watch?id=HASH, query param)
│   ├── transcript/page.tsx   # Transcript extraction
│   ├── layout.tsx            # Root layout — fonts, Header, PageTransition, Toaster
│   ├── error.tsx             # Global error boundary
│   ├── not-found.tsx         # 404 page
│   ├── loading.tsx           # Loading skeleton
│   ├── globals.css           # Tailwind v4 theme + HSL design tokens
│   └── (per-route loading.tsx / error.tsx / layout.tsx)
├── components/
│   ├── ui/                   # shadcn components (badge, button, card, sheet, etc.)
│   ├── layout/
│   │   ├── Masthead.tsx          # Editorial "The Wubby Archive" masthead (Framer Motion)
│   │   └── PageHeader.tsx        # Utilitarian header for the other pages
│   ├── video/
│   │   ├── VidstackPlayer.tsx    # Main player (CDN, subtitles, gestures)
│   │   ├── VideoSelector.tsx     # URL input + dropdown
│   │   ├── VideoMetadata.tsx     # Metadata display
│   │   ├── VideoDetailView.tsx   # Full detail view
│   │   └── HashDisplay.tsx       # Hash status display
│   ├── vod-diary/
│   │   ├── VodDiaryScreen.tsx    # Browse screen: URL filters, paging, abortable loads
│   │   ├── VideoCard.tsx         # Archive-record browse card (React.memo)
│   │   ├── VideoList.tsx         # Card container, staggered reveal (React.memo)
│   │   ├── SkeletonVideoCard.tsx # Loading placeholder
│   │   ├── DateRangePicker.tsx   # react-day-picker integration
│   │   └── SearchInput.tsx       # Toggleable debounced search
│   ├── listen/                   # ListenButton, SpeedToggle, AudioCard, ResumeMarker
│   ├── PageTransition.tsx        # Framer Motion route transitions
│   └── Header.tsx                # Sticky wordmark + hamburger Sheet; back arrow on /watch
├── lib/
│   ├── api/
│   │   └── supabase.ts           # API client (see API Functions)
│   ├── video/subtitles.ts        # .vtt → Vidstack's track list as a blob: URL
│   ├── offline/                  # Phase 3b: shell-rules (pure), shell-cache, thumbs, saved-vods, install-prompt
│   ├── listen/                   # Listen mode — relative imports only (esbuild-bundled by scripts)
│   │   ├── range-fetch.ts        # The ONLY audio HTTP: bounded ranges, retries, validation
│   │   ├── boxes.ts / mp4-index.ts  # ISO-BMFF reading; audio track -> AudioIndex (runs)
│   │   ├── fmp4.ts               # Fragmented-MP4 init/media segments (no re-encode)
│   │   ├── index-loader.ts / index-cache.ts  # moov by range in 1 MiB pieces; IndexedDB cache
│   │   ├── buffer-planner.ts     # Pure: what to fetch/evict
│   │   ├── listen-engine.ts      # <audio> + MediaSource; seeks, failures, cleanup
│   │   ├── media-session.ts      # Lock-screen controls
│   │   └── positions.ts / useSavedPosition.ts  # Per-VOD position + speed (localStorage)
│   ├── hooks/
│   │   ├── useTouchGestures.ts   # Mobile gestures (PiP/fullscreen)
│   │   ├── useLocalStorage.ts    # SSR-safe storage
│   │   ├── useToast.ts           # Sonner wrapper
│   │   └── useDebounce.ts        # Debounce utility
│   ├── utils/
│   │   ├── hash.ts               # SHA-256 computation + isValidHash
│   │   ├── date-range.ts         # Whole-local-day ranges, query bounds, URL day params
│   │   ├── video-helpers.ts      # Format/extract utilities (extractHook, etc.)
│   │   ├── logger.ts             # Environment-aware logging
│   └── constants.ts              # SUPABASE_URL, shared constants
├── types/
│   ├── video.ts                  # Video / Platform interfaces ('twitch'|'kick'|'both'|'unknown')
│   └── supabase.ts               # DB types
└── tests/
    ├── unit/                     # Vitest unit tests
    │   ├── VodDiaryScreen.test.tsx
    │   ├── supabase.test.ts
    │   ├── date-range.test.ts
    │   ├── VideoCard.test.tsx
    │   ├── VideoSelector.test.tsx
    │   ├── useToast.test.tsx
    │   ├── useLocalStorage.test.tsx
    │   ├── hash.test.ts
    │   └── video-helpers.test.ts
    ├── player-gestures.spec.ts   # Touch gesture E2E tests
    ├── navigation.spec.ts        # Page navigation
    ├── vod-diary.spec.ts         # Filter functionality
    ├── transcript.spec.ts        # Transcript E2E
    ├── index.spec.ts             # Home E2E
    ├── accessibility.spec.ts     # WCAG compliance
    ├── mobile.spec.ts            # Responsive design
    ├── smoke.spec.ts / hash.spec.ts
    └── ...
```

---

## API Functions (lib/api/supabase.ts)

| Function | Purpose |
|----------|---------|
| `getWubbySummary(url)` | Fetch metadata by URL (computes hash) |
| `getWubbySummaryByHash(hash)` | Fetch metadata by pre-computed hash (validated via `isValidHash`) |
| `fetchRecentVideosPage(params)` | One page (`limit`, `offset`, platform, date range, `signal`) + `total` from `Prefer: count=exact` |
| `fetchRecentVideos(params)` | Rows-only wrapper over `fetchRecentVideosPage` |
| `searchVideos(params)` | Search by title, URL (PostgREST `ilike`; client-side tag check only narrows) |
| `isAbortError(error)` | True for a caller cancellation — callers ignore it rather than toast |

Rows are mapped to the `Video` type by `mapRowToVideo`, which also derives the
thumbnail URL from `video_hash`.

All fetchers go through one module-private `supabaseFetch(queryUrl, context, { signal, headers })`
helper that owns the auth headers, a 10s `AbortController` timeout (cleared in `finally`),
timeout-error mapping, and `describeHttpError(response, context)` for status-code
messages. A caller `signal` is chained in; a caller abort rethrows the `AbortError`
untouched (only the internal timer maps to the timeout message) (every message is context-prefixed so list failures never read like
single-video lookups).
**Flaky networks:** every call is a GET, so `supabaseFetch` retries.
- **What it retries:** a dropped connection (`TypeError`), its own timeout, and 408/429/5xx.
- **How:** up to 4 attempts, 1 s → 2 s → 4 s with jitter. Offline, it waits for `online`
  without spending attempts. It never retries other 4xx or a caller abort.
- **Typed errors** (`ApiHttpError`, `ApiTimeoutError`, `isNetworkError`) let `/watch` show
  "Connection problem" + Retry instead of "Video Not Found".
- **Tests** pin single attempts with `setApiRetryPolicy({ maxAttempts: 1 })`.

**New fetchers must use `supabaseFetch`** — do not hand-wire
`fetch` + timers. `fetchRecentVideos` takes a `PlatformFilter`
(`'twitch' | 'kick' | 'both'` — `types/video.ts`; deliberately excludes `'unknown'`)
plus a runtime whitelist that **throws** on anything else — `'both'` means "no platform
constraint", not "an invalid value to ignore".

---

## Custom Hooks

| Hook | Purpose |
|------|---------|
| `useTouchGestures` | Mobile touch gestures for PiP/fullscreen |
| `useLocalStorage` | SSR-safe localStorage with cross-tab sync |
| `useToast` | Sonner toast wrapper (error/success/info) |
| `useDebounce` | Debounce values for search input |

---

## Design Language — "The Wubby Archive"

Editorial archive-periodical aesthetic on a warm near-black background. All colors are
HSL CSS variables in `app/globals.css` — **do not** reintroduce hardcoded hex like
`#28a745` / `#6441A5` in components.

| Token | Value | Use |
|-------|-------|-----|
| `--background` | `30 12% 5%` | warm near-black page |
| `--foreground` | `40 18% 92%` | warm off-white text |
| `--accent-green` | `142 38% 45%` | the one quiet accent (wordmark italic, № numbers, hooks, play glow) |
| `--ink-muted` | `40 6% 58%` | muted metadata text (`text-ink-muted`) |
| `--rule` | `30 6% 17%` | hairline borders (`border-rule`) |

Other design details:
- `.font-display` → Fraunces; body → Hanken Grotesk; `font-mono` → Geist Mono
- `.masthead-band` radial warm-green wash behind the masthead
- Fixed SVG film-grain overlay (`body::before`, ~4% opacity)
- `playButtonPulse` keyframe on idle play buttons
- Framer Motion respects `prefers-reduced-motion` everywhere (`useReducedMotion`)

---

## Completed Work

### ✅ Core Migration (2025-11-08)
- All pages functional in Next.js, video playback + subtitles, hash-based tracking, mobile tested

### ✅ shadcn Phase 1 (2025-11-10)
- Sonner toast, Badge variants, Skeleton loaders, Collapsible, WCAG 2.1 AA accessibility

### ✅ Two-Tier UX (2025-11-16)
- Browse hooks, `/watch?id=HASH` detail pages, full summaries, 6 tags on desktop

### ✅ Touch Gestures, Thumbnails, Playback Position, Media Session API (2025-11-30)
- See git history for details; all shipped with E2E coverage

### ✅ Next.js 16 + React 19 upgrade
- Upgraded framework/runtime; enabled the React Compiler; ESLint clean for production build

### ✅ Editorial "Wubby Archive" redesign
- New HSL token system + Fraunces/Hanken/Geist Mono typography
- `Masthead`, archive-record `VideoCard`, film-grain + hairline-rule visual language
- Framer Motion: `PageTransition`, masthead wordmark rise, staggered `VideoList` reveal
- Removed the platform toggle; consolidated `/` and `/vod-diary` into shared `VodDiaryScreen`

### ✅ Editorial uplift — rest of the site
- Extended the editorial language to every secondary/utility page: `PageHeader`
  (mono kicker + Fraunces + hairline rules), `watch`/`VideoDetailView`, `player`,
  `transcript`, `player-test`, and the error/404 pages
- Open ruled sections instead of boxed `bg-card` panels; minimal `border-l-2
  border-accent-green/50` accent-bar summaries; tokens replacing all hardcoded hex
- Dropped platform badges site-wide and removed the now-dead `kick`/`twitch` badge
  variants + `--kick`/`--twitch` tokens (visual-only; no logic/data/player changes)

### ✅ Unit test suite
- Vitest + Testing Library; tests in `tests/unit/` (VideoCard, VideoSelector, hooks, hash, helpers)
- npm scripts: `test`, `test:watch`, `test:coverage`, `test:e2e*`, `test:all`

### ✅ Weakspots pass — API resilience + a11y (2026-07-10)
- **API resilience:** `fetchRecentVideos` / `searchVideos` now share `getWubbySummary`'s
  10s `AbortController` timeout (cleared in `finally`); the HTTP status-code switch is
  extracted into one `describeHttpError(response, context)` helper used by all three;
  the `platform` param is whitelisted and **throws** on an out-of-range value rather than
  silently returning unfiltered data
- **WCAG 2.1.1:** `VideoCard`'s play affordance is a real `<Link>` (new-tab behavior kept
  via `target="_blank"` + `rel="noopener noreferrer"`), so it is keyboard/SR reachable
- Removed the hand-rolled basePath prefix + `window.open` — `next/link` applies the
  configured `basePath` automatically; raw `console.*` now routed through `logger`
- Deleted two E2E tests that only drove the removed `PlatformSlider`; gitignored the
  standalone extension

### ✅ Diary hardening (2026-10-04)
- Removed dead code + 70 tracked `.playwright-mcp` screenshots; `/player` (unreachable —
  nothing wrote `selectedVideoUrl`) and `/player-test` deleted; `/vod-diary` redirects
- Superseded diary loads are aborted; Retry re-runs the *current* filters
- Date ranges are whole local days, end-exclusive (fixed the dropped last day and a DST
  test failure); search + date range live in the URL; "Load more" paging with an honest
  total in the masthead
- `lib/api/supabase.ts` now has unit tests; 173 unit tests pass

### ✅ Blank `/watch` tab fix (2026-11-08)
- Next 16.0.7 → 16.4.5 (+ `eslint-config-next`): ends the range-request prefetch that
  poisoned the browser cache and blanked every card's new tab (see Tech Stack note)
- `createMockVideo` is now typed `Partial<Video> → Video`, clearing the 18 `tsc` errors
  that 16.4's build-time type-check would otherwise have failed the deploy on

---

## Remaining Tasks

### 🔜 Next Working Session — start here

1. **The E2E suite is mostly stale.** A Chromium run of navigation / vod-diary /
   accessibility / mobile on 2026-10-04: 33 of 73 pass (every `mobile.spec` test fails). Most failures assert the old
   vanilla-site UI (a "Home"/"VOD Diary"/"Player" header nav, `index.spec`'s URL-input
   homepage) — rewrite against the current UI rather than "fix". The full 5-browser run
   exceeds 10 minutes because stale tests wait out their timeouts.
2. **Real-phone checks pending:** Phase 2 downloads (checklist rows 10–16, especially
   downloads continuing with the phone locked or Chrome closed) and 3a flaky-network hardening
   (rows 17–19), and the 3b offline app (rows 20–24: install, open from the home screen in
   airplane mode, pick up a new deploy).
   - **Done:** opening `/watch` downloads nothing. The player uses `load="custom"` and loads
     on the first tap or Enter/Space (or at once when Watch is pressed in Listen). It was
     ~31 MB per page open.
3. **Search can't find by tag or summary** — the server `or=` only matches title/URL; the
   client tag check can only narrow. Prerequisite for tag search (item 4).
4. **Keep lint and `tsc` clean** - both at 0 errors as of 2026-11-10; keep them there (Next
   ≥16.4's `next build` type-checks test files too, so a test type error breaks the deploy).
   ESLint has 13 warnings left, all known: 9 unused vars in the stale E2E specs (item 1),
   2 deliberate `exhaustive-deps` suppressions in `VidstackPlayer`, `<img>` (item 8), and
   `app/error.tsx`'s `location.href` assign. Lint doesn't gate the build. The generated
   `public/sw.js` is in the ESLint ignores.

### MEDIUM Priority
5. **Tag Search** - Tags are clickable but only log a TODO via `logger.debug` in
   `VideoCard`. Now just `/?q=<tag>` once item 3 lands.
6. **API Caching** - Add React Query/SWR to avoid re-fetching
7. **Mobile Date Picker UX** - `react-day-picker` touch improvements
8. **`<img>` → `next/image`** in `VideoCard` (lint warns). Note `next.config.ts` sets
   `images.unoptimized` for static export, so the win is smaller than it looks.
9. **Search paging** - search is capped at 200 (the UI says so when hit); diary paging
   doesn't cover it.

### ⛔ Settled — do not re-raise

Decisions already made and false positives already investigated. Don't "discover" these
again in the next audit:

- **No CI is deliberate.** Not worth the setup cost at this project's size. Revisit if
  more than one person starts committing, or if a regression ships unnoticed.
- **`.env.local` is NOT committed.** Verified gitignored and absent from git history.
- **The hardcoded Supabase URL + anon key are fine.** Both are *public by design* for a
  PostgREST client.
- **`@supabase/supabase-js` is still a dependency but unused** (the unused client was
  deleted; the API layer is raw `fetch` to PostgREST). Dropping the package is a
  dependency change, so it's its own decision.

### LOW Priority
10. **Production Build Optimization** - Bundle analysis, code splitting
11. **Keyboard Shortcuts** - Ctrl+K for search
12. ~~Offline Support Indicator~~ — done in 3b (the diary's "You're offline" shelf)

---

## Key Technical Details

### Video Interface
```typescript
type Platform = 'twitch' | 'kick' | 'both' | 'unknown';

interface Video {
  url: string;
  title: string;            // AI-cleaned pleb_title
  platform: Platform;
  summary: string;          // 200+ words AI-generated
  tags: string[];           // Topic tags
  date: string;             // ISO date
  videoHash?: string;       // SHA-256 (64 chars)
  thumbnailUrl?: string;    // Supabase storage URL
}
```

### Storage Keys
- `listen:pos:{hash}` - Position `{t, d, at}`, shared by video and Listen (`lib/listen/positions.ts`)
- `listen:rate` - `1` or `1.5`
- IndexedDB `wubby-listen` (v2, `lib/listen/db.ts`, shared by the page and the service worker):
  - `audio-index`: parsed audio indexes, ~2 MB each. Keeps the 10 most recent, and never
    prunes the index of a downloaded VOD.
  - `downloads`: one manifest per download (state, per-run done bitmap, bytes, last
    listened).
  - `audio-runs`: stored run bytes, key `${hash}:${run padded to 6}`.
- `vds-{hash}` - legacy Vidstack position key; nothing reads or writes it now (old ones may
  linger in a browser's localStorage, harmless)
- Cache Storage (Phase 3b): `shell-<version>` (app shell; current + previous kept),
  `shell-meta` (which versions), `wubby-thumbs` (thumbnails of downloaded VODs)

---

## Testing

### Unit Tests (Vitest)
```bash
npm run test            # run once
npm run test:watch      # watch mode
npm run test:coverage   # coverage report
```
- Located in `tests/unit/` (Listen in `tests/unit/listen/`, fixtures in
  `tests/fixtures/listen/`, made by `npm run fixtures:listen`)
- 427 tests, all passing (2026-11-21). `range-fetch.test.ts` covers every retriable/fatal branch;
  `mp4-index.test.ts` matches ffprobe sample-for-sample, including a synthetic `co64`. `date-range.test.ts` pins `process.env.TZ` (Sydney + New York).
  `VodDiaryScreen.test.tsx` mocks `next/navigation` with a store backed by jsdom's URL. `createMockVideo` (`tests/test-utils.tsx`) includes a
  `videoHash` by default — that's what makes a card navigable. Pass
  `{ videoHash: undefined }` to exercise the inert, non-linked card.

### E2E Tests (Playwright)
```bash
npm run test:e2e        # all suites
npm run test:e2e:ui     # interactive UI
npm run test:e2e:headed # headed browser
npm run test:all        # vitest + playwright
```
- Suites: `player-gestures`, `navigation`, `vod-diary`, `transcript`, `index`, `accessibility`, `mobile`

### Mobile first
- **Primary device:** Lee's main device is an Android phone in Chrome. Run browser checks on
  the `pixel` Playwright project first (`npm run test:e2e:mobile`), desktop second.
- **`tests/listen.spec.ts`** (6 tests):
  - needs `npm run dev` plus a one-off `npm run fixtures:listen -- e2e` (a 195 MB fixture,
    gitignored);
  - starts `tests/support/range-server.mjs`, an archive imitation with Range, CORS without
    exposed headers, multi-range 416 and a failing preflight.
- **`tests/chaos.spec.ts`** (9 tests) runs every network path through
  `tests/support/chaos-proxy.mjs`.
  - **What the proxy does:** seeded resets (early and mid-body), 25 s stalls, 503/429,
    latency, and outages. It's switchable at runtime via `/__chaos?profile=`.
  - **Profiles:** `clean`, `flaky` (~35% bad requests), `brutal` (~50%), `offline`.
  - **Where it runs:** Listen and API on `pixel`, downloads on `pixel-chrome`. Each test gets
    6 minutes, and the whole suite takes ~10 min.
  - **Use it to prove a retry change**, not a single happy-path run.
- **Don't run `player-gestures.spec` alongside Listen/download specs:** it streams real
  archive video, and on a shared machine that starves Listen's index load ("Preparing audio…"
  times out) and a download's cancel timing. Each passes on its own (checked 2026-11-10).
- **`tests/listen-download-parts.spec.ts`** (2 tests, `pixel-chrome`, ~17 min): a 12,492-run
  download (`npm run fixtures:listen -- many`, ~10 MB) runs as 4 parts, saves every run, plays
  with zero network, and a cancel stops every part and keeps what finished.
- **`tests/listen-download.spec.ts`** (3 tests) runs only on the **`pixel-chrome`** project,
  which is real Chrome via `channel: 'chrome'`. Playwright's bundled Chromium accepts a
  Background Fetch but never completes it. Run it with
  `npx playwright test --project=pixel-chrome`.
- **What emulation can't prove** is listed in `docs/listen-mode-phone-checklist.md`. Test a
  branch on the phone over USB port forwarding (`chrome://inspect`).
- **Throughput:** `npm run measure:archive -- <vod-url>` measures real archive speed from the
  site's origin in Chrome.
- **Ad-hoc browser tests against a local server:** serve the page from a real local HTTP
  server, not a Playwright `route` stub. Chrome's Local Network Access blocks a stubbed
  origin's fetches to `localhost`, and that looks exactly like the archive being down.
- **Browser pane:** Vidstack uses `load="visible"`, so in the hidden pane the `<video>`
  never loads. Call `document.querySelector('media-player').startLoading()` to test it.

### Test Strategy
- E2E uses real Supabase data (fetches a video hash from the VOD diary); `listen.spec`
  stubs Supabase and serves a local fixture instead
- `accessibility.spec` "keyboard accessible" counts buttons ~850 ms after load. When the
  diary toolbar renders late, the 3rd button is the dev-only "Open Next.js Dev Tools", whose
  focus lands in a shadow root, so the test fails on timing alone (dev server only).
- Serial execution with `test.beforeAll` for shared state
- Touch detection skips simulation on desktop
- ⚠️ The E2E suite is largely stale (see Remaining Tasks 1). Unit tests + production
  build are the reliable gates; compare E2E runs before/after rather than expecting green.

---

**Last Updated:** 2026-11-14
**Status:** Core complete. Listen mode Phase 1 (audio-only streaming, 1.5×, resume,
lock-screen controls) shipped and passed Lee's phone checklist. `/watch` downloads nothing
until you tap. Phase 2 (background downloads) shipped. Phase 3a hardened every network path
for flaky mobile networks: API retries, Listen self-recovery, download auto-resume, and a chaos
E2E suite. Phase 3b made it an installable offline app (app-shell caching, saved VOD details,
offline diary). Since then: subtitles fixed, lint at 0 errors, a stuck-download watchdog,
and the unit suite no longer skips `supabase.test.ts`. Real-phone checks: rows 1–9 (Phase 1)
passed; row 10 failed once on the S22 (battery saver) and needs a retry; rows 11–24 pending. Unit suite green, `tsc` clean;
Listen, download, chaos and offline E2E green on `pixel` / `pixel-chrome`. The older E2E suite
is largely stale.
