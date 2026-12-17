# GitHub Trending（DSH 插件）

[English](README.md) | 中文

用瀑布流浏览 GitHub Trending 的 日/周/月 榜单，支持一键Star并同步到GitHub。

![DSH 侧栏中的 GitHub Trending 面板（浅色主题 · 悬浮 Material 风格）](assets/screenshot-1.png)

![深色主题 · 扁平风格——卡片以细边框贴合背景](assets/screenshot-2.png)

## 功能

- **日榜 / 周榜 / 月榜**：GitHub Trending 三个时间维度的热门仓库，切换标签即可对照趋势。
- **每个项目一段读得懂的中文简介**：由 Harness 的模型（当前默认模型，无需额外 API Key）为仓库撰写 2–4 句通顺介绍，外加 3–4 条亮点，讲清楚它是什么、解决什么问题，读起来像人写的，不像机翻的 README 片段。
- **简介模型可以换**：点右上角 GitHub 账户按钮，弹窗里的「简介生成模型」可以点开选择任意可用模型（列表标出推理 / 非推理）；默认跟随当前模型，也可以换一个更快的非推理模型来写简介。选好模型后，下面的 **Think level** 还能把推理调低或关闭（档位由模型自己声明，直接显示模型返回的英文名称，如 Off / Low / High / Max；默认取最低档）。
- **先出榜，简介后补**：打开面板或刷新时先返回并显示 Trending 列表；缓存过期时先展示上一次的榜单，后台再抓新榜。模型简介在后台生成并逐张卡补上，不再让整页等所有摘要。
- **跟随 DSH 界面语言**：中文面板得到中文简介，英文面板得到英文简介，与界面一致。
- **瀑布流卡片**：自适应列宽，简介长的卡片自然更高，整页连续滚动，一屏能看到更多项目。
- **切换零等待**：当前榜单出现后，另外两个榜单已在后台准备好；再次打开面板会立刻呈现上次的内容，刷新按钮才会重新获取实时数据。
- **一键加星**：连接 GitHub 账号（Personal Access Token）后，星标直接打到你真实的 GitHub 账号；未连接时也能收藏，保存在「我的收藏」标签里，重启后仍在。
- **卡片只看该看的**：项目简介、README 头图（项目有图时才显示）、技术栈、时间标签与分类标签。
- **刷新不重下图**：README 头图与头像会镜像到本地一次，之后按一年不变缓存直接复用——项目没变，刷新缓存时图片不再重新下载。
- **打开前已就绪**：DSH 一启动，插件就在后台刷新你上次查看的榜单并预下载图片——第一次打开面板直接呈现内容，而不是那时才开始下载。

## 安装

```sh
dsh plugin --profile desktop add dsh-github-trending-masonry
```

装完重启 DSH，点击侧栏图标列表里的趋势图标就能打开面板。

## 怎么用

- 侧栏点击趋势图标 → 面板在主栏打开。
- 顶部切换 **日榜 / 周榜 / 月榜**，用分类标签筛掉不感兴趣的方向，点卡片右上角的星标加星。
- **我的收藏** 按时间倒序列出加过星的仓库：标 `GitHub` 的表示已经同步到你的真实账号，标 `本地` 的表示只存在这台机器上。
- 右上角的账号按钮可以 **连接 GitHub**：填一个 Personal Access Token（classic token，勾上 `public_repo` 就够给公开仓库加星），之后加星会直接打到你自己的 GitHub 账号。不连接也能正常用，收藏只保存在本机；断开连接不会删掉本地收藏。
- 同一个弹窗里的 **简介生成模型** 点开就能选：默认跟随当前默认模型，也可以选任意具体模型；选择会立即保存，只影响之后新生成的简介（已有缓存不会重写），断开 GitHub 账户也不会清掉这个选择。
- 模型栏下方的 **Think level** 会列出当前模型实际支持的推理档位：不同模型的档位数量、顺序和 id 都可能不同（例如 Off / Low / Medium / High / XHigh / Max），这里不写死，只按模型声明的列表展示和保存；档位直接显示模型目录返回的英文原文，不做中文映射。点一下立即保存并用于之后的简介生成，默认选中最低档。**只有模型声明了 `off` 才会出现 `Off`**（DeepSeek 官方模型有；部分自定义服务需要在其配置里声明 `off:`，见下文）。若换了模型后已保存的档位不被支持，会自动回退到新模型的最低档。

## 版本记录

### 0.3.0 — 图片本地镜像

- README 头图与作者头像镜像到插件数据目录 `images/`，`/image` 路由带 ETag 与一年 immutable 缓存；刷新榜单不再重新下载未变化项目的图片。
- 镜像抓取带 SSRF 防护：只拉公网 http(s) 主机，拒绝内网/元数据地址、URL 凭据、自定义端口与超大文件；SVG 保持远程直连。
- 卡片 key 改为按 `owner/repo` 稳定标识，排名变化不再重挂载、不再触发图片重载。
- DSH 启动后自动在后台预热上次查看的榜单并预镜像图片（`warmup: false` 可关）；修复并发镜像时 `index.json` 条目被相互覆盖丢失的竞态。

### 0.1.0 — 首个公开版本

- 日榜 / 周榜 / 月榜，瀑布流卡片布局，分类标签筛选。
- 模型撰写项目简介：2–4 句介绍 + 3–4 条亮点，跟随 DSH 界面语言，结果缓存。
- 一键加星：连接 GitHub 账号同步到真实账号，未连接则保存在「我的收藏」。
- 后台预取与本地缓存，重开面板秒开，刷新按钮取实时数据。

后续版本的详细变更见 [CHANGELOG.md](CHANGELOG.md)。

## 可选设置

一般不需要改。需要时在 profile 的 `cordis.patch.yml` 里给这个插件加一段 config：

```yaml
- id: github-trending-masonry
  name: dsh-github-trending-masonry
  config:
    ttlMinutes: 30        # 榜单缓存多久刷新一次，5..1440，默认 30 分钟
    warmup: true          # DSH 启动后是否后台预热上次查看的榜单与图片
    warmupDelayMs: 1500   # 预热前的等待毫秒数，0..60000，默认 1500 毫秒
    summaries: true       # 是否让模型写简介；关掉后显示 README 摘录的翻译
    summaryProvider: ''   # 旧配置方式：固定简介模型服务；界面里选过模型后会被覆盖
    summaryModel: ''      # 旧配置方式：固定简介模型；需与 summaryProvider 同时填写
    summaryConcurrency: 6 # 同时进行的模型调用数，1..8
    summaryTimeoutMs: 60000
    summaryMaxTokens: 800  # 单次简介生成的输出上限，256..1600
    summaryInputChars: 3000 # 发给模型的 README 摘录长度，1000..8000
    enrichDeadlineMs: 8000 # 每个榜单简介生成的软截止毫秒数，1000..120000
    readmeTimeoutMs: 12000 # 单个仓库 README 抓取的总时限，2000..30000
    dataDir: ''           # 缓存与收藏的存放目录
    token: ''             # 不想在界面里填 token 时可在这里写死
```

简介模型的优先级：在 GitHub 账户弹窗里保存的选择 > 这里的 `summaryProvider` + `summaryModel`（两者都填写）> DSH 当前默认模型。在弹窗里选择 **跟随当前默认模型** 后，即使这里写了固定配置，也会显式跟随 DSH 的当前默认模型；已有简介缓存不会因为换模型而重写。

**Think level** 单独保存在 `state.json` 的 `summaryThinkLevel` 中，只影响简介生成：点击档位后下一次模型调用就会使用该 `reasoningEffort`；未选择时或档位不被当前模型支持时，使用该模型声明的最低档（与之前的行为一致）。

Think level 的选项完全来自模型元数据里的 `reasoning.efforts`：每个 effort 的 `id` 就是保存和发送的值，界面直接显示模型目录返回的英文 `name`（没有 `name` 时才回退到原始 id），不做中文映射。因此 `off`、`low`、`medium`、`high`、`xhigh`、`max` 等不同命名都能正常显示和生效，不需要逐个匹配。**`Off` 是否出现也取决于模型声明**：如果列表里最低只有 `Low`，说明该模型没有声明 `off` 档位。使用 pi-ai 自定义 provider 时，可以在该模型的 `reasoningEfforts` 下增加一个不写值的 `off:`（交由 pi-ai 按协议关闭推理），DSH 的模型目录和这里的 Think level 就会自动出现 `Off`。

没有在界面里连接账号时，环境变量 `GITHUB_TOKEN` / `GH_TOKEN` 也会被使用。

## 数据与隐私

- 榜单缓存、简介缓存、「我的收藏」、账号信息、简介模型选择与 Think level 都只存在本机 profile 的
  `plugin-data/github-trending-masonry/` 目录里。
- GitHub token 保存在 DSH 的凭据服务中；凭据服务不可用时，退回本机上一个只有当前用户能读的 JSON 文件。除了 GitHub 本身，插件不会把 token 发往任何地方。
- 项目简介由 DSH 自身的模型服务生成，不需要你另外准备 API Key。

## 几点说明

- 每个榜单首次加载时会让模型写简介，会产生少量 token 消耗（一个榜单 11–25 次，只在遇到新项目时发生）；结果会被缓存。可以在设置里用 `summaries: false` 完全关掉。
- 插件只记录它自己发出的加星操作。你以前在 GitHub 上加过星的仓库，卡片上会显示为未加星，点一下即恢复；重复加星不会出错。
- 如果 GitHub 改动了 Trending 页面的结构，面板会继续显示上一次缓存的榜单，待适配后自动恢复。

## 联系支持

本插件的公开支持邮箱：**wzvxio@gmail.com**（与 [作者 GitHub 主页](https://github.com/wzvx) 上展示的是同一个）。
不方便在 issue 里写的事情可以直接发邮件：榜单打不开但复现内容涉及隐私、关于 token 存取的疑问、想私下提供的日志。

Bug 和功能请求请提 [issue](https://github.com/wzvx/dsh-github-trending-masonry/issues)——那是修复能排进版本的最快路径。

---

Trending 数据的抓取思路参考了 MIT 协议的 `@royalsan/dsh-github-trending` 插件；本插件为独立实现，界面、数据模型与缓存方式均为自己的方案。
