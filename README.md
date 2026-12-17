# GitHub Trending (DSH plugin)

[English](README.md) | [中文](README.zh.md)

Browse GitHub Trending's daily, weekly and monthly boards in a masonry layout, with one-click starring that syncs to GitHub.

![The GitHub Trending panel in the DSH sidebar — light theme with the elevated Material style](assets/screenshot-1.png)

![The same panel in dark theme, flat style — cards sit flush on the background with hairline borders](assets/screenshot-2.png)

## What it does

- **Daily / weekly / monthly boards**: GitHub Trending's three time windows, one tab switch apart.
- **A readable introduction for every project**: the Harness model (your current default model, no extra API key) writes a fluent 2-4 sentence introduction plus 3-4 highlight bullets that explain what the project is and what it solves — written for readers, not copied from the README.
- **Pick the summary model**: open the GitHub account button in the header; the dialog's "Summary model" field expands a clickable list of every available model (tagged reasoning / non-reasoning). It follows the current default model unless you pick one — handy for switching to a faster non-reasoning model. Under it, the **Think level** chips lower or turn off reasoning for summaries (the levels are those the model itself advertises, e.g. Off / Low / High / Max; default: the model's lowest level).
- **Board first, summaries later**: opening or refreshing returns the Trending list immediately; a stale board stays visible while the new list is fetched in the background. Model-written intros are generated off the request path and fill in card by card instead of holding up the whole page.
- **Speaks your UI language**: a Chinese panel gets Chinese introductions, an English panel gets English ones, so cards match the interface around them.
- **Masonry cards**: responsive columns where a longer introduction simply makes a taller card, and the whole board scrolls as one page.
- **Instant tab switches**: once the visible board loads, the other two are readied in the background; reopening the panel paints the last content immediately, and the refresh button is there when you want live data.
- **One-click star**: connect a GitHub account (Personal Access Token) and the star lands on your real account; without an account it is kept in "我的收藏" and survives restarts.
- **Only what matters on a card**: the introduction, the project's README header art when it has one, the tech stack, the period tag and the category chips.
- **Pictures don't re-download**: header art and avatars are mirrored to the plugin's data directory once and served with an immutable cache — refreshing the feed reuses the files on disk, so only a project whose README art actually changed costs a new download.
- **Ready before you open it**: shortly after DSH starts, the plugin refreshes the board you last viewed and pre-downloads its images in the background — the first panel open shows real content at once instead of starting the download then.

## Install

```sh
dsh plugin --profile desktop add dsh-github-trending-masonry
```

Restart DSH, then click the trending icon in the sidebar icon list to open the panel.

## Using it

- Click the trending icon in the sidebar → the panel opens in the main column.
- Switch **日榜 / 周榜 / 月榜** at the top, filter by the category chips, click a card's top-right star to star the project.
- **我的收藏** lists everything you starred, newest first: a `GitHub` badge means it was synced to your real account, a `本地` badge means it lives only on this machine.
- The account button in the header lets you **connect GitHub**: paste a Personal Access Token (a classic token with the `public_repo` scope is enough to star public repositories), and from then on stars go straight to your GitHub account. Everything works without connecting too — the collection then stays local, and disconnecting never deletes it.
- The same dialog's **Summary model** field opens a clickable model list: it follows the current default unless you choose a specific model. The choice is saved immediately, applies only to new summaries (cached ones are kept), and survives disconnecting GitHub.
- **Think level** below the model lists the efforts the current model actually advertises. Different models expose different counts, orders and ids (for example low / medium / high / xhigh / max), so the chips are never hardcoded: they follow that list and save the effort's raw id. The lowest level is selected by default. Clicking a chip saves it at once for the next summary call; if you switch to a model that does not support the saved level, it falls back to that model's lowest effort. **Off only appears when the model advertises `off`** (DeepSeek's official models do; some custom providers need `off:` declared in their model config — see below). The model picker and Think level row intentionally carry no explanatory copy.

## Releases

### 0.1.0 — first public release

- Daily / weekly / monthly boards, masonry card layout, category filtering.
- Model-written introductions: a 2-4 sentence blurb plus 3-4 highlights, in your DSH UI language, cached per project.
- One-click star: synced to a connected GitHub account, or kept in "我的收藏" without one.
- Background prefetch and local caching: reopen the panel instantly, refresh for live data.

Detailed changes for later versions live in [CHANGELOG.md](CHANGELOG.md).

## Options

You normally do not need any of this. To change something, give the plugin a
config in the profile's `cordis.patch.yml`:

```yaml
- id: github-trending-masonry
  name: dsh-github-trending-masonry
  config:
    ttlMinutes: 30        # how long a board is cached, 5..1440, default 30 min
    warmup: true          # warm the last-viewed board shortly after DSH starts
    warmupDelayMs: 1500   # that warm-up's startup delay, 0..60000
    summaries: true       # model-written intros; false = show translated README text
    summaryProvider: ''   # legacy fixed route; a UI model choice overrides it
    summaryModel: ''      # legacy fixed model; requires summaryProvider too
    summaryConcurrency: 6 # parallel model calls, 1..8
    summaryTimeoutMs: 60000
    summaryMaxTokens: 800  # output cap per summary, 256..1600
    summaryInputChars: 3000 # README excerpt sent to the model, 1000..8000
    enrichDeadlineMs: 8000 # soft per-board summary deadline, 1000..120000
    readmeTimeoutMs: 12000 # total per-repository README lookup budget, 2000..30000
    dataDir: ''           # where caches and the collection are stored
    token: ''             # pin a token here instead of connecting in the UI
```

Summary model precedence: the choice saved in the GitHub account dialog > `summaryProvider` + `summaryModel` here (both must be set) > the current DSH default model. Choosing **Follow current default model** in the dialog explicitly follows the current default even when the fixed config above is set. Changing the model does not rewrite cached introductions.

The **Think level** is stored separately as `summaryThinkLevel` in `state.json` and only affects summary generation. A saved level is sent as `reasoningEffort` on the next model call; when none is saved, or the effective model does not advertise that level, the lowest effort is used (the previous behavior).

Think level options come entirely from `reasoning.efforts` in the model metadata: each effort's `id` is what gets stored and sent, while the UI shows the catalog's own English `name` verbatim (falling back to the raw id only when it has no name) and never localizes it. So names such as `off`, `low`, `medium`, `high`, `xhigh` and `max` all work without special-casing, and the stored id is passed through unchanged. **Whether Off is offered is also up to the model declaration**: if the lowest chip is Low, that model simply does not declare an `off` effort. For a custom pi-ai provider, add a valueless `off:` under that model's `reasoningEfforts` (pi-ai then disables reasoning the way its protocol supports); DSH's model catalog and this Think level row will automatically gain an Off chip.

When no account is connected in the UI, the `GITHUB_TOKEN` / `GH_TOKEN`
environment variables are used as well.

## Data & privacy

- Board caches, introduction caches, your collection, the account metadata, the
  summary-model choice and its Think level all live on this machine, under
  `plugin-data/github-trending-masonry/` in the profile directory.
- The GitHub token is stored in the DSH credentials service; if that service is
  unavailable it falls back to an owner-only JSON file on this machine. The
  token is never sent anywhere except GitHub itself.
- Introductions are generated through DSH's own model service, so you do not
  need an API key of your own.

## Good to know

- The first time a board loads, the model writes introductions, which costs a
  small amount of tokens (11-25 per board, and only for projects it has not seen
  yet); results are cached. They fill in the background while the board is
  already visible. Set `summaries: false` to turn this off entirely.
- The plugin only tracks stars it issued itself. Repositories you starred on
  GitHub before will show as unstarred on their cards — click once and it is
  correct again, and starring twice is harmless.
- If GitHub changes the Trending markup, the panel keeps showing the last cached
  board and recovers automatically once parsing is updated.

## Support

The public support contact for this plugin is **wzvxio@gmail.com** (the same
address shown on the [author's GitHub profile](https://github.com/wzvx)). Email
is the right channel when the issue tracker is inconvenient: a board that will
not load and you cannot describe publicly, a question about how the token is
handled, or a log you would rather send privately.

For bugs and feature requests, [open an issue](https://github.com/wzvx/dsh-github-trending-masonry/issues)
instead — that is how a fix gets scheduled into a release.

---

The approach to reading GitHub Trending was inspired by the MIT-licensed
`@royalsan/dsh-github-trending` plugin; this plugin is an independent
implementation with its own UI, data model and caching.
