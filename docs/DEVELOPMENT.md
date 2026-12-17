# GitHub Trending（dsh-github-trending-masonry）开发交接

> 给下一个开发 session 的「项目记忆」。发版或收工时更新；新 session 开场先读这份文档，
> 再读 CHANGELOG.md 与 `git log --oneline -10`。最后更新：2026-12-17（**0.4.0** 发布：两阶段刷新 / 模型选择 / Think level，
> 英文 effort 名称直出、无说明小字；npm 与 tag 已核对）。

## 1. 当前状态

| 项 | 值 |
| --- | --- |
| 仓库 | `C:\Users\Administrator\Documents\dsh-github-trending\dsh-github-trending-masonry`（分支 master；外层目录 `dsh-github-trending` 只是本机存放处，真正的插件仓库是内层这个） |
| 远端 | https://github.com/wzvx/dsh-github-trending-masonry（2026-11-18 账号由 Zhang-Eli 改名为 wzvx） |
| HEAD | `84789b2 Release 0.4.0: two-phase board refresh, summary model picker and Think level`，父提交 `7874cec docs: note how to read HEAD vs release baseline in the handoff`；已同步 origin/master 与 `v0.4.0`，工作树干净。发版之后可能只有 `docs:` 提交，不改发布产物——判基线看 `git tag --points-at HEAD` 与 `npm view dsh-github-trending-masonry version`，别看 HEAD 文案 |
| tag | `v0.1.0`…`v0.4.0`；`v0.4.0` 指向 `84789b2`（`git show v0.4.0:package.json` 已核过 tag 带的是 0.4.0）。**没有 GitHub Release**（releases API 返回 0 条） |
| npm | `dsh-github-trending-masonry@0.4.0` = latest；`dist.shasum f402c7f5d0837448066dc7316a1ae14d39a9332c`（2026-12-17 发后与本地 `npm pack --dry-run` 一致），`gitHead 84789b2776cf45f7f9d82840655c50215358940d`，21 files / 83.2 kB / unpacked 303.6 kB；0.3.3 已核 `author.email` + `bugs.email` = `wzvxio@gmail.com`。历史 versions 里有一个 `0.0.0-stage`（早期占位，别删） |
| 公开支持渠道 | `wzvxio@gmail.com`（作者 GitHub profile 上展示的同一个地址），四处落点：`package.json` author/bugs → npm 页面可见；`README.md:97` / `README.zh.md:93` Support 小节；`.github/SUPPORT.md`（GitHub 支持页，**刻意不进 npm tarball**，`files` 白名单不含 `.github/`）；面板页脚「联系支持」mailto（`client.js:46-47` 常量、`:753` MailIcon、`:1622-1633` 渲染） |
| 本地安装 | profile `desktop` 用 link: 指向本仓库：`C:\Users\Administrator\.dsh\profiles\desktop\package.json` 里 `"dsh-github-trending-masonry": "link:C:/Users/Administrator/Documents/dsh-github-trending/dsh-github-trending-masonry"`，且已进 `dsh.profile.bundles`；改文件即生效（client 半边刷新页面，host 半边重启宿主） |
| 测试 | `npm test` → **47/47** 通过（9 个测试文件：client / feed / fetch / image / readme / security / settings / summary / warmup，约 4 s；沙箱里 spawn EPERM 时用 `node --test --test-isolation=none`，必须用真实 node：宿主进程里 `process.execPath` 是 Electron） |
| 门禁 | 本 session 同样未注入 `publish_gate_*` 工具；0.4.0 用全局 runner `node ~/.dsh/skills/dsh-plugin-publish/_gate_run.mjs . publish_gate '{}'`：发布前 `safeToPublish: true`（0 error / 4 warn，均为已知误报，`git-tag-elsewhere` 在 push 后消失），发布后只剩 `version-taken`（预期）。手动自检通过：`cordis.patch.yml` 用 `- insert:`、无 `@deepseek-ai/dsh-*` 依赖、`files` 含 `lib/`+`cordis.patch.yml`+`CHANGELOG.md`、`engines.node >= 22`、`exports["./client"]` 与 `dsh.client.platform` 齐备 |
| 市场 | 已收录且在线（PR **#14897** 的精简描述已生效，发版无需再动条目）：源条目 `wzvx/awesome-dsh-plugin` → `data/plugins/wzvx__dsh-github-trending-masonry.yml`（只有 url/name/category/description，**不含版本号**）；构建产物 `https://awesome-dsh-plugin.com/plugins.json`（14434 条，命中 1）与 `https://awesome-dsh-plugin.com/index.json`（format 1，7585 条）里的 `version` 由站点探针刷新，**2026-12-17 发后站点仍显示 0.3.3**，探针稍后会刷新到 0.4.0；downloads 2196（2026-11-03→12-02）、stars 0 |

## 2. 架构地图

| 文件 | 职责 |
| --- | --- |
| `index.js` | Host 入口，`inject: ['webServer']`。7 条 `/dsh-github-trending-masonry/*` 路由（state/feed/star/account/health/image/settings） + 安全 fence + 缓存编排 + star/account + 启动预热 + config 解析 + 简介模型目录/偏好与 Think level 解析 |
| `client.js` | Web 面板 bundle：`window.__ModuleLoader__.load`；注册 `sidebar.panellist`（order 35）与 `main` key；卡片瀑布流、周期 tab、分类 chips、收藏/账号、账号弹窗内的简介模型弹出点选器、页脚（`PanelFooter`：反馈 issue 链接 + 联系支持 mailto + Developed by）；内嵌 ZH/EN 字典；localStorage 偏好与快照 |
| `lib/trending.js` | 解析 https://github.com/trending（GitHub 没有官方 Trending API），字段缺失一律降级 |
| `lib/analyze.js` | 确定性分类（chips）+ 技术栈行，不依赖 token |
| `lib/readme.js` | 取 README（raw 优先，GitHub API 兜底）→ `intro` / `features` 纯文本 |
| `lib/summarize.js` | 用 DSH 模型服务把 README 写成界面语言的简介 + 要点；`routeProvider` 每次调用动态解析模型（账号弹窗选择 / 旧配置 / 当前默认）与 Think level（`reasoningEffort`，模型不支持则回退最低档） |
| `lib/translate.js` | 优先 DSH `translator` 服务，Google 公共端点兜底；失败保留原文 |
| `lib/enrich.js` | 每个板块的 README + 简介 + 头图 image enrich，磁盘缓存 `readme-cache.json` |
| `lib/cache.js` | `FeedCache`：内存 + 磁盘（`feed-<since>-<lang>.json`），TTL 默认 30 分钟 |
| `lib/image-mirror.js` | `ImageMirror`：README 头图/头像按 URL hash 镜像到 `images/` + `index.json`；SSRF 校验（私网/元数据/凭据/自定义端口拒绝）、≤6MB、≤4 跳重定向、SVG 不镜像、300 条/60MB LRU；**抓取绝不带 token** |
| `lib/store.js` | `state.json`：本地收藏、账号元数据、token 兜底、简介模型偏好 `summaryRoute`（缺失/`null`/对象三态）与 Think level `summaryThinkLevel`；原子写、0600 |
| `lib/github.js` | `verifyToken`（`GET /user`）/ `setStar`（`PUT`+`DELETE /user/starred/{owner}/{repo}`，204 为成功）；`API = https://api.github.com`；固定头 `accept: application/vnd.github+json`、`user-agent: dsh-github-trending-masonry/1.0`、`x-github-api-version: 2022-11-28`；`rateLimitMessage()` 读 `x-ratelimit-remaining` / `x-ratelimit-reset` |
| `tests/security.test.mjs` | 11 个路由安全用例（fence、405/415、/image CSRF、env token 不可用于加星） |
| `tests/readme.test.mjs` | 6 个 README 头图/简介用例（跳过徽章与小图、相对路径解析、缓存 image 兼容回填） |
| `tests/image.test.mjs` | 5 个镜像用例（首次拉取+磁盘复用、ETag 304、头像重定向链、参数校验、私网/SVG/超大/重定向环拒绝） |
| `tests/warmup.test.mjs` | 3 个启动预热用例（无面板请求即写盘、跟随 lastFeed、TTL 内重启不重抓） |
| `tests/feed.test.mjs` | 5 个两阶段 /feed 用例（先出榜后补简介、陈榜后台刷新、README 不排队、软截止、头图预镜像） |
| `tests/fetch.test.mjs` | 6 个 README / Trending 抓取容错与预算用例 |
| `tests/summary.test.mjs` | 2 个简介预算/截止用例（3000 字输入、800 tokens 输出、过期不发起调用） |
| `tests/settings.test.mjs` | 7 个简介模型设置用例（目录/默认来源、保存与显式跟随默认、旧配置与界面选择的优先级、Think level 独立保存/重启/清空、推理档位下发与不支持档位回退） |
| `tests/client.test.mjs` | 2 个客户端 bundle 用例（同 realm 二次求值/apply、双语字典键一致） |
| `.github/SUPPORT.md` | GitHub 侧公开支持渠道说明（渠道分工 / 提交前检查 / 响应时间）；Developer Program 要求的「公开联系邮箱」在仓库内的落点 |
| `locale/*.json` | **只**是市场元数据（meta / nav），不驱动面板文案 |
| `cordis.patch.yml` | bundle insert：id `github-trending-masonry`（必须是 `- insert:`，见第 5 节） |
| `assets/`、`screenshots.json` | 市场用截图与图标；市场页 icon 走 `assets/icon-180.png`（已核可访问） |

数据落点：

- `~/.dsh/plugin-data/github-trending-masonry/`（本机；路径由 `config.dataDir` → `DSH_PROFILE_DIR` → `DSH_PROFILE` → `~/.dsh/plugin-data` 依次决定）：`state.json`、`feed-<daily|weekly|monthly>-<lang>.json`、`readme-cache.json`、`images/` + `index.json`（图片镜像，0600 原子写）。
- GitHub token：DSH credentials 记录 `dsh-github-trending-masonry/github-token`；credentials 服务不可用时才落到 `state.json`。
- 浏览器 localStorage：`dsh-github-trending-masonry:prefs`、`dsh-github-trending-masonry:snapshot:<since>:<lang>`。

## 3. 常用命令

```bash
cd /c/Users/Administrator/Documents/dsh-github-trending/dsh-github-trending-masonry
node --check index.js && node --check client.js   # 语法
npm test                                          # node:test，47 例
npm view dsh-github-trending-masonry version      # 线上版本（被缓存挡住时加 --prefer-online）
git log --oneline -10 && git tag --list | tail -5 # 基线
```

发布前的本地核验（没有 `publish_gate_*` 工具时的等价动作，0.3.3 实测走通）：

```bash
node -e "const p=require('./package.json');console.log(p.version,p.bugs.email,p.author.email)"
npm pack --dry-run 2>&1 | tail -12          # 记 total files + shasum
git diff --check && git diff --stat         # 行尾噪音 / 只含预期文件
grep -n 'insert:' cordis.patch.yml          # 挂载行必须在 insert 下
grep -rn '@deepseek-ai/dsh-' index.js client.js lib package.json   # 必须为空
```

本地生效方式：改 `client.js` → 刷新桌面端页面（Ctrl+R；必要时到插件页禁用/启用一次）；改 `index.js`（Host 半）→ 重启宿主进程。**新增模块顶层的常量/组件同样要重启**——HMR 只对正在跑 `pnpm dev:web` 的 client-plugin 生效，本机没开，所以 0.3.3 的页脚链接得重启一次宿主才看得见。

## 4. 发布流程（简版）

1. `package.json` bump 版本 + `CHANGELOG.md` 加小节（版本号**必须问用户**，不要自作主张）。
2. `npm test` 全绿；门禁（若有）跑到 0 error。没有门禁工具时按第 3 节的等价核验。
3. `npm pack --dry-run` 记录 shasum 与文件数（0.4.0：21 files / 83.2 kB / `f402c7f…`）。
4. `git commit` → `git tag vX.Y.Z` → **`git show vX.Y.Z:package.json` 确认 tag 带的是新版本**（真实事故：工作树改了版本没提交，tag 打在旧提交上，版本号被 npm 永久占用只能改发）→ push master 与 tag。
5. `npm publish --access public`。之后 registry 有 **35–252 秒**不可见，属正常；`npm view` 还会命中本地 manifest 缓存，所以核对**必须加 `--prefer-online`**。这期间**绝不重复 publish**，等一会再读。
6. 逐字节比对 `npm view <pkg>@<ver> dist.shasum` 与本地 shasum：相同才算「线上就是这份构建」。**比 shasum，不比版本号** —— 版本号相同而字节不同是最常见的自欺。
7. 市场：源条目 yml 不含版本号 → 发版**不需要**新 PR；`plugins.json` / `index.json` 的 `version`、`downloads` 由站点探针刷新。只有名称/描述/分类变了才提 PR（提 PR 前先问用户，见第 5 节）。
8. 更新本文件第 1、6 节，随代码一起提交。
   完整流程（含市场 PR、token、2FA）见 skill `dsh-plugin-publish` 与同目录 `reference.md`。

## 5. 关键设计与坑

- **不要**给 `window.__ModuleLoader__.load` 加永久 guard。loader 在禁用/HMR 时会 invalidate factory 并重新执行 bundle；guard 会吞掉第二次注册，插件的侧边栏入口直接消失（0.1.0 上线后实际发生过，已修）。loader 的 `executedBundleUrls` 已防同一 URL 重放。
- `webServer.register` **没有**准入控制：所有 handler 必须经过 `refusalOf` / `guard`（优先 `connection.requestRejection`，回退 loopback peer/Host + `sec-fetch-site`/`Origin`）；POST 必须 `application/json`（先 415 再读 body）；`/star`、`accountView` 用 `resolveToken({ env: false })`，环境变量 token 只做只读 enrichment。新增路由必须进 `tests/security.test.mjs` 的路由清单（当前 7 条）。
- **支持邮箱是「多处同步」的契约**：`package.json`（author.email + bugs.email）、`README.md`、`README.zh.md`、`.github/SUPPORT.md`、`client.js` 页脚常量。只改仓库不改已发布版本 → 就会出现 0.3.2 那种「GitHub 上有、npm 上看不到」的分裂（0.3.3 就是补这个）。`.github/` 不在 `files` 白名单里是有意为之。
- GitHub Developer Program 只要求两条：① 有真实调用 GitHub API 的集成（本插件：`api.github.com` 的 `/user`、`/user/starred/{owner}/{repo}`、`/repos/{full}/readme`）② 面向 GitHub 用户的公开支持邮箱。截至 2026-12-03 **两条都已满足**；但注册入口未能核实——`https://developer.github.com/program/` 与 `https://github.com/extensibility` 都返回 404，而官方文档 `docs.github.com/zh/integrations/concepts/github-developer-program` 仍写着「立即注册」。计划本身后来已对所有开发者开放（不要求付费账号）并改为分级福利。注意计划口径里的 integration 实践中常指注册过的 GitHub App / OAuth App，本插件走的是用户自带 PAT（`client.js:39` 生成链接 scopes=`public_repo`）。
- 市场探针给本插件打的能力标签：`fs-write, fs-read, network, env`，红线一条「reads credentials/secrets AND has network access」。这是站点侧的静态判定、不是漏洞通告，但它会显示在市场页上；改 token 存取或网络面时要预期这条描述随之变化。
- 面板文案在 `client.js` 的 ZH/EN 字典里；只改 `locale/*.json` 不会改变 UI。改标题/导航名要同时改 client.js 两个字典 + `locale/zh.json` + `locale/en.json`。
- token 优先级：credentials 记录 → `state.json` 兜底 → `config.token` → 环境变量（仅 `env:true` 的只读路径）。别把 env token 接进写路径。
- 缓存：两层——榜单层 `feed-<since>-<lang>.json` 只存抓取+分析后的列表，README/简介在 `readme-cache.json`；`/feed` 先返回榜单层并合并已缓存的简介（过期缓存先回旧榜，后台 SWR 刷新），新榜单的 enrich 由后台任务执行，响应用 `enrich.state: pending|done` 让客户端轮询 `/feed` 补齐。`refresh=1` 只同步等榜单抓取完成，不再等模型。localStorage 快照仍用于即时开屏。磁盘缓存带 `version` 常量，改结构要升 `CACHE_VERSION` 或兼容旧记录。
- 预算与兜底：summarizer 默认 README 输入 3000 字、输出 800 tokens（`summaryInputChars` / `summaryMaxTokens` 可调）；`enrichDeadlineMs` 默认 8000ms 软截止——到点 job 状态变 done、跳过还没开始的模型/翻译项，在途调用继续并在完成后写缓存（下次打开或刷新可见）；warmup 仍等完整 task 再镜像图片。README 抓取总预算 `readmeTimeoutMs` 默认 12s：主 `README.md` 只占 3s，其余 GitHub API、小写/rst 变体与 Host fallback 并行竞速，先成功者胜出并 abort 其余。Trending 直连先发，1.5s 仍无结果或直连失败就启动 Host fallback（共享剩余预算），先成功者胜出并取消另一个。README 抓完即在摘要生成期间通过 `onImage` 并发预镜像头图（上限 4），摘要缓存先落盘，不等图片下载。
- 卡片头图：`extractReadme(raw, fullName)` 返回 `image`；`lib/readme.js` 的 `extractHeaderImage` 只扫 README 前 120 行，跳过 shields.io/badge 等徽章与 ≤100px 小图，相对路径解析到 `raw.githubusercontent.com/<full>/HEAD/`。`readme-cache.json` 的 `image` 字段为兼容式新增（未升 CACHE_VERSION）：旧条目缺 key 时 `ReadmeEnricher.upgradeImage` 首用补抓一次只回填 image，不动 intro/features/summaries/translations。卡片渲染在 meta 与 intro 之间，`client.js` `imageOf` 再校验一次 https。
- 图片镜像：`/feed` 的 `item.image` 仍是远程 URL（契约不变），`client.js` 按 `fullName` 拼 `/image?repo=` 走镜像、`data-remote` 兜底直连再挂隐藏（`degradeImage`）；卡片 React key 用 `owner/repo` 不带 index，排名变化不重挂载。镜像条目 key = `sha256(url).slice(0,32)`，同图不同 URL 会各存一份（README 换图链接即换 key，自动更新）。
- 启动预热：index.js 尾部 `effect` 定时器（unref+cleanup；`warmup:false` 关闭，`warmupDelayMs` 0..60000 默认 1500）→ `warmupFeed()`：`store.feedHint()`（`/feed` 时 `rememberFeed` 写入 `state.json.lastFeed`）决定榜单，`prepareBoard(..., { awaitFresh: true })` 尊重 TTL 并启动/复用后台 enrich，等该 job 结束后重新 hydrate 取到新 image，再并发 4 预镜像 item.image+头像（上限 80）。**预热拼的头像 URL 必须与 handleImage 模板逐字节一致**（镜像 key 是 URL 哈希，改一处必改两处）。测试坑：其余 suite 的 boot 必须传 `warmup:false`（否则定时器真发网络请求）；warmup 测试的 fetch stub 必须带 `ok: true`（fetchTrending 检查 response.ok）。
- 简介模型选择：`state.json.summaryRoute` 是三态——字段缺失 = 无界面偏好（走旧 `summaryProvider` + `summaryModel`，否则当前默认）；`null` = 显式跟随当前默认（压过旧配置）；`{provider, model}` = 账号弹窗里选定的模型。`createSummarizer` 的 `routeProvider` 每次调用重新解析，所以改模型后下一次生成立即生效，但 `summaryKey` 只含 README/语言，已有简介缓存不会重写。`GET /settings` 通过 `ctx.llm.listProviders()/listModels()/resolveModelInfo()` 投影目录（30 秒缓存）并返回 `source`/`route`/`default`/`groups`，`POST /settings` 写偏好（`mode:"default"`、`{provider, model}`，或单独 `{thinkLevel}` 只改推理档位）；不要依赖浏览器侧 `remote.models`，Host 端自建目录才可离线测试。
- Think level：`state.json.summaryThinkLevel` 存 effort id（如 DeepSeek 的 `off`/`low`/`high`/`max`），缺失或 `null` = 自动取模型 `reasoning.efforts[0]`。Host 的 `summaryRoutePreference()` 把保存的档位作为 `reasoningEffort` 放进 route，`summarize.js` 的 adjust 回调只有在当前解析出的模型 `reasoning.efforts` 确实包含该 id 时才采用，否则回退最低档；非推理模型（无 `reasoning`）不会收到 `reasoningEffort`。前端 Think level 档位来自 `/settings` 目录里当前生效模型的 `reasoning.efforts`，按模型动态生成，不写死档位名或数量：保存/发送的是原始 effort id，界面直接显示目录给的英文 `name`（缺失时回退原始 id），不做中文映射（`think.*` 只保留 `label`/`unavailable`/`saveFailed`，不再有档位名对照），档位描述作 tooltip。只有 `reasoning.efforts` 里确实有 `off` 才显示 `Off`，没有时不再加小字说明；不能强行发 `off`——pi-ai 的 `resolveReasoningLevel` 会抛 `UNSUPPORTED_REASONING_EFFORT`。模型栏与 Think level 下方的说明小字已按要求移除（`model.hint`、`think.hint`、`think.noOffHint` 均已删除），不要恢复。自定义 pi-ai 模型需在其 `reasoningEfforts` 声明无值 `off:`（由 pi-ai 按协议关闭）；本机 desktop profile 已为 `qwen-token-plan-cn/deepseek-v4.1-flash-1214` 补上。
- README 的 Options 是公开契约：改 config key 或取值范围要同步 README 与 `index.js` 的 clamp。
- 门禁的 `client-double-load` 警告是已知误报（探针会把 bundle 执行两次），不要为此加回 guard。
- 开发机是 Windows + MSYS bash：`.git/index.lock` 偶发权限拒绝是暂时性的，重试即可；持续出现用 `diagnose-windows-sandbox-acl`。另注意 MSYS 的 `/tmp` 与 node 眼里的 `/tmp`（→ `C:\tmp`）不是同一处，curl 落盘再 `require('/tmp/x.json')` 会 ENOENT；读远端 JSON 直接 `node` + `fetch` 更稳。同理，在 run_code 里嵌长 markdown 时别用反引号模板串（正文满是反引号会截断），用转义过的行数组。
- **推 PR / npm 发布配套的 GitHub 操作前必须先向用户确认**（2026-11-13 用户指示）：包括 awesome 市场条目 PR 等；本地 commit 不受限，但提交前先 `git diff --stat` 确认行尾噪音未被带入。
- `run_code` 程序不显式传 `timeoutMs` 时 120 s 被杀；含 `sleep` 的等待要把 sleep 和后续核对写进同一个程序并抬高 `timeoutMs`，不要拆成两轮。

## 6. 已知限制与下一步候选

- [ ] 市场两份构建文件（`plugins.json` / `index.json`）的 `version` 仍显示 **0.3.2**，等站点探针刷新；**不要**为它改源条目 yml 或重开 PR。
- [ ] GitHub Developer Program 的注册入口未能核实（两个经典 URL 均 404，见第 5 节）。要报名得先找到当前入口；资格条件已满足。
- [ ] 面板页脚「联系支持」mailto 只做了静态验证（`node --check` + 25/25 测试 + 代码位置），**尚未在重启后的 DSH 界面上目视确认**：重启宿主 → 侧栏 GitHub Trending → 看页脚是否出现「联系支持」和信封图标。
- [ ] 没有 GitHub Release（只有 tag）；需要 tgz 附件时再补。
- [ ] README「Options」里 env token 的说法仍未写「仅用于读取/限流」（`README.md:70`、`README.zh.md:76`），与 0.1.2 的只读规则容易误读。
- [ ] 建议补 `normalizeSince` / `parseTrendingHtml` / `classify` 的纯函数单测（缓存版本兼容已由 readme/warmup 用例部分覆盖）。
- [ ] Trending 只能抓 `github.com/trending` 的 HTML（GitHub 无官方 API）→ 页面结构一变就得修解析；字段缺失已有降级，但解析命中为 0 时榜单会静默变空，值得加一条告警日志。
- [ ] 当前 profile 是 link: 开发安装；正式安装走 npm/市场（条目里的命令：`dsh plugin --profile web add dsh-github-trending-masonry`），`files` 白名单不含 `tests/`、`docs/`、`.github/`。

已解决（留在这里免得有人重新去查）：市场描述精简 PR **#14897 已合并生效**（`plugins.json` 里就是含隐私披露的那版描述）；format-1 索引已上线于 `https://awesome-dsh-plugin.com/index.json`（旧记录里「jsdelivr 上 `awesome-dsh-plugin/dsh-plugin-catalog` 的 index.json」现在 404，不再是判断依据）；`docs/market-entry.pending.yml` 已于 `0635e68` 删除。

## 7. 新 session 开场清单

1. 读本文件 + `CHANGELOG.md` 最近两条 + `git log --oneline -10`。
2. `npm test` 确认 **47/47**；`npm view dsh-github-trending-masonry --prefer-online version` 应为 0.4.0；确认 profile 的 link: 仍在。
3. 桌面端确认面板能打开（侧栏 GitHub Trending），顺手完成第 6 节那条页脚目视验证。
4. 查市场收录：`curl -s https://awesome-dsh-plugin.com/plugins.json | grep -c dsh-github-trending-masonry`（应 ≥1），以及 `…/index.json`。
5. 向用户复述当前版本 / 测试数 / 未完成项，再动手；收工更新第 1、6 节并提交。
6. 若本文件与实际不符（版本、测试数、市场状态、远端 URL），**以实际为准并当场修正本文件**——文档过期比没有文档更坑。
