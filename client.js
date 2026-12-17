// dsh-github-trending-masonry — Web (client) half.
/**
 * GitHub Trending in a flat masonry panel.
 *
 * Registers a sidebar entry plus its main keyed panel. The panel fetches the
 * host half's /feed endpoint (daily/weekly/monthly), renders every repository
 * as a minimal card in a multi-column waterfall, keeps a localStorage snapshot
 * per period for instant reopen, and lets the user star repositories either on
 * the connected GitHub account or in a local-only collection.
 */

// Register unconditionally. The client module loader invalidates this factory
// when the plugin is disabled, and re-executes the bundle when it is enabled
// again or rebuilt by HMR; a permanent window guard would suppress that second
// registration and leave the plugin (and its sidebar entry) missing. Replaying
// the same bundle URL is already prevented by the loader's executedBundleUrls
// bookkeeping, so no guard is needed here.
window.__ModuleLoader__.load({
  id: 'dsh-github-trending-masonry',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const useState = React.useState
    const useEffect = React.useEffect
    const useMemo = React.useMemo
    const useRef = React.useRef
    const useCallback = React.useCallback
    const useLayoutEffect = React.useLayoutEffect || React.useEffect

    const NS = 'dsh-github-trending-masonry'
    const BASE = '/dsh-github-trending-masonry'
    const PREFS_KEY = NS + ':prefs'
    const SNAPSHOT_PREFIX = NS + ':snapshot:'
    const PERIODS = ['daily', 'weekly', 'monthly']
    const TABS = ['trending', 'collection']
    const STYLES = ['flat', 'elevated']
    const MAX_STACK = 5
    const MAX_FEATURES = 4
    const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=public_repo&description=DSH%20Trending%20Masonry'
    // Author / feedback links shown at the foot of the panel.
    const REPO_URL = 'https://github.com/wzvx/dsh-github-trending-masonry'
    const ISSUES_URL = REPO_URL + '/issues'
    const AUTHOR_NAME = 'wzvx'
    const AUTHOR_URL = 'https://github.com/' + AUTHOR_NAME
    // Public support address (also shown on the author's GitHub profile).
    const SUPPORT_EMAIL = 'wzvxio@gmail.com'
    const SUPPORT_URL = 'mailto:' + SUPPORT_EMAIL

    /** Filled in apply(); the slot components are rendered by the shell, not by us. */
    let LOCALE = null

    const ZH = {
      'nav.title': 'GitHub Trending',
      'title': 'GitHub Trending',
      'subtitle': '日榜 / 周榜 / 月榜 · 扁平卡片瀑布流，点击星标即可收藏',
      'refresh': '刷新',
      'refreshing': '刷新中',
      'enriching': '简介生成中',
      'tab.label': '视图',
      'tab.trending': '趋势',
      'tab.collection': '我的收藏',
      'style.label': '界面风格',
      'style.flat': '扁平',
      'style.elevated': '悬浮',
      'style.flat.hint': '扁平风格：细描边卡片，无阴影',
      'style.elevated.hint': 'Material Elevation：卡片带阴影，悬浮于背景之上',
      'period.label': '榜单周期',
      'period.daily': '日榜',
      'period.weekly': '周榜',
      'period.monthly': '月榜',
      'meta.daily': '今日',
      'meta.weekly': '本周',
      'meta.monthly': '本月',
      'filter.all': '全部',
      'filter.category': '分类',
      'updated': '更新于',
      'cache.cached': '缓存',
      'cache.live': '实时',
      'loading': '正在加载 GitHub 趋势…',
      'error.title': '加载失败',
      'error.retry': '重试',
      'empty.feed': '这个榜单暂时没有可展示的仓库',
      'empty.collection.title': '还没有收藏',
      'empty.collection.hint': '在趋势卡片上点击星标即可收藏。未连接 GitHub 账户时，收藏只保存在本机清单中。',
      'card.star.add': '收藏',
      'card.star.remove': '取消收藏',
      'card.stack': '技术栈',
      'card.features': '主要功能',
      'star.failed': '收藏操作失败',
      'mode.github': 'GitHub',
      'mode.local': '本地',
      'account.connect': '连接 GitHub',
      'account.connected': '已连接 GitHub 账户',
      'account.dialogTitle': 'GitHub 账户',
      'account.dialogHint': '连接 GitHub 账户是可选的。不连接时，星标只写入本机清单；连接后，星标会同时写入你的 GitHub 账户。',
      'account.current': '当前账户',
      'account.tokenLabel': 'Personal Access Token',
      'account.tokenPlaceholder': 'ghp_…',
      'account.tokenHint': '需要一个具有 public_repo 权限的 Token。',
      'account.createToken': '创建 Token',
      'account.save': '保存并验证',
      'account.saving': '验证中…',
      'account.cancel': '取消',
      'account.close': '关闭',
      'account.disconnect': '断开连接 GitHub 账户',
      'account.disconnectHint': '断开不会取消 GitHub 上已有的星标，本地清单中的收藏仍会保留。',
      'account.disconnecting': '断开中…',
      'account.saveFailed': 'GitHub 账户保存失败',
      'account.disconnectFailed': '断开连接失败',
      'model.section': '简介生成模型',
      'model.loading': '正在读取模型列表…',
      'model.loadFailed': '模型列表加载失败',
      'model.saveFailed': '模型选择保存失败',
      'model.retry': '重试',
      'model.followDefault': '跟随当前默认模型',
      'model.currentDefault': '当前默认',
      'model.sourceDefault': '跟随当前默认',
      'model.sourceSelected': '自定义模型',
      'model.sourceConfig': '由配置指定',
      'model.sourceNone': '未选择模型',
      'model.noDefault': '未找到当前默认模型',
      'model.noModels': '没有读到可选模型',
      'model.reasoning': '推理',
      'model.nonReasoning': '非推理',
      'model.saving': '正在保存…',
      'model.menuAria': '可选模型列表',
      'think.label': 'Think level',
      'think.unavailable': '当前模型没有可选的 Think level。',
      'think.saveFailed': 'Think level 保存失败',
      'state.failed': '账户状态加载失败',
      'notice.dismiss': '关闭提示',
      'feedback': '反馈问题',
      'support': '联系支持',
      'developedBy': 'Developed by',
    }

    const EN = {
      'nav.title': 'GitHub Trending',
      'title': 'GitHub Trending',
      'subtitle': 'Daily / weekly / monthly boards as flat masonry cards with one-click starring',
      'refresh': 'Refresh',
      'refreshing': 'Refreshing',
      'enriching': 'Writing summaries',
      'tab.label': 'Views',
      'tab.trending': 'Trending',
      'tab.collection': 'Saved',
      'style.label': 'UI style',
      'style.flat': 'Flat',
      'style.elevated': 'Elevated',
      'style.flat.hint': 'Flat style: hairline card borders, no shadows',
      'style.elevated.hint': 'Material elevation: cards float above the surface with layered shadows',
      'period.label': 'Period',
      'period.daily': 'Today',
      'period.weekly': 'This week',
      'period.monthly': 'This month',
      'meta.daily': 'today',
      'meta.weekly': 'this week',
      'meta.monthly': 'this month',
      'filter.all': 'All',
      'filter.category': 'Categories',
      'updated': 'Updated',
      'cache.cached': 'cached',
      'cache.live': 'live',
      'loading': 'Loading GitHub Trending…',
      'error.title': 'Failed to load',
      'error.retry': 'Retry',
      'empty.feed': 'No repositories on this board right now',
      'empty.collection.title': 'Nothing saved yet',
      'empty.collection.hint': 'Click the star on any trending card to save it here. Without a connected GitHub account, saved stars stay in a local list on this machine.',
      'card.star.add': 'Save',
      'card.star.remove': 'Remove from saved',
      'card.stack': 'Tech stack',
      'card.features': 'Key features',
      'star.failed': 'The star action failed',
      'mode.github': 'GitHub',
      'mode.local': 'Local',
      'account.connect': 'Connect GitHub',
      'account.connected': 'GitHub account connected',
      'account.dialogTitle': 'GitHub account',
      'account.dialogHint': 'Connecting a GitHub account is optional. Without it, stars go to a local list on this machine; with it, stars are also applied to your GitHub account.',
      'account.current': 'Signed in as',
      'account.tokenLabel': 'Personal access token',
      'account.tokenPlaceholder': 'ghp_…',
      'account.tokenHint': 'Needs a token with the public_repo scope.',
      'account.createToken': 'Create a token',
      'account.save': 'Save & verify',
      'account.saving': 'Verifying…',
      'account.cancel': 'Cancel',
      'account.close': 'Close',
      'account.disconnect': 'Disconnect GitHub account',
      'account.disconnectHint': 'Disconnecting does not unstar anything on GitHub; locally saved stars are kept.',
      'account.disconnecting': 'Disconnecting…',
      'account.saveFailed': 'Failed to save the GitHub account',
      'account.disconnectFailed': 'Failed to disconnect',
      'model.section': 'Summary model',
      'model.loading': 'Loading models…',
      'model.loadFailed': 'Failed to load the model list',
      'model.saveFailed': 'Failed to save the model choice',
      'model.retry': 'Retry',
      'model.followDefault': 'Follow current default model',
      'model.currentDefault': 'Current default',
      'model.sourceDefault': 'Following the current default',
      'model.sourceSelected': 'Custom model',
      'model.sourceConfig': 'Set by config',
      'model.sourceNone': 'No model selected',
      'model.noDefault': 'No current default model found',
      'model.noModels': 'No selectable models were found',
      'model.reasoning': 'Reasoning',
      'model.nonReasoning': 'Non-reasoning',
      'model.saving': 'Saving…',
      'model.menuAria': 'Available models',
      'think.label': 'Think level',
      'think.unavailable': 'This model exposes no Think level options.',
      'think.saveFailed': 'Failed to save the Think level',
      'state.failed': 'Failed to load the account state',
      'notice.dismiss': 'Dismiss',
      'feedback': 'Feedback',
      'support': 'Support',
      'developedBy': 'Developed by',
    }

    /* ------------------------------------------------------------------ */
    /* Tiny helpers                                                        */
    /* ------------------------------------------------------------------ */

    function text(value) {
      if (value === null || value === undefined) return ''
      return typeof value === 'string' ? value : String(value)
    }

    function isObject(value) {
      return !!value && typeof value === 'object'
    }

    function normalizeModelRoute(value) {
      if (!isObject(value)) return null
      const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
      const model = typeof value.model === 'string' ? value.model.trim() : ''
      return provider && model ? { provider: provider, model: model } : null
    }

    function normalizeModelSettings(data) {
      const raw = isObject(data) ? data : {}
      const groups = []
      if (Array.isArray(raw.groups)) {
        for (const group of raw.groups) {
          if (!isObject(group) || typeof group.id !== 'string' || !group.id) continue
          const models = []
          if (Array.isArray(group.models)) {
            for (const model of group.models) {
              if (!isObject(model) || typeof model.id !== 'string' || !model.id) continue
              const rawReasoning = isObject(model.reasoning) ? model.reasoning : null
              const efforts = []
              if (rawReasoning && Array.isArray(rawReasoning.efforts)) {
                for (const effort of rawReasoning.efforts) {
                  if (!isObject(effort) || typeof effort.id !== 'string' || !effort.id) continue
                  efforts.push({
                    id: effort.id,
                    name: text(effort.name).trim() || effort.id,
                    description: text(effort.description).trim(),
                  })
                }
              }
              models.push({
                id: model.id,
                name: text(model.name).trim() || model.id,
                description: text(model.description).trim(),
                badge: text(model.badge).trim(),
                reasoning: efforts.length > 0 || !!rawReasoning,
                reasoningKnown: model.reasoningKnown === true,
                efforts: efforts,
              })
            }
          }
          groups.push({ id: group.id, name: text(group.name).trim() || group.id, models: models })
        }
      }
      return {
        source: text(raw.source).trim() || 'none',
        route: normalizeModelRoute(raw.route),
        selected: normalizeModelRoute(raw.selected),
        defaultRoute: normalizeModelRoute(raw.default),
        thinkLevel: typeof raw.thinkLevel === 'string' && raw.thinkLevel.trim() ? raw.thinkLevel.trim() : null,
        groups: groups,
      }
    }

    function findModelInfo(settings, route) {
      if (!isObject(settings) || !route) return null
      for (const group of settings.groups || []) {
        if (group.id !== route.provider) continue
        for (const model of group.models || []) {
          if (model.id === route.model) {
            return { providerName: group.name, modelName: model.name, model: model }
          }
        }
      }
      return null
    }

    function findModelMeta(settings, route) {
      const info = findModelInfo(settings, route)
      return info ? { providerName: info.providerName, modelName: info.modelName } : null
    }

    function thinkLabel(effort) {
      if (!isObject(effort)) return ''
      // Show the catalog's English effort name verbatim; never localize it.
      return text(effort.name).trim() || text(effort.id).trim()
    }

    function modelRouteLabel(settings, route) {
      const normalized = normalizeModelRoute(route)
      if (!normalized) return ''
      const meta = findModelMeta(settings, normalized)
      const modelName = meta && meta.modelName ? meta.modelName : normalized.model
      const providerName = meta && meta.providerName ? meta.providerName : normalized.provider
      return providerName && providerName !== modelName ? providerName + ' / ' + modelName : modelName
    }

    function fullNameOf(repo) {
      if (!isObject(repo)) return ''
      const full = text(repo.fullName).trim()
      if (full) return full
      const owner = text(repo.owner).trim()
      const name = text(repo.name).trim()
      return owner && name ? owner + '/' + name : ''
    }

    function repoUrl(repo) {
      if (!isObject(repo)) return ''
      const url = text(repo.url).trim()
      if (url) return url
      const full = fullNameOf(repo)
      return full ? 'https://github.com/' + full : ''
    }

    /** Owner avatar straight from GitHub so every card carries a recognisable image. */
    function degradeImage(event) {
      // 镜像图挂了退回原远程 URL，再挂就隐藏——缓存刷新不再重新下载图片
      const node = event.currentTarget
      const remote = node.getAttribute('data-remote')
      if (remote && node.src !== remote) {
        node.removeAttribute('data-remote')
        node.src = remote
        return
      }
      node.style.display = 'none'
    }

    function avatarUrl(owner) {
      const login = text(owner).trim()
      if (!login) return ''
      return 'https://github.com/' + encodeURIComponent(login) + '.png?size=96'
    }

    /** Compact star gain: plain under 10k, k/M with one decimal above. */
    function compact(value) {
      const number = Number(value) || 0
      const absolute = Math.abs(number)
      if (absolute >= 1000000) return (number / 1000000).toFixed(1) + 'M'
      if (absolute >= 10000) return (number / 1000).toFixed(1) + 'k'
      return new Intl.NumberFormat('en-US').format(Math.round(number))
    }

    function toDate(value) {
      if (value === null || value === undefined || value === '') return null
      const date = typeof value === 'number' ? new Date(value) : new Date(Date.parse(String(value)))
      return Number.isFinite(date.getTime()) ? date : null
    }

    /** HH:MM in the browser's wall-clock time zone. */
    function localTime(value) {
      const date = toDate(value)
      if (!date) return ''
      const pad = function (part) {
        return String(part).padStart(2, '0')
      }
      return pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    /** Stack chips: language first when present, de-duplicated, at most MAX_STACK. */
    function stackOf(item) {
      const out = []
      const seen = {}
      function push(value) {
        const label = text(value).trim()
        if (!label) return
        const key = label.toLowerCase()
        if (seen[key]) return
        seen[key] = true
        out.push(label)
      }
      if (!isObject(item)) return out
      push(item.language)
      const stack = Array.isArray(item.stack) ? item.stack : []
      for (let index = 0; index < stack.length; index += 1) push(stack[index])
      return out.slice(0, MAX_STACK)
    }

    /** README-derived intro blocks: the Host sends plain text paragraphs split by "\n\n". */
    function introOf(item) {
      if (!isObject(item) || typeof item.intro !== 'string') return []
      const raw = item.intro.trim()
      if (!raw) return []
      return raw
        .split(/\n\s*\n/)
        .map(function (block) {
          return block.trim()
        })
        .filter(function (block) {
          return block !== ''
        })
    }

    /** Up to MAX_FEATURES short "what it implements" bullets from the Host. */
    function featuresOf(item) {
      if (!isObject(item)) return []
      const source = Array.isArray(item.features) ? item.features : []
      const out = []
      for (let index = 0; index < source.length && out.length < MAX_FEATURES; index += 1) {
        if (typeof source[index] !== 'string') continue
        const label = source[index].trim()
        if (label) out.push(label)
      }
      return out
    }

    /** README header art chosen by the Host, http(s) only; '' when absent. */
    function imageOf(item) {
      if (!isObject(item) || typeof item.image !== 'string') return ''
      const url = item.image.trim()
      if (!url || url.length > 600) return ''
      if (!/^https?:\/\//i.test(url)) return ''
      return url
    }

    function normalizeAccount(value) {
      if (!isObject(value)) return { configured: false, login: null, avatarUrl: null }
      return {
        configured: !!value.configured,
        login: value.login ? text(value.login) : null,
        avatarUrl: value.avatarUrl ? text(value.avatarUrl) : null,
      }
    }

    function toStarList(value) {
      if (!Array.isArray(value)) return []
      return value.filter(function (entry) {
        return isObject(entry)
      })
    }

    function localStarEntry(repo, mode) {
      const source = isObject(repo) ? repo : {}
      return {
        fullName: fullNameOf(source),
        owner: text(source.owner),
        name: text(source.name),
        url: repoUrl(source),
        description: text(source.description),
        intro: typeof source.intro === 'string' ? source.intro : null,
        image: typeof source.image === 'string' ? source.image : null,
        features: Array.isArray(source.features)
          ? source.features.filter(function (entry) {
              return typeof entry === 'string'
            }).slice(0, MAX_FEATURES)
          : [],
        language: text(source.language),
        stack: Array.isArray(source.stack) ? source.stack.slice(0, MAX_STACK) : [],
        category: text(source.category),
        categoryZh: text(source.categoryZh),
        categoryEn: text(source.categoryEn),
        mode: mode === 'github' ? 'github' : 'local',
        starredAt: new Date().toISOString(),
      }
    }

    /* ------------------------------------------------------------------ */
    /* localStorage: prefs + per-period feed snapshots                     */
    /* ------------------------------------------------------------------ */

    function storageGet(key) {
      try {
        if (typeof localStorage === 'undefined') return null
        return localStorage.getItem(key)
      } catch (error) {
        return null
      }
    }

    function storageSet(key, value) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(key, value)
      } catch (error) {
        /* storage may be unavailable or full — caching is optional */
      }
    }

    function readPrefs() {
      const fallback = { since: 'daily', tab: 'trending', style: 'flat' }
      const raw = storageGet(PREFS_KEY)
      if (!raw) return fallback
      try {
        const parsed = JSON.parse(raw)
        if (!isObject(parsed)) return fallback
        return {
          since: PERIODS.indexOf(parsed.since) >= 0 ? parsed.since : fallback.since,
          tab: TABS.indexOf(parsed.tab) >= 0 ? parsed.tab : fallback.tab,
          style: STYLES.indexOf(parsed.style) >= 0 ? parsed.style : fallback.style,
        }
      } catch (error) {
        return fallback
      }
    }

    function writePrefs(prefs) {
      storageSet(PREFS_KEY, JSON.stringify({ since: prefs.since, tab: prefs.tab, style: prefs.style }))
    }

    /** Snapshots are keyed per period and per UI language (the Host translates intros). */
    function snapshotKey(since, lang) {
      return SNAPSHOT_PREFIX + since + ':' + lang
    }

    function readSnapshot(since, lang) {
      const raw = storageGet(snapshotKey(since, lang))
      if (!raw) return null
      try {
        const parsed = JSON.parse(raw)
        if (!isObject(parsed) || !isObject(parsed.data) || !Array.isArray(parsed.data.items)) return null
        return {
          savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : null,
          data: parsed.data,
        }
      } catch (error) {
        return null
      }
    }

    function writeSnapshot(since, lang, data) {
      try {
        storageSet(snapshotKey(since, lang), JSON.stringify({ savedAt: Date.now(), data: data }))
      } catch (error) {
        /* ignore: a snapshot is a nicety, not a requirement */
      }
    }

    /* ------------------------------------------------------------------ */
    /* HTTP                                                                */
    /* ------------------------------------------------------------------ */

    function api(path, options) {
      const init = options || {}
      const headers = { accept: 'application/json' }
      const request = { credentials: 'same-origin', headers: headers }
      if (init.method) request.method = init.method
      if (init.signal) request.signal = init.signal
      if (init.body !== undefined) {
        headers['content-type'] = 'application/json'
        request.body = JSON.stringify(init.body)
      }
      return fetch(BASE + path, request).then(function (response) {
        return response.text().then(function (raw) {
          let body = null
          if (raw) {
            try {
              body = JSON.parse(raw)
            } catch (parseError) {
              body = null
            }
          }
          if (!response.ok) {
            const message = isObject(body) && typeof body.error === 'string' && body.error ? body.error : 'HTTP ' + response.status
            const failure = new Error(message)
            failure.status = response.status
            throw failure
          }
          return isObject(body) ? body : {}
        })
      })
    }

    /* ------------------------------------------------------------------ */
    /* i18n                                                                */
    /* ------------------------------------------------------------------ */

    function activeLocale(locale) {
      try {
        if (locale && typeof locale.getLocale === 'function') {
          const current = locale.getLocale()
          if (current && current.active) return String(current.active)
        }
      } catch (error) {
        /* ignore */
      }
      try {
        if (typeof navigator !== 'undefined' && navigator.language) return String(navigator.language)
      } catch (error) {
        /* ignore */
      }
      return 'zh'
    }

    function isEnglish(locale) {
      return activeLocale(locale).toLowerCase().indexOf('en') === 0
    }

    /** Base UI language code sent to the Host, e.g. zh-CN → zh, en-US → en (zh fallback). */
    function feedLanguage(locale) {
      const base = String(activeLocale(locale)).toLowerCase().split(/[-_]/)[0]
      return base || 'zh'
    }

    function makeT(locale) {
      const table = isEnglish(locale) ? EN : ZH
      return function t(key, params) {
        let value = table[key]
        if (value === undefined) value = ZH[key]
        if (value === undefined) value = key
        if (params) {
          Object.keys(params).forEach(function (name) {
            value = value.split('{' + name + '}').join(String(params[name]))
          })
        }
        return value
      }
    }

    /* ------------------------------------------------------------------ */
    /* Data hooks                                                          */
    /* ------------------------------------------------------------------ */

    /** Initial feed state for a period, seeded from the localStorage snapshot so
     * the very first paint already shows cached cards while the request runs. */
    function feedStateFromSnapshot(since, lang) {
      const snapshot = readSnapshot(since, lang)
      const items = snapshot && isObject(snapshot.data) && Array.isArray(snapshot.data.items) ? snapshot.data.items : []
      return {
        since: since,
        items: items,
        updatedAt: snapshot ? snapshot.savedAt : null,
        cacheState: items.length > 0 ? 'hit' : null,
        loading: true,
        refreshing: false,
        enriching: false,
        error: null,
        warning: null,
      }
    }

    /**
     * Feeds one period in two phases. The Host answers with the list layer
     * immediately (stale data is served while its background refresh runs);
     * this hook then polls only while a list refresh or enrichment job is
     * pending. Model-written intros therefore stream in progressively instead
     * of holding back the whole board.
     */
    function useFeed(since, refreshKey, lang) {
      const [state, setState] = useState(function () {
        return feedStateFromSnapshot(since, lang)
      })

      useEffect(
        function () {
          let alive = true
          let timer = null
          let controller = null
          let lastSnapshotSignature = ''

          function signatureOf(data, items) {
            let signature = String(data.generatedAt || '') + '|' + items.length
            for (let index = 0; index < items.length; index += 1) {
              const item = items[index]
              signature +=
                '|' +
                fullNameOf(item) +
                ':' +
                String(item.intro || '').length +
                ':' +
                (Array.isArray(item.features) ? item.features.length : 0) +
                ':' +
                String(item.image || '').length
            }
            return signature
          }

          function applyPayload(data) {
            if (!alive) return false
            const items = Array.isArray(data.items)
              ? data.items.filter(function (item) {
                  return isObject(item)
                })
              : []
            const enrichState = isObject(data.enrich) && typeof data.enrich.state === 'string' ? data.enrich.state : null
            const refreshing = data.refreshing === true
            const enriching = enrichState === 'pending'
            const signature = signatureOf(data, items)
            if (!refreshing && signature !== lastSnapshotSignature) {
              lastSnapshotSignature = signature
              writeSnapshot(since, lang, {
                since: data.since || since,
                generatedAt: data.generatedAt || null,
                cache: data.cache || null,
                items: items,
              })
            }
            setState({
              since: since,
              items: items,
              updatedAt: data.generatedAt || Date.now(),
              cacheState: isObject(data.cache) && data.cache.state === 'hit' ? 'hit' : 'miss',
              loading: refreshing,
              refreshing: refreshing,
              enriching: enriching,
              error: null,
              warning: typeof data.warning === 'string' && data.warning ? data.warning : null,
            })
            return refreshing || enriching
          }

          function request(force) {
            if (!alive) return
            controller = new AbortController()
            const query = new URLSearchParams()
            query.set('since', since)
            if (lang) query.set('lang', lang)
            if (force) query.set('refresh', '1')
            api('/feed?' + query.toString(), { signal: controller.signal }).then(
              function (data) {
                if (!alive) return
                if (applyPayload(data)) {
                  timer = setTimeout(function () {
                    request(false)
                  }, 800)
                }
              },
              function (error) {
                if (!alive) return
                if (error && error.name === 'AbortError') return
                setState(function (previous) {
                  if (previous.since !== since) return previous
                  return {
                    since: previous.since,
                    items: previous.items,
                    updatedAt: previous.updatedAt,
                    cacheState: previous.cacheState,
                    loading: false,
                    refreshing: false,
                    enriching: false,
                    error: (error && error.message) || String(error),
                    warning: previous.warning,
                  }
                })
              },
            )
          }

          setState(function (previous) {
            const snapshot = readSnapshot(since, lang)
            const snapshotItems = snapshot && isObject(snapshot.data) && Array.isArray(snapshot.data.items) ? snapshot.data.items : []
            const keepItems = previous.since === since && previous.items.length > 0
            return {
              since: since,
              items: keepItems ? previous.items : snapshotItems,
              updatedAt: keepItems ? previous.updatedAt : snapshot ? snapshot.savedAt : null,
              cacheState: keepItems ? previous.cacheState : snapshotItems.length > 0 ? 'hit' : null,
              loading: true,
              refreshing: false,
              enriching: false,
              error: null,
              warning: null,
            }
          })

          request(refreshKey > 0)

          return function () {
            alive = false
            if (timer) clearTimeout(timer)
            if (controller) controller.abort()
          }
        },
        [since, refreshKey, lang],
      )

      return state
    }

    /** Column count from the masonry container width. */
    function useColumns() {
      const ref = useRef(null)
      const [columns, setColumns] = useState(1)

      useEffect(function () {
        const node = ref.current
        if (!node) return undefined
        function measure() {
          const width = node.clientWidth || 0
          const next = width >= 1280 ? 4 : width >= 980 ? 3 : width >= 660 ? 2 : 1
          setColumns(function (previous) {
            return previous === next ? previous : next
          })
        }
        measure()
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(measure)
          observer.observe(node)
          return function () {
            observer.disconnect()
          }
        }
        window.addEventListener('resize', measure)
        return function () {
          window.removeEventListener('resize', measure)
        }
      }, [])

      return [ref, columns]
    }

    /* ------------------------------------------------------------------ */
    /* Theme tone                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * 'dark' | 'light' from the resolved --dsw-alias-bg-base token. The
     * elevated variant carries depth differently per tone (shadows in light,
     * surface lightness steps in dark), and the host can flip the theme live,
     * so the tone is probed on mount and re-probed on html/body attribute
     * mutations. Unparseable tokens fall back to 'light'.
     */
    function probeTone() {
      try {
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;background-color:var(--dsw-alias-bg-base)'
        document.body.appendChild(probe)
        const parsed = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).backgroundColor)
        document.body.removeChild(probe)
        if (!parsed) return 'light'
        const luminance = 0.2126 * Number(parsed[1]) + 0.7152 * Number(parsed[2]) + 0.0722 * Number(parsed[3])
        return luminance < 140 ? 'dark' : 'light'
      } catch (error) {
        return 'light'
      }
    }

    function useTone() {
      const [tone, setTone] = useState(probeTone)
      useLayoutEffect(function () {
        setTone(probeTone())
        function recheck() {
          setTone(probeTone())
        }
        const observer = new MutationObserver(recheck)
        const options = { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] }
        observer.observe(document.documentElement, options)
        observer.observe(document.body, options)
        return function () {
          observer.disconnect()
        }
      }, [])
      return tone
    }

    /* ------------------------------------------------------------------ */
    /* Icons                                                               */
    /* ------------------------------------------------------------------ */

    /** Monochrome 18×18 rail icon: a trending arrow. */
    function NavIcon() {
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } },
        h(
          'svg',
          { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
          h('path', {
            d: 'M3 17.5 8.5 12l4 3.5L21 6.5',
            stroke: 'currentColor',
            strokeWidth: 1.8,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
          h('path', {
            d: 'M15.5 6.5H21V12',
            stroke: 'currentColor',
            strokeWidth: 1.8,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
        ),
      )
    }

    function StarIcon(props) {
      const filled = !!(props && props.filled)
      const size = (props && props.size) || 14
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: filled ? 'currentColor' : 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M12 3.6l2.6 5.3 5.9.85-4.25 4.15 1 5.9L12 17.05 6.75 19.8l1-5.9L3.5 9.75l5.9-.85z',
          stroke: 'currentColor',
          strokeWidth: filled ? 1 : 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    /** Small speech-bubble icon matching the footer's "feedback" link. */
    function FeedbackIcon(props) {
      // The bubble path only spans ~x 2.9–13.2 / y 3.5–13.2, so the viewBox is
      // cropped to 0 0 16 16 (not 24) to make the glyph fill the box and read at
      // a normal size next to the 12px footer text.
      const size = (props && props.size) || 14
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', {
          d: 'M13.2 8c0 2.5-2.3 4.5-5.2 4.5-.7 0-1.3-.1-1.9-.3l-2.9 1 .9-2.4c-.7-.7-1.2-1.7-1.2-2.8 0-2.5 2.3-4.5 5.1-4.5s5.2 2 5.2 4.5Z',
        }),
      )
    }

    /** Small envelope icon matching the footer's "support" link. */
    function MailIcon(props) {
      const size = (props && props.size) || 14
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('rect', { x: 1.6, y: 3.4, width: 12.8, height: 9.2, rx: 1.8 }),
        h('path', { d: 'M2.4 4.8 8 8.9l5.6-4.1' }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Small presentational pieces                                        */
    /* ------------------------------------------------------------------ */

    function Avatar(props) {
      const owner = text(props.owner).trim()
      const source = text(props.src).trim()
      const remote = source || avatarUrl(owner)
      // 头像走本地镜像（github.com/<login>.png 重定向到 avatars.githubusercontent.com，直连不稳定）
      const url = remote && owner && !source ? BASE + '/image?avatar=' + encodeURIComponent(owner) : remote
      const className = props.size === 'lg' ? 'gtm-avatar-lg' : props.size === 'sm' ? 'gtm-avatar-sm' : 'gtm-avatar'
      return h(
        'span',
        { className: className, title: owner || undefined },
        owner ? owner.charAt(0).toUpperCase() : '?',
        url
          ? h('img', {
              src: url,
              'data-remote': remote || undefined,
              alt: owner,
              loading: 'lazy',
              onError: degradeImage,
            })
          : null,
      )
    }

    function StarButton(props) {
      const t = props.t
      const starred = !!props.starred
      const busy = !!props.busy
      const label = t(starred ? 'card.star.remove' : 'card.star.add')
      return h(
        'button',
        {
          type: 'button',
          className: 'gtm-star',
          'data-starred': starred ? '1' : '0',
          disabled: busy,
          'aria-pressed': starred ? 'true' : 'false',
          'aria-label': label,
          title: label,
          onClick: function (event) {
            event.preventDefault()
            event.stopPropagation()
            if (props.onClick) props.onClick()
          },
        },
        h(StarIcon, { filled: starred, size: 14 }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Cards                                                               */
    /* ------------------------------------------------------------------ */

    function RepoCard(props) {
      const item = isObject(props.item) ? props.item : {}
      const t = props.t
      const collection = props.mode === 'collection'
      const fullName = fullNameOf(item)
      const platform = text(item.owner).trim() || (fullName.indexOf('/') >= 0 ? fullName.split('/')[0] : '')
      const repoName = text(item.name).trim() || (fullName.indexOf('/') >= 0 ? fullName.split('/').slice(1).join('/') : '')
      const url = repoUrl(item)
      const description = text(item.description).trim()
      const intro = introOf(item)
      const features = featuresOf(item)
      const cardImage = imageOf(item)
      const stack = stackOf(item)
      const rank = Number(item.rank) || Number(props.index) + 1
      const gain = Number(item.delta) || 0
      const starred = !!props.starred
      const children = []

      children.push(
        h(
          'div',
          { className: 'gtm-card-head', key: 'head' },
          collection
            ? null
            : h('span', { className: 'gtm-rank', 'data-top': rank <= 3 ? '1' : '0' }, '#' + String(rank)),
          h(Avatar, { owner: platform }),
          h(
            'div',
            { className: 'gtm-title' },
            platform ? h('span', { className: 'gtm-owner', title: platform }, platform) : null,
            platform ? h('span', { className: 'gtm-slash' }, '/') : null,
            url
              ? h('a', { className: 'gtm-name', href: url, target: '_blank', rel: 'noreferrer', title: fullName || repoName || url }, repoName || fullName)
              : h('span', { className: 'gtm-name' }, repoName || fullName || '—'),
          ),
          h(StarButton, {
            t: t,
            starred: starred,
            busy: props.busy,
            onClick: function () {
              if (props.onToggle) props.onToggle(item)
            },
          }),
        ),
      )

      if (collection) {
        children.push(
          h('div', { className: 'gtm-meta', key: 'meta' }, h('span', { className: 'gtm-badge' }, t(item.mode === 'github' ? 'mode.github' : 'mode.local'))),
        )
      } else {
        children.push(
          h(
            'div',
            { className: 'gtm-meta', key: 'meta' },
            h('span', { className: 'gtm-gain' }, '+' + compact(gain)),
            h('span', null, '·'),
            h('span', null, t('meta.' + (PERIODS.indexOf(props.since) >= 0 ? props.since : 'daily'))),
          ),
        )
      }

      if (cardImage) {
        // Header art from the project README — served from the local mirror so a
        // cache refresh reuses the file on disk instead of re-downloading it.
        children.push(
          h('img', {
            className: 'gtm-card-img',
            key: 'image',
            src: fullName ? BASE + '/image?repo=' + encodeURIComponent(fullName) : cardImage,
            'data-remote': cardImage,
            alt: '',
            loading: 'lazy',
            decoding: 'async',
            referrerPolicy: 'no-referrer',
            onError: degradeImage,
          }),
        )
      }

      if (intro.length > 0) {
        // Long intro: one paragraph per block, never clamped (the masonry absorbs height).
        children.push(
          h(
            'div',
            { className: 'gtm-intro', key: 'intro' },
            intro.map(function (paragraph, index) {
              return h('p', { className: 'gtm-intro-p', key: 'intro-' + index }, paragraph)
            }),
          ),
        )
      } else {
        children.push(h('p', { className: 'gtm-desc', key: 'desc', title: description || undefined }, description || '—'))
      }

      if (features.length > 0) {
        // Hairline separator: the intro reads as one block, the feature list as another.
        children.push(h('div', { className: 'gtm-divider', key: 'divider', 'aria-hidden': 'true' }))
        children.push(
          h(
            'div',
            { className: 'gtm-features', key: 'features' },
            h('span', { className: 'gtm-features-label' }, t('card.features')),
            h(
              'ul',
              { className: 'gtm-features-list' },
              features.map(function (feature, index) {
                return h('li', { className: 'gtm-feature', key: 'feature-' + index, title: feature }, feature)
              }),
            ),
          ),
        )
      }

      if (stack.length > 0) {
        children.push(
          h(
            'div',
            { className: 'gtm-stack', key: 'stack', 'aria-label': t('card.stack') },
            stack.map(function (label) {
              return h('span', { className: 'gtm-tag', key: label, title: label }, label)
            }),
          ),
        )
      }

      return h('article', { className: 'gtm-card' }, children)
    }

    const SKELETON_ITEMS = [118, 152, 104, 136, 164, 112, 144, 124].map(function (height) {
      return { height: height }
    })

    function renderSkeleton(item, index) {
      const height = item && item.height ? item.height : 128
      return h(
        'div',
        { className: 'gtm-skel', key: 'skeleton-' + index, style: { minHeight: height } },
        h('div', { className: 'gtm-skel-bar', style: { width: '56%' } }),
        h('div', { className: 'gtm-skel-bar' }),
        h('div', { className: 'gtm-skel-bar', style: { width: '84%' } }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Waterfall                                                           */
    /* ------------------------------------------------------------------ */

    /** Stable cache key for a card: repo full name, falling back to position. */
    function masonryKeyOf(item, index) {
      const full = fullNameOf(item)
      return full || 'pos-' + index
    }

    /** Placement fingerprint of a bucketing: same signature = same layout. */
    function masonrySignature(buckets) {
      let out = ''
      for (let c = 0; c < buckets.length; c += 1) {
        for (let k = 0; k < buckets[c].length; k += 1) out += buckets[c][k].index + '.'
        out += '|'
      }
      return out
    }

    function masonryHeightsKnown(heights, items) {
      for (let index = 0; index < items.length; index += 1) {
        if (typeof heights[masonryKeyOf(items[index], index)] !== 'number') return false
      }
      return true
    }

    /**
     * Distribute items into columns. Without heights, round-robin keeps rank
     * order reading left-to-right. With heights, each item joins the shortest
     * column so the columns finish level; ties prefer the left column.
     */
    function packMasonry(items, columns, heights) {
      const out = []
      for (let index = 0; index < columns; index += 1) out.push([])
      if (!heights) {
        for (let index = 0; index < items.length; index += 1) {
          out[index % columns].push({ item: items[index], index: index })
        }
        return out
      }
      const columnHeights = []
      for (let index = 0; index < columns; index += 1) columnHeights.push(0)
      for (let index = 0; index < items.length; index += 1) {
        let best = 0
        for (let other = 1; other < columns; other += 1) {
          if (columnHeights[other] < columnHeights[best] - 0.5) best = other
        }
        out[best].push({ item: items[index], index: index })
        columnHeights[best] += heights[masonryKeyOf(items[index], index)]
      }
      return out
    }

    /** Read each rendered card's offsetHeight back into a key -> px map. */
    function measureMasonry(container, buckets) {
      const cols = container.children
      const heights = {}
      for (let c = 0; c < buckets.length; c += 1) {
        const col = cols[c]
        if (!col) return null
        const kids = col.children
        for (let k = 0; k < buckets[c].length; k += 1) {
          const node = kids[k]
          if (!node) return null
          heights[masonryKeyOf(buckets[c][k].item, buckets[c][k].index)] = node.offsetHeight
        }
      }
      return heights
    }

    /**
     * Waterfall with shortest-column packing. Card heights are only knowable
     * after layout (lazy README art, async intros), so the first pass over an
     * unknown feed is round-robin; every card's height is then measured from
     * the DOM, cached per item key and column count, and the feed re-packs
     * once into the shortest columns — synchronously, before paint. Late
     * image loads re-measure, and a rebalance only happens when the packing
     * would actually change, so the layout settles instead of oscillating.
     */
    function Masonry(props) {
      const measured = useColumns()
      const ref = measured[0]
      const columns = measured[1]
      const items = Array.isArray(props.items) ? props.items : []

      const cacheRef = useRef({ columns: 0, heights: {} })
      const [tick, setTick] = useState(0)

      const buckets = useMemo(
        function () {
          const cache = cacheRef.current
          const usable = cache.columns === columns && masonryHeightsKnown(cache.heights, items)
          return packMasonry(items, columns, usable ? cache.heights : null)
        },
        [items, columns, tick],
      )

      useLayoutEffect(
        function () {
          const container = ref.current
          if (!container || items.length === 0) return
          const heights = measureMasonry(container, buckets)
          if (!heights) return
          cacheRef.current = { columns: columns, heights: heights }
          if (masonrySignature(packMasonry(items, columns, heights)) !== masonrySignature(buckets)) {
            setTick(function (value) { return value + 1 })
          }
        },
        [buckets, items, columns],
      )

      useEffect(
        function () {
          const container = ref.current
          if (!container) return undefined
          function remeasure() {
            setTick(function (value) { return value + 1 })
          }
          // load/error do not bubble; capture phase sees them at the images.
          container.addEventListener('load', remeasure, true)
          container.addEventListener('error', remeasure, true)
          return function () {
            container.removeEventListener('load', remeasure, true)
            container.removeEventListener('error', remeasure, true)
          }
        },
        [],
      )

      return h(
        'div',
        { className: 'gtm-masonry', ref: ref },
        buckets.map(function (bucket, columnIndex) {
          return h(
            'div',
            { className: 'gtm-col', key: 'column-' + columnIndex },
            bucket.map(function (cell) {
              return props.renderItem(cell.item, cell.index)
            }),
          )
        }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Toolbar pieces                                                      */
    /* ------------------------------------------------------------------ */

    function PeriodTabs(props) {
      const t = props.t
      return h(
        'div',
        { className: 'gtm-seg', role: 'tablist', 'aria-label': t('period.label') },
        PERIODS.map(function (value) {
          const active = props.value === value
          return h(
            'button',
            {
              key: value,
              type: 'button',
              role: 'tab',
              'data-active': active ? '1' : '0',
              'aria-selected': active ? 'true' : 'false',
              onClick: function () {
                props.onChange(value)
              },
            },
            t('period.' + value),
          )
        }),
      )
    }

    /** Two visual styles: hairline-flat cards or Material elevation shadows. */
    function StyleToggle(props) {
      const t = props.t
      return h(
        'div',
        { className: 'gtm-seg', role: 'group', 'aria-label': t('style.label') },
        STYLES.map(function (value) {
          const active = props.value === value
          return h(
            'button',
            {
              key: value,
              type: 'button',
              'data-active': active ? '1' : '0',
              'aria-pressed': active ? 'true' : 'false',
              title: t('style.' + value + '.hint'),
              onClick: function () {
                props.onChange(value)
              },
            },
            t('style.' + value),
          )
        }),
      )
    }

    function Chips(props) {
      const t = props.t
      const items = [{ key: 'all', label: t('filter.all') }].concat(Array.isArray(props.items) ? props.items : [])
      return h(
        'div',
        { className: 'gtm-chips', role: 'group', 'aria-label': t('filter.category') },
        items.map(function (item) {
          const active = props.active === item.key
          return h(
            'button',
            {
              key: item.key,
              type: 'button',
              className: 'gtm-chip',
              'data-active': active ? '1' : '0',
              'aria-pressed': active ? 'true' : 'false',
              onClick: function () {
                props.onChange(item.key)
              },
            },
            item.label,
          )
        }),
      )
    }

    function AccountChip(props) {
      const t = props.t
      const account = isObject(props.account) ? props.account : {}
      if (account.configured) {
        // The host may know a token but not its login (verification failed); degrade to a label.
        const login = text(account.login).trim()
        return h(
          'button',
          { type: 'button', className: 'gtm-account', onClick: props.onOpen, title: t('account.connected') },
          h(Avatar, { owner: login, src: account.avatarUrl || '', size: 'sm' }),
          h('span', { className: 'gtm-login' }, login ? '@' + login : t('account.connected')),
        )
      }
      return h('button', { type: 'button', className: 'gtm-btn', onClick: props.onOpen }, t('account.connect'))
    }

    /* ------------------------------------------------------------------ */
    /* Account dialog                                                      */
    /* ------------------------------------------------------------------ */

    function AccountDialog(props) {
      const t = props.t
      const open = !!props.open
      const account = isObject(props.account) ? props.account : {}
      const configured = !!account.configured
      const accountLogin = text(account.login).trim()
      const [token, setToken] = useState('')
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const inputRef = useRef(null)
      const closeRef = useRef(null)
      const modelButtonRef = useRef(null)
      const menuRef = useRef(null)
      const [modelData, setModelData] = useState(null)
      const [modelStatus, setModelStatus] = useState('idle')
      const [modelError, setModelError] = useState('')
      const [modelSaving, setModelSaving] = useState(false)
      const [modelReload, setModelReload] = useState(0)
      const [menuOpen, setMenuOpen] = useState(false)
      const [menuStyle, setMenuStyle] = useState(null)

      // Reset the form every time the dialog opens.
      useEffect(
        function () {
          if (!open) return
          setToken('')
          setError('')
          setBusy('')
          setMenuOpen(false)
        },
        [open],
      )

      // Load the current summary model, the DSH default and the live catalog
      // whenever the account dialog opens.
      useEffect(
        function () {
          if (!open) return undefined
          const controller = new AbortController()
          let alive = true
          setModelData(null)
          setModelStatus('loading')
          setModelError('')
          setModelSaving(false)
          setMenuOpen(false)
          api('/settings', { signal: controller.signal }).then(
            function (data) {
              if (!alive) return
              setModelData(normalizeModelSettings(data))
              setModelStatus('ready')
            },
            function (failure) {
              if (!alive) return
              if (failure && failure.name === 'AbortError') return
              setModelStatus('error')
              setModelError((failure && failure.message) || t('model.loadFailed'))
            },
          )
          return function () {
            alive = false
            controller.abort()
          }
        },
        [open, t, modelReload],
      )

      // Close the popover on an outside click or a viewport resize.
      useEffect(
        function () {
          if (!open || !menuOpen) return undefined
          function onPointerDown(event) {
            if (modelButtonRef.current && modelButtonRef.current.contains(event.target)) return
            if (menuRef.current && menuRef.current.contains(event.target)) return
            setMenuOpen(false)
          }
          function onResize() {
            setMenuOpen(false)
          }
          document.addEventListener('mousedown', onPointerDown, true)
          window.addEventListener('resize', onResize)
          return function () {
            document.removeEventListener('mousedown', onPointerDown, true)
            window.removeEventListener('resize', onResize)
          }
        },
        [open, menuOpen],
      )

      // Focus the token input (or the close button when the account is set).
      useEffect(
        function () {
          if (!open) return
          if (!configured) {
            if (inputRef.current) inputRef.current.focus()
          } else if (closeRef.current) {
            closeRef.current.focus()
          }
        },
        [open, configured],
      )

      // Escape closes the dialog.
      useEffect(
        function () {
          if (!open) return undefined
          function onKeyDown(event) {
            if (event.key === 'Escape') {
              event.stopPropagation()
              if (menuOpen) {
                setMenuOpen(false)
                return
              }
              props.onClose()
            }
          }
          document.addEventListener('keydown', onKeyDown)
          return function () {
            document.removeEventListener('keydown', onKeyDown)
          }
        },
        [open, props.onClose, menuOpen],
      )

      function save() {
        const value = token.trim()
        if (!value || busy) return
        setBusy('save')
        setError('')
        api('/account', { method: 'POST', body: { token: value } }).then(
          function (data) {
            setBusy('')
            if (props.onAccount) props.onAccount(data.account, data.stars)
            props.onClose()
          },
          function (failure) {
            setBusy('')
            setError((failure && failure.message) || t('account.saveFailed'))
          },
        )
      }

      function disconnect() {
        if (busy) return
        setBusy('disconnect')
        setError('')
        api('/account', { method: 'DELETE' }).then(
          function (data) {
            setBusy('')
            if (props.onAccount) props.onAccount(data.account, data.stars)
            props.onClose()
          },
          function (failure) {
            setBusy('')
            setError((failure && failure.message) || t('account.disconnectFailed'))
          },
        )
      }

      function openModelMenu() {
        const button = modelButtonRef.current
        if (!button || !modelData || modelSaving || typeof button.getBoundingClientRect !== 'function') return
        const rect = button.getBoundingClientRect()
        const viewportWidth = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1024
        const viewportHeight = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 768
        const width = Math.max(220, Math.min(rect.width, viewportWidth - 24))
        const left = Math.max(12, Math.min(rect.left, viewportWidth - width - 12))
        const spaceBelow = viewportHeight - rect.bottom - 12
        const spaceAbove = rect.top - 12
        const openUp = spaceBelow < 180 && spaceAbove > spaceBelow
        const height = Math.max(120, Math.min(300, openUp ? spaceAbove : spaceBelow))
        const style = {
          left: Math.round(left) + 'px',
          width: Math.round(width) + 'px',
          maxHeight: Math.round(height) + 'px',
        }
        if (openUp) style.bottom = Math.round(viewportHeight - rect.top + 6) + 'px'
        else style.top = Math.round(rect.bottom + 6) + 'px'
        setMenuStyle(style)
        setMenuOpen(true)
      }

      function toggleModelMenu() {
        if (modelSaving) return
        if (menuOpen) {
          setMenuOpen(false)
          return
        }
        openModelMenu()
      }

      function chooseModel(route) {
        if (modelSaving) return
        const normalized = normalizeModelRoute(route)
        const currentSource = modelData ? modelData.source : 'none'
        const currentRoute = modelData ? modelData.route : null
        if (!normalized && currentSource === 'default') {
          setMenuOpen(false)
          return
        }
        if (
          normalized
          && currentSource === 'selected'
          && currentRoute
          && currentRoute.provider === normalized.provider
          && currentRoute.model === normalized.model
        ) {
          setMenuOpen(false)
          return
        }
        setModelSaving(true)
        setModelError('')
        const body = normalized
          ? { provider: normalized.provider, model: normalized.model }
          : { mode: 'default' }
        api('/settings', { method: 'POST', body: body }).then(
          function (data) {
            setModelSaving(false)
            setModelData(normalizeModelSettings(data))
            setModelStatus('ready')
            setMenuOpen(false)
          },
          function (failure) {
            setModelSaving(false)
            setModelError((failure && failure.message) || t('model.saveFailed'))
          },
        )
      }

      function chooseThinkLevel(effortId) {
        if (modelSaving) return
        const id = text(effortId).trim()
        if (!id) return
        if (modelData && modelData.thinkLevel === id) return
        setModelSaving(true)
        setModelError('')
        api('/settings', { method: 'POST', body: { thinkLevel: id } }).then(
          function (data) {
            setModelSaving(false)
            setModelData(normalizeModelSettings(data))
            setModelStatus('ready')
          },
          function (failure) {
            setModelSaving(false)
            setModelError((failure && failure.message) || t('think.saveFailed'))
          },
        )
      }

      if (!open) return null

      const modelSource = modelData ? modelData.source : 'none'
      const modelRoute = modelData ? modelData.route : null
      const modelMeta = findModelMeta(modelData, modelRoute)
      const defaultModelRoute = modelData ? modelData.defaultRoute : null
      const modelProviderName = modelMeta && modelMeta.providerName
        ? modelMeta.providerName
        : modelRoute ? modelRoute.provider : ''
      const modelLoading = modelStatus === 'loading' && !modelData
      const modelTitle = modelRoute
        ? (modelMeta && modelMeta.modelName ? modelMeta.modelName : modelRoute.model)
        : modelLoading
          ? t('model.loading')
          : modelStatus === 'error'
            ? t('model.loadFailed')
            : modelSource === 'default'
              ? t('model.noDefault')
              : t('model.sourceNone')
      const modelSourceLabel = modelSource === 'default'
        ? t('model.sourceDefault')
        : modelSource === 'selected'
          ? t('model.sourceSelected')
          : modelSource === 'config'
            ? t('model.sourceConfig')
            : ''
      const modelSubtitle = modelRoute
        ? modelSourceLabel + (modelProviderName ? ' · ' + modelProviderName : '')
        : ''
      const hasModelOptions = !!modelData && modelData.groups.some(function (group) { return group.models.length > 0 })
      const effectiveModelInfo = findModelInfo(modelData, modelRoute)
      const thinkModel = effectiveModelInfo ? effectiveModelInfo.model : null
      const thinkEfforts = thinkModel && Array.isArray(thinkModel.efforts) ? thinkModel.efforts : []
      const savedThink = modelData ? modelData.thinkLevel : null
      const thinkSelected = thinkEfforts.length > 0
        ? (savedThink && thinkEfforts.some(function (effort) { return effort.id === savedThink }) ? savedThink : thinkEfforts[0].id)
        : null
      const thinkUnavailable = !!(thinkModel && thinkModel.reasoningKnown && thinkEfforts.length === 0)

      const body = []
      body.push(
        h(
          'div',
          { className: 'gtm-dialog-head', key: 'head' },
          h('h2', { className: 'gtm-dialog-title', id: 'gtm-account-title' }, t('account.dialogTitle')),
          h(
            'button',
            {
              key: 'close',
              type: 'button',
              className: 'gtm-close',
              ref: closeRef,
              onClick: props.onClose,
              'aria-label': t('account.close'),
              title: t('account.close'),
            },
            '×',
          ),
        ),
      )

      if (configured) {
        body.push(
          h(
            'div',
            { className: 'gtm-account-box', key: 'box' },
            h(Avatar, { owner: accountLogin, src: account.avatarUrl || '', size: 'lg' }),
            h(
              'div',
              { className: 'gtm-account-name' },
              h('b', { title: accountLogin ? '@' + accountLogin : t('account.connected') }, accountLogin ? '@' + accountLogin : t('account.connected')),
              accountLogin ? h('span', null, t('account.current')) : null,
            ),
          ),
        )
        body.push(h('p', { className: 'gtm-dialog-text', key: 'hint' }, t('account.disconnectHint')))
      } else {
        body.push(h('p', { className: 'gtm-dialog-text', key: 'hint' }, t('account.dialogHint')))
        body.push(
          h(
            'div',
            { className: 'gtm-field', key: 'token' },
            h('label', { className: 'gtm-label', htmlFor: 'gtm-token' }, t('account.tokenLabel')),
            h('input', {
              id: 'gtm-token',
              className: 'gtm-input',
              type: 'password',
              value: token,
              placeholder: t('account.tokenPlaceholder'),
              autoComplete: 'off',
              spellCheck: false,
              onChange: function (event) {
                setToken(event.target.value)
              },
              onKeyDown: function (event) {
                if (event.key === 'Enter') save()
              },
              ref: inputRef,
            }),
            h(
              'p',
              { className: 'gtm-hint' },
              t('account.tokenHint') + ' ',
              h('a', { className: 'gtm-link', href: TOKEN_URL, target: '_blank', rel: 'noreferrer' }, t('account.createToken')),
            ),
          ),
        )
      }

      body.push(h('div', { className: 'gtm-dialog-sep', key: 'model-sep' }))
      body.push(
        h(
          'div',
          { className: 'gtm-field gtm-model-field', key: 'model' },
          h('span', { className: 'gtm-label', id: 'gtm-model-label' }, t('model.section')),
          h(
            'button',
            {
              type: 'button',
              className: 'gtm-model-trigger',
              ref: modelButtonRef,
              'aria-haspopup': 'listbox',
              'aria-expanded': menuOpen ? 'true' : 'false',
              'aria-labelledby': 'gtm-model-label gtm-model-value',
              'aria-busy': modelLoading ? 'true' : undefined,
              disabled: modelLoading || modelSaving || !modelData,
              onClick: toggleModelMenu,
            },
            h(
              'span',
              { className: 'gtm-model-trigger-main' },
              h('span', { className: 'gtm-model-trigger-name', id: 'gtm-model-value' }, modelTitle),
              modelSubtitle ? h('span', { className: 'gtm-model-trigger-sub' }, modelSubtitle) : null,
            ),
            h('span', { className: 'gtm-model-caret', 'aria-hidden': 'true' }, modelSaving ? '…' : '▾'),
          ),
          thinkEfforts.length > 0
            ? h(
                'div',
                { className: 'gtm-think', key: 'think' },
                h(
                  'div',
                  { className: 'gtm-think-head' },
                  h('span', { className: 'gtm-think-label' }, t('think.label')),
                  modelSaving ? h('span', { className: 'gtm-think-note' }, t('model.saving')) : null,
                ),
                h(
                  'div',
                  { className: 'gtm-think-options', role: 'group', 'aria-label': t('think.label') },
                  thinkEfforts.map(function (effort) {
                    const active = thinkSelected === effort.id
                    return h(
                      'button',
                      {
                        type: 'button',
                        key: effort.id,
                        className: 'gtm-think-option',
                        'data-active': active ? '1' : '0',
                        'aria-pressed': active ? 'true' : 'false',
                        disabled: modelSaving,
                        title: effort.description || undefined,
                        onClick: function () {
                          chooseThinkLevel(effort.id)
                        },
                      },
                      thinkLabel(effort),
                    )
                  }),
                ),
              )
            : thinkUnavailable
              ? h('p', { className: 'gtm-hint gtm-think-hint', key: 'think-unavailable' }, t('think.unavailable'))
              : null,
          modelError
            ? h(
                'p',
                { className: 'gtm-dialog-error gtm-model-error', role: 'alert' },
                modelError,
                modelStatus === 'error'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'gtm-model-retry',
                        onClick: function () {
                          setModelReload(modelReload + 1)
                        },
                      },
                      t('model.retry'),
                    )
                  : null,
              )
            : null,
        ),
      )

      if (error) {
        body.push(h('p', { className: 'gtm-dialog-error', key: 'error', role: 'alert' }, error))
      }

      body.push(
        h(
          'div',
          { className: 'gtm-actions', key: 'actions' },
          h('button', { type: 'button', className: 'gtm-btn', onClick: props.onClose }, t('account.cancel')),
          configured
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'gtm-btn',
                  'data-primary': '1',
                  disabled: !!busy,
                  onClick: disconnect,
                },
                busy === 'disconnect' ? t('account.disconnecting') : t('account.disconnect'),
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'gtm-btn',
                  'data-primary': '1',
                  disabled: !!busy || !token.trim(),
                  onClick: save,
                },
                busy === 'save' ? t('account.saving') : t('account.save'),
              ),
        ),
      )

      const menuItems = []
      if (menuOpen && modelData) {
        const isDefaultSource = modelSource === 'default'
        menuItems.push(
          h(
            'button',
            {
              type: 'button',
              key: 'follow-default',
              role: 'option',
              'aria-selected': isDefaultSource ? 'true' : 'false',
              className: 'gtm-model-option' + (isDefaultSource ? ' gtm-model-option-active' : ''),
              disabled: modelSaving,
              onClick: function () {
                chooseModel(null)
              },
            },
            h(
              'span',
              { className: 'gtm-model-option-row' },
              h('span', { className: 'gtm-model-option-name' }, t('model.followDefault')),
              isDefaultSource ? h('span', { className: 'gtm-model-check', 'aria-hidden': 'true' }, '✓') : null,
            ),
            h(
              'span',
              { className: 'gtm-model-option-desc' },
              defaultModelRoute ? modelRouteLabel(modelData, defaultModelRoute) : t('model.noDefault'),
            ),
          ),
        )
        if (!hasModelOptions) {
          menuItems.push(h('div', { className: 'gtm-model-empty', key: 'empty' }, t('model.noModels')))
        } else {
          modelData.groups.forEach(function (group) {
            if (!group.models.length) return
            const rows = group.models.map(function (model) {
              const active = modelSource !== 'default'
                && modelRoute
                && modelRoute.provider === group.id
                && modelRoute.model === model.id
              return h(
                'button',
                {
                  type: 'button',
                  key: group.id + ':' + model.id,
                  role: 'option',
                  'aria-selected': active ? 'true' : 'false',
                  className: 'gtm-model-option' + (active ? ' gtm-model-option-active' : ''),
                  disabled: modelSaving,
                  onClick: function () {
                    chooseModel({ provider: group.id, model: model.id })
                  },
                },
                h(
                  'span',
                  { className: 'gtm-model-option-row' },
                  h('span', { className: 'gtm-model-option-name' }, model.name),
                  model.reasoning
                    ? h('span', { className: 'gtm-model-tag', 'data-kind': 'reasoning' }, t('model.reasoning'))
                    : model.reasoningKnown
                      ? h('span', { className: 'gtm-model-tag' }, t('model.nonReasoning'))
                      : null,
                  model.badge ? h('span', { className: 'gtm-model-tag gtm-model-badge' }, model.badge) : null,
                  active ? h('span', { className: 'gtm-model-check', 'aria-hidden': 'true' }, '✓') : null,
                ),
                model.description
                  ? h('span', { className: 'gtm-model-option-desc' }, model.description)
                  : null,
              )
            })
            menuItems.push(
              h(
                'div',
                { className: 'gtm-model-group', key: 'group-' + group.id },
                h('div', { className: 'gtm-model-group-name' }, group.name),
                rows,
              ),
            )
          })
        }
      }


      return h(
        'div',
        {
          className: 'gtm-backdrop',
          onMouseDown: function (event) {
            if (event.target === event.currentTarget) props.onClose()
          },
        },
        h(
          'div',
          {
            className: 'gtm-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'gtm-account-title',
            onScroll: function () {
              if (menuOpen) setMenuOpen(false)
            },
          },
          body,
        ),
        menuOpen && menuStyle && modelData
          ? h(
              'div',
              {
                className: 'gtm-model-popover',
                key: 'model-popover',
                ref: menuRef,
                style: menuStyle,
                role: 'listbox',
                'aria-label': t('model.menuAria'),
              },
              menuItems,
            )
          : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Styles: flat base + Material elevation variant via [data-style]     */
    /* ------------------------------------------------------------------ */

    const CSS = [
      '.gtm-root{box-sizing:border-box;height:100%;overflow:auto;padding:20px 22px 48px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif}',
      '.gtm-root *{box-sizing:border-box}',
      '.gtm-shell{max-width:1480px;margin:0 auto;display:flex;flex-direction:column;gap:14px}',
      '.gtm-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap}',
      '.gtm-brand{display:flex;align-items:center;gap:10px;min-width:220px}',
      '.gtm-mark{flex:none;width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}',
      '.gtm-h1{margin:0;font-size:17px;font-weight:650;letter-spacing:.2px}',
      '.gtm-sub{margin:1px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
      '.gtm-note{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.gtm-note[data-busy="1"]{color:var(--dsw-alias-brand-primary)}',
      '.gtm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap;text-decoration:none}',
      '.gtm-btn:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}',
      '.gtm-btn:disabled{color:var(--dsw-alias-label-secondary);cursor:not-allowed}',
      '.gtm-btn:disabled:hover{border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}',
      '.gtm-btn[data-primary="1"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}',
      '.gtm-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.gtm-tabs,.gtm-seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1)}',
      '.gtm-tabs button,.gtm-seg button{border:0;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:3px 12px;border-radius:6px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}',
      '.gtm-tabs button:hover,.gtm-seg button:hover{color:var(--dsw-alias-label-primary)}',
      '.gtm-tabs button[data-active="1"],.gtm-seg button[data-active="1"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.gtm-count{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1;font-variant-numeric:tabular-nums}',
      '.gtm-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.gtm-chip{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:2px 10px;font:inherit;font-size:12px;line-height:1.5;cursor:pointer;white-space:nowrap}',
      '.gtm-chip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-chip[data-active="1"]{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-masonry{display:flex;gap:12px;align-items:flex-start}',
      '.gtm-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:12px}',
      '.gtm-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.gtm-card:hover{border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-card-head{display:flex;align-items:center;gap:8px;min-width:0}',
      '.gtm-avatar{position:relative;flex:none;width:26px;height:26px;border-radius:7px;overflow:hidden;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:700;line-height:1;text-transform:uppercase;user-select:none}',
      '.gtm-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-avatar-sm{position:relative;flex:none;width:18px;height:18px;border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:9.5px;font-weight:700;line-height:1;text-transform:uppercase}',
      '.gtm-avatar-sm img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-avatar-lg{position:relative;flex:none;width:32px;height:32px;border-radius:8px;overflow:hidden;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:700;line-height:1;text-transform:uppercase}',
      '.gtm-avatar-lg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-rank{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 5px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums}',
      '.gtm-rank[data-top="1"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}',
      '.gtm-title{flex:1 1 auto;min-width:0;display:flex;align-items:baseline;gap:5px;font-size:12.5px;line-height:1.4;overflow:hidden}',
      '.gtm-owner{flex:0 1 auto;min-width:0;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.gtm-slash{flex:none;color:var(--dsw-alias-label-secondary)}',
      '.gtm-name{flex:1 1 auto;min-width:0;color:var(--dsw-alias-label-primary);font-weight:600;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.gtm-name:hover{color:var(--dsw-alias-brand-primary)}',
      '.gtm-star{flex:none;width:26px;height:26px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.gtm-star:hover{color:var(--dsw-alias-brand-primary)}',
      '.gtm-star[data-starred="1"]{color:var(--dsw-alias-brand-primary)}',
      '.gtm-star:disabled{color:var(--dsw-alias-label-secondary);cursor:not-allowed}',
      '.gtm-star:disabled[data-starred="1"]{color:var(--dsw-alias-brand-primary)}',
      '.gtm-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;line-height:1.4;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.gtm-gain{color:var(--dsw-alias-state-success-primary);font-weight:600}',
      '.gtm-badge{display:inline-flex;align-items:center;height:17px;padding:0 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1}',
      '.gtm-desc{margin:0;font-size:12.5px;line-height:1.55;color:var(--dsw-alias-label-secondary);word-break:break-word}',
      '.gtm-card-img{display:block;width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-intro{display:flex;flex-direction:column;min-width:0}',
      '.gtm-intro-p{margin:0 0 6px;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:pre-line;word-break:break-word}',
      '.gtm-intro-p:last-child{margin-bottom:0}',
      '.gtm-divider{flex:none;height:1px;background:var(--dsw-alias-border-l1);opacity:.9}',
      '.gtm-features{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.gtm-features-label{font-size:10.5px;letter-spacing:.3px;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}',
      '.gtm-features-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px}',
      '.gtm-feature{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);word-break:break-word}',
      '.gtm-stack{display:flex;align-items:center;gap:4px;flex-wrap:wrap}',
      '.gtm-tag{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:1.5}',
      '.gtm-skel{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:12px;display:flex;flex-direction:column;gap:8px;animation:gtm-pulse 1.8s ease-in-out infinite}',
      '.gtm-skel-bar{height:10px;border-radius:4px;background:var(--dsw-alias-bg-layer-2)}',
      '@keyframes gtm-pulse{0%,100%{background:var(--dsw-alias-bg-layer-1)}50%{background:var(--dsw-alias-bg-layer-2)}}',
      '.gtm-empty{border:1px dashed var(--dsw-alias-border-l1);border-radius:10px;padding:34px 20px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12.5px}',
      '.gtm-empty b{font-size:13.5px;color:var(--dsw-alias-label-primary);font-weight:600}',
      '.gtm-error{border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;padding:12px 14px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;align-items:flex-start;gap:8px;font-size:13px}',
      '.gtm-error b{color:var(--dsw-alias-label-primary)}',
      '.gtm-error-msg{color:var(--dsw-alias-label-secondary);font-size:12.5px;word-break:break-word}',
      '.gtm-inline-error{display:flex;align-items:center;gap:8px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;padding:6px 10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary);font-size:12px}',
      '.gtm-inline-warn{display:flex;align-items:center;gap:8px;border:1px solid var(--dsw-alias-state-warn-primary);border-radius:8px;padding:6px 10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-warn-primary);font-size:12px}',
      '.gtm-inline-warn > span{flex:1 1 auto;min-width:0;word-break:break-word}',
      '.gtm-inline-warn > button{flex:none;height:22px;padding:0 8px;border:1px solid var(--dsw-alias-state-warn-primary);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-warn-primary);font:inherit;font-size:11.5px;cursor:pointer}',
      '.gtm-inline-error > span{flex:1 1 auto;min-width:0;word-break:break-word}',
      '.gtm-inline-error > button{flex:none;height:22px;padding:0 8px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary);font:inherit;font-size:11.5px;cursor:pointer}',
      '.gtm-account{display:inline-flex;align-items:center;gap:6px;height:30px;max-width:220px;padding:0 9px 0 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap}',
      '.gtm-account:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}',
      '.gtm-login{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gtm-backdrop{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-base)}',
      '.gtm-dialog{width:min(460px,100%);max-height:calc(100vh - 48px);overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:18px;display:flex;flex-direction:column;gap:12px}',
      '.gtm-dialog-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
      '.gtm-dialog-title{margin:0;font-size:15px;font-weight:650}',
      '.gtm-close{flex:none;width:24px;height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:14px;line-height:1;cursor:pointer}',
      '.gtm-close:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-dialog-text{margin:0;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.gtm-dialog-error{margin:0;padding:7px 10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-state-error-primary);font-size:12px;word-break:break-word}',
      '.gtm-account-box{display:flex;align-items:center;gap:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);padding:10px}',
      '.gtm-account-name{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:12.5px}',
      '.gtm-account-name b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gtm-account-name span{font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-field{display:flex;flex-direction:column;gap:6px}',
      '.gtm-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.gtm-input{width:100%;height:32px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;padding:0 10px;outline:none}',
      '.gtm-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-hint{margin:0;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-dialog-sep{height:1px;background:var(--dsw-alias-border-l1);margin:0}',
      '.gtm-model-field{position:relative;gap:7px}',
      '.gtm-model-trigger{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;text-align:left;padding:8px 10px;cursor:pointer;outline:none}',
      '.gtm-model-trigger:hover{border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-model-trigger:focus-visible{border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-model-trigger:disabled{opacity:.65;cursor:default}',
      '.gtm-model-trigger-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}',
      '.gtm-model-trigger-name{font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gtm-model-trigger-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gtm-model-caret{flex:none;color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.gtm-model-popover{position:fixed;z-index:2;display:flex;flex-direction:column;gap:2px;padding:5px;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:0 10px 28px rgba(0,0,0,.18)}',
      '.gtm-model-group{display:flex;flex-direction:column;gap:2px;padding:2px 0}',
      '.gtm-model-group-name{padding:5px 8px 3px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
      '.gtm-model-option{width:100%;display:flex;flex-direction:column;gap:2px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;text-align:left;padding:7px 8px;cursor:pointer}',
      '.gtm-model-option:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-model-option[aria-selected="true"]{background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-model-option:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:-1px}',
      '.gtm-model-option:disabled{opacity:.6;cursor:default}',
      '.gtm-model-option-row{display:flex;align-items:center;gap:6px;min-width:0}',
      '.gtm-model-option-name{font-size:12.5px;font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gtm-model-option-desc{font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-secondary);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
      '.gtm-model-tag{flex:none;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 6px;font-size:10.5px;line-height:17px;color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.gtm-model-tag[data-kind="reasoning"]{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-model-check{flex:none;color:var(--dsw-alias-brand-primary);font-size:12px;font-weight:700}',
      '.gtm-model-empty{padding:10px 8px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-model-error{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}',
      '.gtm-model-retry{flex:none;border:0;background:none;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;padding:0;cursor:pointer;text-decoration:underline}',
      '.gtm-think{display:flex;flex-direction:column;gap:6px;margin-top:2px}',
      '.gtm-think-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}',
      '.gtm-think-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.gtm-think-note{font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-think-options{display:flex;align-items:center;gap:5px;flex-wrap:wrap}',
      '.gtm-think-option{height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;line-height:1;cursor:pointer;white-space:nowrap}',
      '.gtm-think-option:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.gtm-think-option:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.gtm-think-option:disabled{opacity:.6;cursor:default}',
      '.gtm-think-option[data-active="1"]{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.gtm-link{font-size:11.5px;color:var(--dsw-alias-brand-primary);text-decoration:none}',
      '.gtm-link:hover{text-decoration:underline}',
      '.gtm-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}',
      '.gtm-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px;padding:10px 2px 0;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-foot-link{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);text-decoration:none;padding:1px 0;border-radius:4px}',
      '.gtm-foot-link:hover,.gtm-foot-link:focus-visible{color:var(--dsw-alias-brand-primary);text-decoration:underline;text-underline-offset:3px;outline:none}',
      '.gtm-foot-dev{display:inline-flex;align-items:center;gap:5px;margin-left:auto;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.gtm-foot-dev-label{font-style:italic}',
      '.gtm-foot-avatar{width:16px;height:16px;border-radius:50%;object-fit:cover;background:var(--dsw-alias-bg-layer-2);flex:none}',
      '.gtm-foot-name{color:var(--dsw-alias-label-secondary);text-decoration:none}',
      '.gtm-foot-name:hover,.gtm-foot-name:focus-visible{color:var(--dsw-alias-brand-primary);text-decoration:underline;text-underline-offset:3px;outline:none}',
      '.gtm-toolbar-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
      // Material elevation variant — the WHOLE interface is Material here,
      // not just the cards. Every interactive surface drops its outline and
      // is lifted with the --gtm-e* shadow ladder; in the dark tone black
      // shadows barely read (uxcel dark-elevation guide), so the --gtm-surf*
      // tokens switch to a surface LIGHTNESS ladder over bg-layer-2
      // (card 3% < controls 4% < card hover 6% < control hover 7% < dialog
      // 8% < active segment 9%). color-mix degrades to the plain tokens.
      '.gtm-root[data-style="elevated"]{--gtm-e0:0 1px 2px rgba(0,0,0,.22),0 1px 3px rgba(0,0,0,.12);--gtm-e1:0 1px 2px rgba(0,0,0,.30),0 2px 6px rgba(0,0,0,.22),0 6px 14px rgba(0,0,0,.14);--gtm-e2:0 2px 4px rgba(0,0,0,.32),0 6px 12px rgba(0,0,0,.24),0 14px 28px rgba(0,0,0,.18);--gtm-surf:var(--dsw-alias-bg-layer-2);--gtm-surf-hover:var(--dsw-alias-bg-layer-2);--gtm-surf-dlg:var(--dsw-alias-bg-layer-2);--gtm-surf-ctl:var(--dsw-alias-bg-layer-2);--gtm-surf-ctl-hi:var(--dsw-alias-bg-layer-2);--gtm-surf-active:var(--dsw-alias-bg-base);--gtm-inset-chip:rgba(0,0,0,.05)}',
      '.gtm-root[data-style="elevated"] .gtm-card{border-color:transparent;background:var(--gtm-surf);border-radius:0;box-shadow:var(--gtm-e1);transition:box-shadow .16s ease,transform .16s ease,background-color .16s ease}',
      '.gtm-root[data-style="elevated"] .gtm-card:hover{border-color:transparent;background:var(--gtm-surf-hover);box-shadow:var(--gtm-e2);transform:translateY(-2px)}',
      '.gtm-root[data-style="elevated"] .gtm-skel{border-color:transparent;border-radius:0;box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-dialog{border-color:transparent;background:var(--gtm-surf-dlg);border-radius:14px;box-shadow:var(--gtm-e2)}',
      '.gtm-root[data-style="elevated"] .gtm-error{border-radius:12px;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e1)}',
      // Raised buttons and the account pill.
      '.gtm-root[data-style="elevated"] .gtm-btn{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0);transition:box-shadow .16s ease,background-color .16s ease}',
      '.gtm-root[data-style="elevated"] .gtm-btn:hover{border-color:transparent;background:var(--gtm-surf-ctl-hi);box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-btn[data-primary="1"],.gtm-root[data-style="elevated"] .gtm-btn[data-primary="1"]:hover{border-color:transparent;background:var(--dsw-alias-brand-primary);color:#fff;box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-btn[data-primary="1"]:disabled{background:var(--gtm-surf-ctl);color:var(--dsw-alias-label-secondary);box-shadow:none}',
      '.gtm-root[data-style="elevated"] .gtm-account{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-account:hover{background:var(--gtm-surf-ctl-hi);box-shadow:var(--gtm-e1)}',
      // Segmented controls & tabs: the bar lifts, the active segment floats.
      '.gtm-root[data-style="elevated"] .gtm-tabs,.gtm-root[data-style="elevated"] .gtm-seg{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-tabs button,.gtm-root[data-style="elevated"] .gtm-seg button{background:transparent}',
      '.gtm-root[data-style="elevated"] .gtm-tabs button[data-active="1"],.gtm-root[data-style="elevated"] .gtm-seg button[data-active="1"]{background:var(--gtm-surf-active);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-count{border-color:transparent}',
      // Filter chips.
      '.gtm-root[data-style="elevated"] .gtm-chip{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0);transition:box-shadow .16s ease,background-color .16s ease}',
      '.gtm-root[data-style="elevated"] .gtm-chip:hover{background:var(--gtm-surf-ctl-hi);box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-chip[data-active="1"]{background:var(--gtm-surf-active);box-shadow:var(--gtm-e1)}',
      // Dialog controls, inputs and notices.
      '.gtm-root[data-style="elevated"] .gtm-close{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-close:hover{background:var(--gtm-surf-ctl-hi);box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-input{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:inset 0 -1px 0 var(--dsw-alias-border-l1)}',
      '.gtm-root[data-style="elevated"] .gtm-input:focus{border-color:transparent;background:var(--gtm-surf-ctl-hi);box-shadow:inset 0 -2px 0 var(--dsw-alias-brand-primary)}',
      '.gtm-root[data-style="elevated"] .gtm-account-box{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-model-trigger{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:inset 0 -1px 0 var(--dsw-alias-border-l1)}',
      '.gtm-root[data-style="elevated"] .gtm-model-trigger:hover{background:var(--gtm-surf-ctl-hi)}',
      '.gtm-root[data-style="elevated"] .gtm-model-popover{border-color:transparent;background:var(--gtm-surf-dlg);box-shadow:var(--gtm-e2)}',
      '.gtm-root[data-style="elevated"] .gtm-model-option:hover,.gtm-root[data-style="elevated"] .gtm-model-option[aria-selected="true"]{background:var(--gtm-surf-ctl)}',
      '.gtm-root[data-style="elevated"] .gtm-think-option{border-color:transparent;background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-think-option:hover:not(:disabled){background:var(--gtm-surf-ctl-hi);box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-think-option[data-active="1"]{color:var(--dsw-alias-brand-primary);background:var(--gtm-surf-active);box-shadow:var(--gtm-e1)}',
      '.gtm-root[data-style="elevated"] .gtm-inline-error,.gtm-root[data-style="elevated"] .gtm-inline-warn{background:var(--gtm-surf-ctl);box-shadow:var(--gtm-e0)}',
      '.gtm-root[data-style="elevated"] .gtm-empty{border-color:transparent;border-style:solid;background:var(--gtm-surf);box-shadow:var(--gtm-e1)}',
      // Inside cards: tonal chips/badges/avatars replace outlined ones.
      '.gtm-root[data-style="elevated"] .gtm-rank,.gtm-root[data-style="elevated"] .gtm-badge,.gtm-root[data-style="elevated"] .gtm-tag,.gtm-root[data-style="elevated"] .gtm-avatar,.gtm-root[data-style="elevated"] .gtm-avatar-sm,.gtm-root[data-style="elevated"] .gtm-avatar-lg{border-color:transparent;background:var(--gtm-inset-chip)}',
      '.gtm-root[data-style="elevated"] .gtm-card-img{border-color:transparent}',
      '.gtm-root[data-style="elevated"] .gtm-mark{border-color:transparent;box-shadow:var(--gtm-e0)}',
      // Dark tone: lightness ladder + soft broad shadows.
      '.gtm-root[data-style="elevated"][data-tone="dark"]{--gtm-e0:0 1px 3px rgba(0,0,0,.40),0 4px 12px rgba(0,0,0,.30);--gtm-e1:0 2px 8px rgba(0,0,0,.45),0 10px 28px rgba(0,0,0,.35);--gtm-e2:0 4px 12px rgba(0,0,0,.50),0 18px 44px rgba(0,0,0,.40);--gtm-surf:color-mix(in srgb,#fff 3%,var(--dsw-alias-bg-layer-2));--gtm-surf-hover:color-mix(in srgb,#fff 6%,var(--dsw-alias-bg-layer-2));--gtm-surf-dlg:color-mix(in srgb,#fff 8%,var(--dsw-alias-bg-layer-2));--gtm-surf-ctl:color-mix(in srgb,#fff 4%,var(--dsw-alias-bg-layer-2));--gtm-surf-ctl-hi:color-mix(in srgb,#fff 7%,var(--dsw-alias-bg-layer-2));--gtm-surf-active:color-mix(in srgb,#fff 9%,var(--dsw-alias-bg-layer-2));--gtm-inset-chip:rgba(255,255,255,.07)}',
      
      '@media (max-width:760px){.gtm-root{padding:14px 12px 40px}.gtm-head-actions{justify-content:flex-start}}',
    ].join('\n')

    /* ------------------------------------------------------------------ */
    /* Footer                                                              */
    /* ------------------------------------------------------------------ */

    /** Feedback link + author credit, mirrored from the One Pack panel footer. */
    function PanelFooter(props) {
      const t = props.t
      return h(
        'footer',
        { className: 'gtm-foot' },
        h(
          'a',
          {
            className: 'gtm-foot-link',
            href: ISSUES_URL,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: t('feedback') + ' · ' + ISSUES_URL,
            'aria-label': t('feedback') + ' · ' + ISSUES_URL,
          },
          h(FeedbackIcon, { size: 14 }),
          t('feedback'),
        ),
        h(
          'a',
          {
            className: 'gtm-foot-link',
            href: SUPPORT_URL,
            title: t('support') + ' · ' + SUPPORT_EMAIL,
            'aria-label': t('support') + ' · ' + SUPPORT_EMAIL,
          },
          h(MailIcon, { size: 14 }),
          t('support'),
        ),
        h(
          'span',
          { className: 'gtm-foot-dev' },
          h('span', { className: 'gtm-foot-dev-label' }, t('developedBy')),
          h('img', {
            className: 'gtm-foot-avatar',
            src: 'https://github.com/' + AUTHOR_NAME + '.png?size=32',
            alt: '',
            width: 16,
            height: 16,
            loading: 'lazy',
            draggable: false,
            onError: function (event) {
              event.currentTarget.style.display = 'none'
            },
          }),
          h(
            'a',
            {
              className: 'gtm-foot-name',
              href: AUTHOR_URL,
              target: '_blank',
              rel: 'noreferrer noopener',
              title: AUTHOR_NAME + ' · ' + AUTHOR_URL,
              'aria-label': AUTHOR_NAME + ' · ' + AUTHOR_URL,
            },
            AUTHOR_NAME,
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Panel                                                               */
    /* ------------------------------------------------------------------ */

    function Panel() {
      const t = useMemo(function () {
        return makeT(LOCALE)
      }, [])
      const english = useMemo(function () {
        return isEnglish(LOCALE)
      }, [])
      // The Host translates intros/features into this base language code.
      const lang = useMemo(function () {
        return feedLanguage(LOCALE)
      }, [])
      // Elevated surfaces need to know the host tone (light vs dark theme).
      const tone = useTone()
      const initial = useMemo(readPrefs, [])
      const [since, setSince] = useState(initial.since)
      const [tab, setTab] = useState(initial.tab)
      const [styleMode, setStyleMode] = useState(initial.style)
      const [category, setCategory] = useState('all')
      const [refreshKey, setRefreshKey] = useState(0)
      const [account, setAccount] = useState({ configured: false, login: null, avatarUrl: null })
      const [stars, setStars] = useState([])
      const [accountOpen, setAccountOpen] = useState(false)
      const [starBusy, setStarBusy] = useState({})
      const [notice, setNotice] = useState('')
      const feed = useFeed(since, refreshKey, lang)

      // Background prefetch: once the visible board has data, warm the other
      // two boards of the same language. The first tab switch then paints the
      // stored snapshot immediately and its /feed request hits the Host cache.
      // Failures stay silent and never touch any visible feed state.
      const prefetched = useRef(new Set())
      useEffect(
        function () {
          if (feed.loading || feed.error || feed.items.length === 0) return
          const done = prefetched.current
          // The selected period is loaded already; remember it so switching
          // back later never triggers a redundant prefetch.
          done.add(lang + ':' + since)
          PERIODS.forEach(function (period) {
            if (period === since) return
            const key = lang + ':' + period
            if (done.has(key)) return
            done.add(key)
            // List-only prefetch: do not take model slots away from the board
            // the user is actually looking at. Enrichment starts on switch.
            api('/feed?since=' + period + '&lang=' + lang + '&enrich=0').then(
              function (data) {
                const items = Array.isArray(data.items)
                  ? data.items.filter(function (item) {
                      return isObject(item)
                    })
                  : []
                if (items.length === 0) return
                writeSnapshot(period, lang, {
                  since: data.since || period,
                  generatedAt: data.generatedAt || null,
                  cache: data.cache || null,
                  items: items,
                })
              },
              function () {
                /* ignore: a prefetch is a nicety, never a requirement */
              },
            )
          })
        },
        [since, lang, feed.loading, feed.error, feed.items.length],
      )

      // Restore/remember the last period and top-level tab.
      useEffect(
        function () {
          writePrefs({ since: since, tab: tab, style: styleMode })
        },
        [since, tab, styleMode],
      )

      // Account + collected list.
      useEffect(
        function () {
          const controller = new AbortController()
          let alive = true
          api('/state', { signal: controller.signal }).then(
            function (data) {
              if (!alive) return
              setAccount(normalizeAccount(data.account))
              setStars(toStarList(data.stars))
            },
            function (error) {
              if (!alive) return
              if (error && error.name === 'AbortError') return
              setNotice((error && error.message) || t('state.failed'))
            },
          )
          return function () {
            alive = false
            controller.abort()
          }
        },
        [t],
      )

      const categories = useMemo(
        function () {
          const seen = {}
          const out = []
          for (let index = 0; index < feed.items.length; index += 1) {
            const item = feed.items[index]
            const key = text(item.category).trim()
            if (!key || seen[key]) continue
            seen[key] = true
            const label = english
              ? text(item.categoryEn) || text(item.categoryZh) || key
              : text(item.categoryZh) || text(item.categoryEn) || key
            out.push({ key: key, label: label })
          }
          return out
        },
        [feed.items, english],
      )

      // Drop a category selection that the new period no longer offers.
      useEffect(
        function () {
          if (category === 'all') return
          const exists = categories.some(function (item) {
            return item.key === category
          })
          if (!exists) setCategory('all')
        },
        [categories, category],
      )

      const filtered = useMemo(
        function () {
          if (category === 'all') return feed.items
          return feed.items.filter(function (item) {
            return text(item.category) === category
          })
        },
        [feed.items, category],
      )

      const starredMap = useMemo(
        function () {
          const map = {}
          for (let index = 0; index < stars.length; index += 1) {
            const key = fullNameOf(stars[index])
            if (key) map[key] = true
          }
          return map
        },
        [stars],
      )

      const collectionItems = useMemo(
        function () {
          return stars.filter(function (entry) {
            return fullNameOf(entry) !== ''
          })
        },
        [stars],
      )

      const toggleStar = useCallback(
        function (repo) {
          const fullName = fullNameOf(repo)
          if (!fullName || starBusy[fullName]) return
          const alreadyStarred = stars.some(function (entry) {
            return fullNameOf(entry) === fullName
          })
          const action = alreadyStarred ? 'unstar' : 'star'
          const mode = account && account.configured ? 'github' : 'local'
          const optimistic = localStarEntry(repo, mode)

          setNotice('')
          setStarBusy(function (previous) {
            const next = Object.assign({}, previous)
            next[fullName] = true
            return next
          })
          // Optimistic UI: fill/empty the star right away.
          setStars(function (previous) {
            if (action === 'unstar') {
              return previous.filter(function (entry) {
                return fullNameOf(entry) !== fullName
              })
            }
            return [optimistic].concat(
              previous.filter(function (entry) {
                return fullNameOf(entry) !== fullName
              }),
            )
          })

          function clearBusy() {
            setStarBusy(function (previous) {
              const next = Object.assign({}, previous)
              delete next[fullName]
              return next
            })
          }

          api('/star', { method: 'POST', body: { fullName: fullName, action: action, repo: repo } }).then(
            function (data) {
              clearBusy()
              if (data && data.account) setAccount(normalizeAccount(data.account))
              if (data && Array.isArray(data.stars)) setStars(toStarList(data.stars))
            },
            function (error) {
              clearBusy()
              // Revert only this repository, then surface the server message.
              setStars(function (previous) {
                if (action === 'star') {
                  return previous.filter(function (entry) {
                    return fullNameOf(entry) !== fullName
                  })
                }
                const stillThere = previous.some(function (entry) {
                  return fullNameOf(entry) === fullName
                })
                return stillThere ? previous : [optimistic].concat(previous)
              })
              setNotice((error && error.message) || t('star.failed'))
            },
          )
        },
        [stars, account, starBusy, t],
      )

      const refresh = useCallback(function () {
        setRefreshKey(function (value) {
          return value + 1
        })
      }, [])

      const changePeriod = useCallback(function (next) {
        setSince(next)
        setCategory('all')
        setRefreshKey(0)
      }, [])

      const openAccount = useCallback(function () {
        setAccountOpen(true)
      }, [])

      const closeAccount = useCallback(function () {
        setAccountOpen(false)
      }, [])

      const applyAccount = useCallback(function (nextAccount, nextStars) {
        if (nextAccount) setAccount(normalizeAccount(nextAccount))
        if (Array.isArray(nextStars)) setStars(toStarList(nextStars))
      }, [])

      const renderFeedCard = useCallback(
        function (item, index) {
          const fullName = fullNameOf(item)
          // key 不带 index：排名变化不再整卡重挂载，<img> 不重新加载
      const key = fullName || 'pos-' + index
          return h(RepoCard, {
            key: key,
            item: item,
            index: index,
            since: since,
            t: t,
            mode: 'feed',
            starred: !!starredMap[fullName],
            busy: !!starBusy[fullName],
            onToggle: toggleStar,
          })
        },
        [since, t, starredMap, starBusy, toggleStar],
      )

      const renderCollectionCard = useCallback(
        function (item, index) {
          const fullName = fullNameOf(item)
          const key = fullName || 'saved-' + index
          return h(RepoCard, {
            key: key,
            item: item,
            index: index,
            t: t,
            mode: 'collection',
            starred: true,
            busy: !!starBusy[fullName],
            onToggle: toggleStar,
          })
        },
        [t, starBusy, toggleStar],
      )

      const noteChildren = []
      if (feed.loading) noteChildren.push(h('span', { key: 'busy' }, t('refreshing')))
      else if (feed.enriching) noteChildren.push(h('span', { key: 'enriching' }, t('enriching')))
      if (feed.updatedAt) {
        if (noteChildren.length > 0) noteChildren.push(h('span', { key: 'sep' }, '·'))
        noteChildren.push(
          h('span', { key: 'time' }, t('updated') + ' ' + localTime(feed.updatedAt) + ' · ' + t(feed.cacheState === 'hit' ? 'cache.cached' : 'cache.live')),
        )
      }

      const children = []

      children.push(
        h(
          'header',
          { className: 'gtm-head', key: 'head' },
          h(
            'div',
            { className: 'gtm-brand' },
            h('span', { className: 'gtm-mark' }, h(NavIcon, null)),
            h('div', null, h('h1', { className: 'gtm-h1' }, t('title')), h('p', { className: 'gtm-sub' }, t('subtitle'))),
          ),
          h(
            'div',
            { className: 'gtm-head-actions' },
            noteChildren.length > 0 ? h('span', { className: 'gtm-note', 'data-busy': feed.loading ? '1' : '0' }, noteChildren) : null,
            h('button', { type: 'button', className: 'gtm-btn', onClick: refresh, disabled: !!feed.loading }, t('refresh')),
            h(AccountChip, { t: t, account: account, onOpen: openAccount }),
          ),
        ),
      )

      children.push(
        h(
          'div',
          { className: 'gtm-toolbar', key: 'toolbar' },
          h(
            'div',
            { className: 'gtm-tabs', role: 'tablist', 'aria-label': t('tab.label') },
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                'data-active': tab === 'trending' ? '1' : '0',
                'aria-selected': tab === 'trending' ? 'true' : 'false',
                onClick: function () {
                  setTab('trending')
                },
              },
              t('tab.trending'),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                'data-active': tab === 'collection' ? '1' : '0',
                'aria-selected': tab === 'collection' ? 'true' : 'false',
                onClick: function () {
                  setTab('collection')
                },
              },
              t('tab.collection'),
              h('span', { className: 'gtm-count' }, String(stars.length)),
            ),
          ),
          h(
            'div',
            { className: 'gtm-toolbar-right' },
            tab === 'trending' ? h(PeriodTabs, { t: t, value: since, onChange: changePeriod }) : null,
            h(StyleToggle, { t: t, value: styleMode, onChange: setStyleMode }),
          ),
        ),
      )

      if (tab === 'trending' && categories.length > 0) {
        children.push(h(Chips, { key: 'chips', t: t, items: categories, active: category, onChange: setCategory }))
      }

      if (notice) {
        children.push(
          h(
            'div',
            { className: 'gtm-inline-error', key: 'notice', role: 'alert' },
            h('span', null, notice),
            h(
              'button',
              {
                type: 'button',
                onClick: function () {
                  setNotice('')
                },
              },
              t('notice.dismiss'),
            ),
          ),
        )
      }

      if (tab === 'trending' && feed.error && feed.items.length > 0) {
        children.push(
          h(
            'div',
            { className: 'gtm-inline-error', key: 'feed-error', role: 'alert' },
            h('span', null, feed.error),
            h('button', { type: 'button', onClick: refresh }, t('error.retry')),
          ),
        )
      }

      if (tab === 'trending' && !feed.loading && feed.warning && feed.items.length > 0) {
        children.push(
          h(
            'div',
            { className: 'gtm-inline-warn', key: 'feed-warning', role: 'status' },
            h('span', null, feed.warning),
            h('button', { type: 'button', onClick: refresh }, t('error.retry')),
          ),
        )
      }

      if (tab === 'collection') {
        if (collectionItems.length === 0) {
          children.push(
            h(
              'div',
              { className: 'gtm-empty', key: 'collection-empty' },
              h('b', null, t('empty.collection.title')),
              h('span', null, t('empty.collection.hint')),
            ),
          )
        } else {
          children.push(h(Masonry, { key: 'collection', items: collectionItems, renderItem: renderCollectionCard }))
        }
      } else if (feed.loading && feed.items.length === 0) {
        children.push(h('p', { className: 'gtm-note', key: 'loading', 'data-busy': '1' }, t('loading')))
        children.push(h(Masonry, { key: 'skeleton', items: SKELETON_ITEMS, renderItem: renderSkeleton }))
      } else if (feed.error && feed.items.length === 0) {
        children.push(
          h(
            'div',
            { className: 'gtm-error', key: 'error', role: 'alert' },
            h('b', null, t('error.title')),
            h('div', { className: 'gtm-error-msg' }, feed.error),
            h('button', { type: 'button', className: 'gtm-btn', onClick: refresh }, t('error.retry')),
          ),
        )
      } else if (filtered.length === 0) {
        children.push(h('div', { className: 'gtm-empty', key: 'feed-empty' }, h('b', null, t('empty.feed'))))
      } else {
        children.push(h(Masonry, { key: 'feed', items: filtered, renderItem: renderFeedCard }))
      }

      children.push(h(PanelFooter, { key: 'footer', t: t }))

      return h(
        'div',
        { className: 'gtm-root', 'data-style': styleMode, 'data-tone': tone },
        h('style', null, CSS),
        h('div', { className: 'gtm-shell' }, children),
        h(AccountDialog, {
          open: accountOpen,
          t: t,
          account: account,
          onClose: closeAccount,
          onAccount: applyAccount,
        }),
      )
    }

    return {
      inject: ['slots'],
      /** Exposed for the bundle smoke test: lets it assert every label exists in both languages. */
      dictionaries: { zh: ZH, en: EN },
      apply(ctx) {
        let locale = null
        try {
          locale = typeof ctx.get === 'function' ? ctx.get('locale') : null
        } catch (error) {
          locale = null
        }
        if (locale && typeof locale.register === 'function') {
          try {
            locale.register(NS, 'zh', ZH)
            locale.register(NS, 'en', EN)
          } catch (error) {
            /* translations are optional; the built-in dictionary is the fallback */
          }
        }
        LOCALE = locale

        const t = makeT(locale)

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            { name: 'sidebar.panellist', id: 'github-trending-masonry', order: 35, label: t('nav.title') },
            NavIcon,
          )
        })

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: 'github-trending-masonry' }, Panel)
        })
      },
    }
  },
})
