# Support

Public support contact for **dsh-github-trending-masonry**: <wzvxio@gmail.com>

## Where to ask what

| Situation | Channel |
| --- | --- |
| A board fails to load, a card renders wrong, a feature request | [Open an issue](https://github.com/wzvx/dsh-github-trending-masonry/issues) |
| A token or account question you would rather not write in public | Email |
| Logs or screenshots that may contain private repository names | Email |
| A security problem (SSRF, XSS, token handling) | Email — please do not open a public issue |

Issues are the channel that gets a fix scheduled into a release. Email is
answered too, but the answer usually ends up as an issue anyway.

## Before writing

- Which version you are on — the DSH plugin list shows it, and it is the
  `version` field of the installed package's `package.json`.
- Whether the star was supposed to sync to GitHub or stay local — the
  `GitHub` / `本地` badge on the card under **我的收藏**.
- If a board looks stale, note that GitHub has no official Trending API: the
  plugin reads the Trending page's markup, so a GitHub-side redesign can break
  parsing until the plugin catches up. The panel keeps showing the last cached
  board in the meantime.

## Response time

Best effort, typically a few days. This is an independent plugin maintained in
spare time, not an official GitHub product.
