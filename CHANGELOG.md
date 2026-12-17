# Changelog

## 0.4.0 - 2026-12-17

- Two-phase feed refresh: the Host returns the Trending list as soon as the
  list cache is read or refreshed, merges whatever README intros are cached,
  and generates missing model summaries in a background job that the panel
  polls (`enrich.state: pending|done`). Opening or refreshing no longer waits
  for every new repository's summary.
- Stale boards are served immediately while the list refresh runs in the
  background (stale-while-revalidate), with a short retry backoff after a
  failed background refresh.
- README fetches and model generation are separate stages now: all missing
  READMEs are fetched first (deduplicated, up to 12 concurrent requests), then
  summaries run with the configured concurrency. A slow model call no longer
  holds the worker needed to fetch the next README.
- Background tab prefetch requests the list only (`enrich=0`), so summaries
  for boards the user has not opened never compete with the visible board.
- Startup warmup still refreshes the last board and mirrors its images, while
  waiting for enrichment off the panel's request path.
- Shorter model calls: the summarizer now sends a 3,000-character README
  excerpt (was 8,000) and defaults to an 800-token output cap (was 1,600).
  Both are configurable via `summaryInputChars` / `summaryMaxTokens`.
- Each board's enrichment now has a soft deadline (`enrichDeadlineMs`, 8 s by
  default). At the deadline the panel stops polling, queued model/translation
  work is skipped, and calls already in flight finish in the background and
  write the cache for the next open or refresh.
- README lookup has a total per-repository deadline (`readmeTimeoutMs`, 12 s
  by default): the primary `README.md` gets a 3 s slice, then the GitHub API,
  lowercase/rst variants and the Host fallback are raced in parallel. One
  stalled transport can no longer consume the whole budget or block the others.
- Trending fetch now hedges: if the direct request is still pending after
  1.5 s (or fails sooner), the Host fallback transport starts alongside it with
  the remaining time budget; the first valid HTML wins and aborts the other.
- Header art for a board's repositories is pre-mirrored while summaries are
  generated; the summary cache is persisted without waiting for those image
  downloads.
- Added a summary-model picker to the GitHub account dialog: a clickable
  popover grouped by provider, defaulting to the current DSH model and showing
  reasoning / non-reasoning tags so a faster non-reasoning model is easy to
  choose. The choice is saved immediately, is independent of the GitHub
  connection, and applies to subsequent summaries without a restart (cached
  summaries are kept).
- The new `GET/POST /settings` host route projects the live model catalog and
  stores the tri-state `state.json.summaryRoute` preference: absent = legacy
  `summaryProvider`/`summaryModel` config or current default, explicit
  `null` = follow the current default even over that config, object = the
  model chosen in the dialog.
- Added a **Think level** control under the model picker in the same dialog.
  It lists the effective model's advertised reasoning efforts exactly as DSH
  reports them (ids, order and count differ per model; the UI shows the
  catalog's English effort name verbatim, e.g. Off / Low / High / Max, with
  no localization), saves a choice on its own via `POST /settings
  {thinkLevel}` into `state.json.summaryThinkLevel`, and sends the raw effort
  id as `reasoningEffort` on subsequent summary calls. With no saved level, or
  a level the selected model does not advertise, summaries fall back to the
  model's lowest effort (the previous behavior). An Off chip is shown only
  when the model declares an `off` effort; when it does not, the row shows
  only the advertised chips, with no hint copy. The explanatory small print
  under the model picker and Think level row has been removed.

## 0.3.3 - 2026-12-03

- Published a public support address (`wzvxio@gmail.com`) wherever a user or a
  GitHub programme reviewer would look for one: `bugs.email` and the author
  block in `package.json`, a Support section in both READMEs, and a new
  `.github/SUPPORT.md` that says which channel to use for what.
- The panel footer gained a mailto link next to the feedback link, so support
  is reachable from inside DSH without leaving the panel.

## 0.3.2 - 2026-11-19

- README screenshots refreshed from the current UI: the light-theme
  panel in the elevated Material style, the dark-theme panel in flat style.
  Captions in both READMEs now describe the pair. No code changes.

## 0.3.1 - 2026-11-18

- The owner renamed their GitHub account to `wzvx`. The panel footer
  (author name, avatar, repo and feedback links) and the npm metadata
  (`repository`, `homepage`, `bugs`) now all point at
  `github.com/wzvx/dsh-github-trending-masonry`, so the marketplace keeps
  the fast registry install path after the rename.
- `.local/` (runtime image mirror and state written by the plugin host) is
  now gitignored.

## 0.3.0 - 2026-11-17

- Card header art and owner avatars are now mirrored into the plugin's data
  directory (`images/` + `index.json`) and served from a new `/image` route
  with an ETag and a year-long immutable cache. Refreshing the feed reuses the
  files already on disk instead of re-downloading every README banner.
- The mirror is SSRF-guarded: public http(s) hosts only — no private or
  loopback addresses, no credentials, capped redirects and size. SVG is left
  remote (it renders fine directly).
- If the mirror ever fails to fetch, cards fall back to the original remote
  URL and then hide, so a blocked host can never blank a card silently.
- Masonry cards keep stable keys (`owner/repo`), so a rank change no longer
  remounts the card and force-reloads its image.
- DSH startup now warms the panel before it is ever opened: an unref'd timer
  refreshes the board you last viewed (honoring the cache TTL) and pre-mirrors
  its header art and avatars, so the first open paints immediately. Opt out
  with `warmup: false`; tune the delay with `warmupDelayMs`.
- Fixed a mirror index race: concurrent first-time fetches each started from a
  fresh empty index and the slower write silently dropped the faster one's
  entry. Index and state loads are single-flight now.

## 0.2.1 - 2026-11-17

- Waterfall packing: each card now joins the currently **shortest column**
  instead of strict round-robin, so the columns finish level. A tall card no
  longer drags its whole side below the other — e.g. rank 15 fills the free
  space beside rank 13 rather than stacking underneath it. Card heights are
  measured from the rendered DOM, cached per repository and column count and
  re-packed synchronously before paint; late-loading README header art
  re-measures and rebalances only when the packing actually changes, so the
  layout settles instead of oscillating. Rank order still reads left-to-right
  top-to-bottom as closely as balanced columns allow.

## 0.2.0

- Two UI styles, switchable in the panel toolbar and remembered across
  sessions: **flat** (hairline-bordered cards, the previous look) and
  **elevated** (Material Design elevation — cards, buttons, tabs, chips,
  dialogs and inputs float on layered shadows while borders recede; hovering
  a card raises it one step). Shadows and surfaces adapt to light and dark.
- Card header art: when a project README opens with a banner, hero screenshot
  or logo, the card shows it between the title row and the introduction.
  Badge rows are skipped and text-first READMEs render no image, so a card
  grows a picture only when the project actually has one. Starred collection
  entries snapshot the image too; existing README-cache entries upgrade
  themselves silently on first reuse; header art is shown in full (contain, capped at 360px tall).

## 0.1.2

Security hardening for the local panel routes, after a review by the
awesome-dsh-plugin maintainers.

- Every `/dsh-github-trending-masonry/*` handler now refuses requests that did
  not come from the panel itself: it delegates to the connection service's
  `requestRejection` when available and otherwise enforces a loopback peer,
  a loopback `Host`, a same-origin `Sec-Fetch-Site`/`Origin` check. This closes
  the cross-site and DNS-rebinding window opened by `webServer.register`.
- Mutating routes (`star`, `account`) require `Content-Type: application/json`
  and the documented HTTP method; everything else is answered with 405/415
  before any state or credential is touched.
- `/star` no longer falls back to an ambient `GITHUB_TOKEN`/`GH_TOKEN`; only a
  token the user explicitly connected (or configured) can star on their
  behalf. Ambient tokens remain read-only enrichment for the feed.
- Added `tests/security.test.mjs` covering the fence, method/content-type
  checks and the env-token rule.

## 0.1.1

- Panel footer: a "Feedback" link to the issue tracker on the left and a
  "Developed by" author avatar/credit on the right, separated from the content
  by a hairline. Labels are localized in both English and Chinese.

## 0.1.0

First public release.

- GitHub Trending panel rendered as a flat masonry of cards, with daily /
  weekly / monthly boards and category chips.
- Model-written introductions and feature bullets in the DSH UI language,
  cached per repository and language, with deterministic README extraction as
  the fallback when the model is unavailable.
- One-click star: connected GitHub account (Personal Access Token) or a
  local-only collection.
- Persistent feed cache (memory + disk, 30 minutes) plus a `localStorage`
  snapshot, so reopening the panel paints instantly.
- Background prefetch of the other two boards.
