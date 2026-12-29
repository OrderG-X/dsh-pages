/**
 * dsh-pages 的客户端部分：
 *
 *   conversation.chat.turnTail → 回复正下方显示这一回合做的页面：
 *       inline（默认）直接把页面嵌在对话里，高度跟着内容，能点能用；太高先收起，点「展开」看全
 *       card 一张活的缩略图卡片（页面按桌面宽度排版再缩小），点一下到右侧
 *       回合结束后 DSH 会把工具调用折进「已完成」，所以挂在回合尾巴上（同官方定时任务卡片的做法：
 *       uiConversation.events 注册一个按回合收集 show_page 结果的定义，turnTail 从 turn.data 里读）
 *   tool.call.toolview（key: show_page）→ 工具组里的那一行：生成中是骨架卡片 + 已写了多少；写好了缩成一行
 *   右侧栏标签页「页面」（sidebarRightTabs + sidebar.right.pane.tab）→ 整页、翻版本、导出；没指定页面时是「我的页面」
 *
 * 页面都从 /dsh-pages/page?id=…&v=… 载入：回应头的 CSP 把它关在不透明源的沙箱里。
 * 深浅色跟着 DSH：地址带上当时的 theme，之后 DSH 切换时发消息过去（页面里的小脚本接着换，不重载）。
 * 页面里的按钮（测验 / 清单 / 对比模板自带，手写页用 data-dsh-action 或 window.dshSend）点了发 { type: 'dsp-action', text }，
 * 外面把这段话当一句话发给当前会话的 AI。右侧栏还有「用设计台精修」：检测到 dsh-design-studio 时把这一页整页交给设计台接着改。
 * 走官方客户端插件机制：window.__ModuleLoader__.load({ id, factory })，factory 里 apply(ctx)。
 */
window.__ModuleLoader__.load({
  id: '@orderg-x/dsh-pages',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    let react = null
    try { react = require('react') } catch (_) { react = null }
    const INJECT = ['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs']
    if (!react) {
      exports.apply = () => {}
      exports.inject = INJECT
      return module.exports
    }
    const h = react.createElement
    const { useState, useEffect, useRef } = react

    const NS = '@orderg-x/dsh-pages'
    const TOOL = 'show_page'
    const TAB_ID = '@orderg-x/dsh-pages'
    const KIND = 'dsh-pages-view'
    // 按回合收集页面的定义名，也是 turn.data 里的键
    const TURN_KEY = 'dsh-pages-turn'
    // 反向代理挂在子路径下（如 /app/dsh/）时按 document.baseURI 补前缀，根目录 / 桌面端仍得 '/'
    const BASE = (() => { try { const p = new URL('.', document.baseURI).pathname.replace(/^\/+/, '/'); return p.startsWith('/') && p.endsWith('/') ? p : '/' } catch { return '/' } })()
    const ROUTE = BASE + 'dsh-pages/page'
    const API = BASE + 'dsh-pages/api/'
    // 设计台（dsh-design-studio）的接口和右侧栏页签：只在探测到它装了并启用时才用
    const STUDIO_API = BASE + 'dsh-design-studio/api/'
    const STUDIO_TAB = 'design-studio'
    // 缩略图按这个宽度排版再缩小，看起来就是桌面上的样子
    const THUMB_W = 1024
    const THUMB_H = 240
    // 对话里嵌的页面：先按这个高度，页面报上内容高度后改；超过 COLLAPSE_AT 先收起到 COLLAPSED_H；最高 HARD_H（再高在里面滚）
    const INIT_H = 420
    const MIN_H = 60
    const COLLAPSE_AT = 760
    const COLLAPSED_H = 600
    const HARD_H = 4000
    const SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals'

    const ZH = {
      tabTitle: '页面',
      writing: '正在写页面…',
      written: '已写 {n}',
      open: '点开看整页',
      openRight: '在右侧打开',
      expand: '展开',
      collapse: '收起',
      expandAll: '展开全部',
      failed: '页面没做出来',
      noId: '找不到这一页',
      reload: '刷新',
      page: '页面',
      exportBtn: '导出',
      exportHtml: 'HTML 文件',
      exportPng: 'PNG 长图',
      exportPdf: 'PDF',
      exporting: '正在导出…',
      unsaved: '改动未保存，请先不要关窗。',
      retrySave: '重试保存',
      saved: '已存到「下载」：{n}',
      reveal: '打开所在位置',
      exportFail: '导出没成功：{n}',
      all: '全部页面',
      gallery: '我的页面',
      galleryEmpty: '还没有页面。跟模型说「做成一页」试试',
      loading: '载入中…',
      prev: '上一版',
      next: '下一版',
      count: '{n} 版',
      guideDesc: '模型做过的页面都在这里',
      search: '搜页面标题',
      noMatch: '没有对得上的页面',
      delete: '删除',
      deleteSure: '确定删除？',
      deleteFail: '没删掉：{n}',
      sending: '正在发给 AI…',
      sent: '已发给 AI',
      sendFail: '没发给 AI：{n}',
      noSession: '找不到当前会话，发不了',
      noSend: '这个会话现在发不了消息',
      refine: '用设计台精修',
      handing: '正在交给设计台…',
      handed: '已交给设计台',
      handFail: '没交给设计台：{n}',
      actionPrefix: '[页面「{title}」]\n',
      actionPrefixPlain: '[页面操作]\n',
      pendingSend: '页面请求发给 AI：',
      confirmSend: '确认发给 AI',
      cancel: '取消',
    }
    const EN = {
      tabTitle: 'Page',
      writing: 'Writing the page…',
      written: '{n} written',
      open: 'Open full page',
      openRight: 'Open on the right',
      expand: 'Expand',
      collapse: 'Collapse',
      expandAll: 'Show all',
      failed: 'The page could not be made',
      noId: 'Page not found',
      reload: 'Reload',
      page: 'Page',
      exportBtn: 'Export',
      exportHtml: 'HTML file',
      exportPng: 'PNG image',
      exportPdf: 'PDF',
      exporting: 'Exporting…',
      unsaved: 'Changes not saved. Keep this window open.',
      retrySave: 'Retry save',
      saved: 'Saved to Downloads: {n}',
      reveal: 'Show in folder',
      exportFail: 'Export failed: {n}',
      all: 'All pages',
      gallery: 'My pages',
      galleryEmpty: 'No pages yet. Ask the model to "make it a page"',
      loading: 'Loading…',
      prev: 'Previous version',
      next: 'Next version',
      count: '{n} versions',
      guideDesc: 'Every page the model made',
      search: 'Search page titles',
      noMatch: 'No matching pages',
      delete: 'Delete',
      deleteSure: 'Delete?',
      deleteFail: 'Could not delete: {n}',
      sending: 'Sending to AI…',
      sent: 'Sent to AI',
      sendFail: 'Could not send to AI: {n}',
      noSession: 'No current session, nothing sent',
      noSend: 'This session cannot take messages right now',
      refine: 'Refine in Design Studio',
      handing: 'Handing over to Design Studio…',
      handed: 'Handed over to Design Studio',
      handFail: 'Could not hand over: {n}',
      actionPrefix: '[Page "{title}"]\n',
      actionPrefixPlain: '[Page action]\n',
      pendingSend: 'Page wants to send to AI:',
      confirmSend: 'Send to AI',
      cancel: 'Cancel',
    }

    const CSS = `
.dsp-card{display:block;width:100%;max-width:560px;margin:6px 0;padding:0;text-align:left;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:var(--dsw-radius-lg,12px);overflow:hidden;
  background:var(--dsw-alias-bg-layer-1,#fff);font-family:var(--dsw-font-family,inherit);color:var(--dsw-alias-label-primary,#1f2329);
  transition:border-color .15s,box-shadow .15s}
.dsp-card:hover{border-color:var(--dsw-alias-border-l4,#c9cdd4);box-shadow:0 4px 16px rgba(0,0,0,.08)}
.dsp-card:focus-visible,.dsp-row:focus-visible,.dsp-btn:focus-visible,.dsp-gitem:focus-visible,.dsp-more:focus-visible,.dsp-gdel:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4d6bfe);outline-offset:2px}
.dsp-tail{display:flex;flex-direction:column;gap:10px;margin-top:6px}
.dsp-row{display:inline-flex;align-items:center;gap:8px;max-width:100%;margin:2px 0;padding:4px 10px 4px 6px;border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:8px;
  background:transparent;cursor:pointer;font-size:13px;color:var(--dsw-alias-label-secondary,#4e5969);font-family:var(--dsw-font-family,inherit)}
.dsp-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04));color:var(--dsw-alias-label-primary,#1f2329)}
.dsp-row .dsp-icon,.dsp-ihead .dsp-icon{width:20px;height:20px;border-radius:5px}
.dsp-row .dsp-icon svg,.dsp-ihead .dsp-icon svg{width:13px;height:13px}
.dsp-row span:last-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsp-head{display:flex;align-items:center;gap:8px;padding:10px 12px}
.dsp-icon{flex:none;width:28px;height:28px;border-radius:8px;display:grid;place-items:center;
  background:var(--dsw-alias-state-business-primary,#4d6bfe);color:#fff}
.dsp-titles{flex:1;min-width:0}
.dsp-title{font-size:14px;font-weight:600;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsp-sub{font-size:12px;line-height:16px;color:var(--dsw-alias-label-tertiary,#86909c)}
.dsp-go{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,#4e5969);padding:4px 8px;border-radius:6px;
  background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}
.dsp-card:hover .dsp-go{color:var(--dsw-alias-state-business-primary,#4d6bfe)}
.dsp-thumb{position:relative;height:${THUMB_H}px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,#fff);border-top:1px solid var(--dsw-alias-border-l2,#e5e6eb)}
.dsp-thumb .dsp-shot{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.dsp-thumb iframe{position:absolute;left:0;top:0;border:0;transform-origin:0 0;pointer-events:none;background:transparent}
.dsp-thumb::after,.dsp-ibody.clip::after{content:"";position:absolute;inset:auto 0 0 0;height:48px;pointer-events:none;
  background:linear-gradient(transparent,var(--dsw-alias-bg-layer-1,#fff))}
.dsp-skel{height:${THUMB_H}px;border-top:1px solid var(--dsw-alias-border-l2,#e5e6eb);padding:18px;box-sizing:border-box;display:flex;flex-direction:column;gap:12px}
.dsp-bar{height:12px;border-radius:6px;background:var(--dsw-alias-bg-skeleton,rgba(127,127,127,.14));position:relative;overflow:hidden}
.dsp-bar::after{content:"";position:absolute;inset:0;transform:translateX(-100%);
  background:linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent);animation:dsp-shine 1.4s infinite}
body[data-ds-dark-theme] .dsp-bar::after{background:linear-gradient(90deg,transparent,rgba(255,255,255,.08),transparent)}
@keyframes dsp-shine{to{transform:translateX(100%)}}
.dsp-err{margin:6px 0;font-size:13px;color:var(--dsw-alias-state-error-primary,#f53f3f)}
.dsp-inline{width:100%;border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:var(--dsw-radius-lg,12px);overflow:hidden;
  background:var(--dsw-alias-bg-layer-1,#fff);font-family:var(--dsw-font-family,inherit);color:var(--dsw-alias-label-primary,#1f2329)}
.dsp-inline{container-type:inline-size}
.dsp-tab{container-type:inline-size}
@container (max-width:460px){.dsp-ihead .dsp-long{display:none}}
@container (max-width:400px){.dsp-tabbar .dsp-long{display:none}}
.dsp-ihead{display:flex;align-items:center;gap:6px;padding:6px 6px 6px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,#e5e6eb);font-size:13px}
.dsp-ititle{min-width:0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsp-ver{flex:none;font-size:11px;line-height:16px;padding:0 5px;border-radius:4px;color:var(--dsw-alias-label-secondary,#4e5969);background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}
.dsp-sp{flex:1}
.dsp-ibody{position:relative;overflow:hidden}
.dsp-frame{display:block;width:100%;border:0;background:transparent}
.dsp-loading{position:absolute;inset:0;padding:18px;display:flex;flex-direction:column;gap:12px;background:var(--dsw-alias-bg-layer-1,#fff)}
.dsp-more{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);z-index:1;border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:999px;
  padding:4px 14px;font-size:12px;cursor:pointer;color:var(--dsw-alias-label-primary,#1f2329);background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 2px 8px rgba(0,0,0,.12)}
.dsp-tab{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,#fff);font-family:var(--dsw-font-family,inherit);color:var(--dsw-alias-label-primary,#1f2329)}
.dsp-tabbar{flex:none;display:flex;align-items:center;gap:4px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l2,#e5e6eb);font-size:13px}
.dsp-tabbar b{flex:1;min-width:0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px}
.dsp-btn{flex:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#4e5969);font-size:12px;line-height:18px;padding:4px 8px;border-radius:6px;cursor:pointer;font-family:inherit}
.dsp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--dsw-alias-label-primary,#1f2329)}
.dsp-btn:disabled{opacity:.4;cursor:default}
.dsp-vers{flex:none;display:flex;align-items:center;font-size:12px;color:var(--dsw-alias-label-secondary,#4e5969)}
.dsp-vers .dsp-btn{padding:4px 6px}
.dsp-pop{position:relative}
.dsp-menu{position:absolute;right:0;top:100%;margin-top:4px;z-index:5;min-width:132px;padding:4px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l2,#e5e6eb);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,#fff));box-shadow:0 6px 20px rgba(0,0,0,.16)}
.dsp-menu .dsp-btn{display:block;width:100%;text-align:left}
.dsp-note{flex:none;display:flex;align-items:center;gap:6px;padding:6px 12px;font-size:12px;border-bottom:1px solid var(--dsw-alias-border-l2,#e5e6eb);color:var(--dsw-alias-label-secondary,#4e5969)}
.dsp-note span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsp-note.err{color:var(--dsw-alias-state-error-primary,#f53f3f)}
.dsp-confirm{flex-direction:column;align-items:stretch;gap:6px;padding:8px 12px}
.dsp-confirm-head{display:flex;align-items:center;gap:6px}
.dsp-confirm-head span{flex:1;min-width:0;font-weight:500;color:var(--dsw-alias-label-primary,#1f2329)}
.dsp-confirm-body{margin:0;padding:6px 8px;max-height:110px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12px/1.45 var(--dsw-font-family,inherit);color:var(--dsw-alias-label-secondary,#4e5969);background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:6px}
.dsp-btn.primary{background:var(--dsw-alias-state-business-primary,#4d6bfe);border-color:transparent;color:#fff}
.dsp-btn.primary:hover{opacity:.92;background:var(--dsw-alias-state-business-primary,#4d6bfe);color:#fff}
.dsp-full{flex:1;min-height:0;width:100%;border:0;background:transparent}
.dsp-empty{flex:1;display:grid;place-items:center;font-size:13px;color:var(--dsw-alias-label-tertiary,#86909c);padding:24px;text-align:center}
.dsp-gallery{flex:1;min-height:0;overflow:auto;padding:12px}
.dsp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.dsp-search{display:block;width:100%;box-sizing:border-box;margin:0 0 10px;padding:6px 10px;border-radius:8px;font:inherit;font-size:13px;
  border:1px solid var(--dsw-alias-border-l2,#e5e6eb);background:transparent;color:inherit;outline:none}
.dsp-search:focus{border-color:var(--dsw-alias-state-business-primary,#4d6bfe)}
.dsp-gcell{position:relative;display:flex}
.dsp-gcell .dsp-gitem{flex:1;min-width:0}
.dsp-gdel{position:absolute;top:6px;right:6px;min-width:24px;height:24px;padding:0 6px;border-radius:12px;cursor:pointer;font:inherit;font-size:12px;line-height:22px;
  border:1px solid var(--dsw-alias-border-l2,#e5e6eb);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#4e5969);
  opacity:0;transition:opacity .12s}
.dsp-gcell:hover .dsp-gdel,.dsp-gdel:focus-visible,.dsp-gdel.arm{opacity:1}
.dsp-gdel.arm{color:#fff;border-color:transparent;background:var(--dsw-alias-state-error-primary,#f53f3f)}
@media (hover:none){.dsp-gdel{opacity:1}}
.dsp-gitem{display:flex;flex-direction:column;padding:0;text-align:left;cursor:pointer;overflow:hidden;font-family:inherit;color:inherit;
  border:1px solid var(--dsw-alias-border-l2,#e5e6eb);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fff)}
.dsp-gitem:hover{border-color:var(--dsw-alias-border-l4,#c9cdd4)}
.dsp-gthumb{height:92px;display:grid;place-items:center;overflow:hidden;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08));color:var(--dsw-alias-label-tertiary,#86909c)}
.dsp-gthumb img{width:100%;height:100%;object-fit:cover;object-position:top}
.dsp-gname{padding:6px 8px 0;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsp-gsub{padding:0 8px 7px;font-size:11px;color:var(--dsw-alias-label-tertiary,#86909c)}
`

    function ensureStyle() {
      try {
        if (typeof document === 'undefined' || document.getElementById('dsh-pages-style')) return
        const el = document.createElement('style')
        el.id = 'dsh-pages-style'
        el.textContent = CSS
        document.head.appendChild(el)
      } catch (_) { /* 没有 document（测试里）就算了 */ }
    }

    function makeT(ctx) {
      const loc = ctx && ctx.locale
      return (k, vars) => {
        let s = ''
        try { if (loc && typeof loc.t === 'function') s = loc.t(NS + '.' + k) } catch (_) { s = '' }
        if (!s || s === NS + '.' + k) s = ZH[k] || k
        if (vars) for (const [name, v] of Object.entries(vars)) s = s.replace('{' + name + '}', String(v))
        return s
      }
    }

    // ── 深浅色：DSH 深色时 body 上有 data-ds-dark-theme（「跟随系统」时也是算好的结果）──

    const themeStore = (() => {
      const subs = new Set()
      let cur = 'light'
      let started = false
      const read = () => {
        try {
          return document.body.hasAttribute('data-ds-dark-theme') || document.documentElement.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
        } catch (_) { return 'light' }
      }
      const start = () => {
        if (started || typeof document === 'undefined' || typeof MutationObserver === 'undefined' || !document.body) return
        started = true
        cur = read()
        const mo = new MutationObserver(() => {
          const next = read()
          if (next === cur) return
          cur = next
          subs.forEach((f) => f(next))
        })
        mo.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
      }
      return {
        get: () => { start(); return started ? cur : read() },
        sub: (f) => { start(); subs.add(f); return () => subs.delete(f) },
      }
    })()

    function useTheme() {
      const [theme, setTheme] = useState(themeStore.get)
      useEffect(() => themeStore.sub(setTheme), [])
      return theme
    }

    // ── 从工具块里读东西 ──────────────────────────────────────────────────────

    /** 读一个参数：优先用宿主的懒读器（生成中也能读到一半），不行就解析原始 JSON */
    function argText(block, key) {
      if (!block) return ''
      try {
        const a = block.args
        if (a && typeof a.text === 'function') {
          const v = a.text(key)
          if (typeof v === 'string') return v
        }
      } catch (_) { /* 换下一种 */ }
      try {
        const raw = block.argsRaw || (block.call && block.call.argsRaw) || ''
        if (raw) {
          const o = JSON.parse(raw)
          if (o && typeof o[key] === 'string') return o[key]
        }
      } catch (_) { /* 还没写完的 JSON 解析不了 */ }
      return ''
    }

    function resultText(block) {
      if (!block) return ''
      if (Array.isArray(block.content)) return block.content.map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n')
      return String(block.output || block.text || '')
    }

    /** 结果最后一行是 /dsh-pages/page?id=…&v=…&h=… → { id, v, h }（原型的结果没有 v，当最新版；h 是体检量的嵌入高度，没体检就没有） */
    function pageRefOf(block) {
      // 只认最后一行、整行都得对上：标题里写了别的页面地址也不会认错；改名前（dsh-artifacts）的结果也认
      const lines = resultText(block).split('\n').map((x) => x.trim()).filter(Boolean)
      const m = /^\/dsh-(?:pages|artifacts)\/page\?id=([a-z0-9]{6,16}-[a-f0-9]{8})(?:&v=(\d+))?(?:&h=(\d+))?$/.exec(lines[lines.length - 1] || '')
      return m ? { id: m[1], v: m[2] ? Number(m[2]) : 0, h: m[3] ? Number(m[3]) : 0 } : null
    }
    function pageIdOf(block) {
      const r = pageRefOf(block)
      return r ? r.id : ''
    }

    function fmtSize(n) {
      if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
      if (n >= 1024) return (n / 1024).toFixed(1) + ' KB'
      return n + ' B'
    }

    function fmtTime(iso) {
      const d = new Date(iso)
      if (isNaN(d.getTime())) return ''
      const now = new Date()
      const pad = (x) => String(x).padStart(2, '0')
      if (d.toDateString() === now.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes())
      return (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/') + (d.getMonth() + 1) + '/' + d.getDate()
    }

    function urlOf(id, v, theme) {
      return ROUTE + '?id=' + encodeURIComponent(id) + (v ? '&v=' + v : '') + (theme ? '&theme=' + theme : '')
    }

    // 回的不是 JSON（路由没挂上、被代理拦了）也给一句看得懂的错
    function readReply(r) {
      return r.json().catch(() => null).then((b) => (r.ok && b ? b : Promise.reject(new Error((b && b.error) || 'HTTP ' + r.status))))
    }
    function getJson(url) {
      return fetch(url, { credentials: 'same-origin' }).then(readReply)
    }
    function postJson(url, body) {
      return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(readReply)
    }

    // ── 发给 AI / 交给设计台 ─────────────────────────────────────────────────

    // sessions、uiWorkspace 都是可选注入：不写进顶层 exports.inject，老版 DSH 没有时照样能加载；
    // 也不直接读 ctx 上的属性（Cordis 4.2 对没注入的服务严格报错）
    let sessionsRef = null
    let workspaceRef = null
    let sidebarRightRef = null

    function bindOptional(ctx) {
      if (!ctx) return
      if (ctx.sidebarRight) {
        const sr = ctx.sidebarRight
        sidebarRightRef = sr
        if (typeof ctx.effect === 'function') ctx.effect(() => () => { if (sidebarRightRef === sr) sidebarRightRef = null }, 'dsh-pages: sidebarRight ref')
      }
      if (typeof ctx.inject !== 'function') return
      try {
        ctx.inject(['sessions'], (scope) => {
          const s = (scope && scope.sessions) || null
          sessionsRef = s
          if (scope && typeof scope.effect === 'function') scope.effect(() => () => { if (sessionsRef === s) sessionsRef = null }, 'dsh-pages: sessions ref')
        })
      } catch (_) { /* 没有这个服务：页面里的按钮发不出去 */ }
      try {
        ctx.inject(['uiWorkspace'], (scope) => {
          const w = (scope && scope.uiWorkspace) || null
          workspaceRef = w
          if (scope && typeof scope.effect === 'function') scope.effect(() => () => { if (workspaceRef === w) workspaceRef = null }, 'dsh-pages: uiWorkspace ref')
        })
      } catch (_) { /* 没有这个服务：侧栏拿不到会话时就没法发消息 */ }
    }

    /** 槽位没给会话 id 时：优先读官方 sidebarRight.mounted（屏幕当前会话），再兜底其它来源 */
    function currentSid() {
      try {
        const mounted = sidebarRightRef && sidebarRightRef.mounted
        const id = mounted && typeof mounted.getSnapshot === 'function' ? mounted.getSnapshot() : ''
        if (typeof id === 'string' && id) return id
      } catch (_) { /* 换下一种 */ }
      try {
        const list = sessionsRef && sessionsRef.list
        const snap = list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null
        if (snap && typeof snap.current === 'string' && snap.current) return snap.current
      } catch (_) { /* 换下一种 */ }
      try {
        const snap = workspaceRef && typeof workspaceRef.getSnapshot === 'function' ? workspaceRef.getSnapshot() : null
        const id = snap && (snap.current || snap.sessionId || snap.sid)
        if (typeof id === 'string' && id) return id
      } catch (_) { /* 都没有就算了 */ }
      return ''
    }

    /** 父页独立做文本规范化与截断，绝不信任 iframe 传来的原始串 */
    function cleanActionText(text) {
      return String(text == null ? '' : text)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim()
        .slice(0, 4000)
        .replace(/[\uD800-\uDBFF]$/, '')
    }

    /** 给每个 iframe 生成一次性握手口令，只有经 runtime 真实点击核验后才带得出 */
    function makeToken() {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          const b = new Uint8Array(16)
          crypto.getRandomValues(b)
          return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
        }
      } catch (_) { /* 退回随机数 */ }
      return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
    }

    /** 加上明确来源前缀，让模型始终分得清「页面按钮回传」和「用户直接打字」 */
    function formatAction(t, title, text) {
      const clean = cleanActionText(text)
      if (!clean) return ''
      const name = String(title || '').replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80)
      const prefix = name ? t('actionPrefix', { title: name }) : t('actionPrefixPlain')
      return prefix + clean
    }

    /**
     * 把页面里点出来的那段话发给当前会话的 AI；成功返回 true，失败抛错（nosession 的错界面自己换成一句话）。
     * 先走会话作用域里的 conversation 服务（DSH 0.2.2 / 0.2.3 都有），取不到再走会话绑定上的 prompt。
     */
    function sendToAi(sid, text) {
      const msg = String(text || '').trim()
      if (!msg) return Promise.reject(Object.assign(new Error('empty'), { code: 'empty' }))
      const id = sid || currentSid()
      const s = sessionsRef
      if (!id || !s) return Promise.reject(Object.assign(new Error('no session'), { code: 'nosession' }))
      try {
        const scope = typeof s.scope === 'function' ? s.scope(id) : null
        const conv = scope && typeof scope.get === 'function' ? scope.get('conversation') : null
        if (conv && typeof conv.send === 'function') return Promise.resolve(conv.send(msg)).then(() => true)
      } catch (_) { /* 换下一种 */ }
      try {
        const b = typeof s.binding === 'function' ? s.binding(id) : null
        const face = b && (typeof b.prompt === 'function' ? b : b.session && typeof b.session.prompt === 'function' ? b.session : null)
        if (face) {
          return Promise.resolve(face.prompt([{ type: 'text', text: msg }], 'queue')).then((r) => {
            if (r && r.ok === false) throw new Error((r.error && (r.error.message || r.error.code)) || 'rejected')
            return true
          })
        }
      } catch (e) { return Promise.reject(e) }
      return Promise.reject(Object.assign(new Error('no send'), { code: 'nosend' }))
    }

    /** 发不出去时给用户看的一句话 */
    function sendError(t, e) {
      if (e && e.code === 'nosession') return t('noSession')
      if (e && e.code === 'nosend') return t('noSend')
      return t('sendFail', { n: (e && e.message) || '' })
    }

    /** 整页 HTML（不带塞进去的小脚本）→ UTF-8 Base64：按块编码，中文不会炸、页面再大也不溢出调用栈 */
    function toBase64(text) {
      if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
        const bytes = new TextEncoder().encode(text)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
        return btoa(bin)
      }
      return btoa(unescape(encodeURIComponent(text)))
    }

    /** 交给设计台时给这一屏起的名字：去掉路径分隔符和控制字符，太长截掉 */
    function safeName(title) {
      const s = String(title || '').replace(/[\\/\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
      return s || 'page'
    }

    function fetchPageHtml(id, v) {
      const url = ROUTE + '?id=' + encodeURIComponent(id) + (v ? '&v=' + v : '') + '&download=1'
      return fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
    }

    // 探测到设计台的结果：只永久缓存 true；没装或网络抖动时不锁死 false，下次打开侧栏还能重新探
    let studioState = null
    let studioProbe = null
    function probeStudio() {
      if (studioState === true) return Promise.resolve(true)
      if (studioProbe) return studioProbe
      studioProbe = fetch(STUDIO_API + 'state?session=', { credentials: 'same-origin' })
        .then((r) => (r.status === 404 ? false : r.json().then(() => true, () => false)))
        .catch(() => false)
        .then((ok) => { if (ok) studioState = true; studioProbe = null; return ok })
      return studioProbe
    }
    const studioOn = () => studioState === true
    const resetStudioProbe = () => { studioState = null; studioProbe = null }

    // ── 页面框 ────────────────────────────────────────────────────────────────

    // 开着的页面框，按页面 id 分：一处改了 localStorage，别处（对话里 / 右侧栏）跟上
    const liveFrames = new Map()
    // 还没存进 DSH 的改动（按页面 id 攒着，合成一条）：{ ops, timer }
    const pendingState = new Map()

    /** 两份改动合成一份：b 在 a 之后 */
    function mergeOps(a, b) {
      if (!a || b.clear) return { clear: !!b.clear, set: { ...(b.set || {}) }, del: [...(b.del || [])] }
      const set = { ...a.set }
      const del = new Set(a.del)
      for (const k of b.del || []) { delete set[k]; del.add(k) }
      for (const [k, v] of Object.entries(b.set || {})) { set[k] = v; del.delete(k) }
      return { clear: a.clear, set, del: [...del] }
    }

    // 一页只留一份在途改动和一份待发增量。普通 flush 不提前取走下一批，
    // 否则上一批失败后无法合并，旧的重试会反过来覆盖新值。
    const savingState = new Map()
    const writer = makeToken()
    let stateSeq = 0

    const failedStates = new Set()
    const stateListeners = new Set()
    function markFailed(id, failed) {
      if (failedStates.has(id) === failed) return
      if (failed) failedStates.add(id)
      else failedStates.delete(id)
      for (const notify of stateListeners) notify(id)
    }
    function SaveWarning({ id, t }) {
      const [failed, setFailed] = useState(() => failedStates.has(id))
      useEffect(() => {
        const notify = (page) => { if (page === id) setFailed(failedStates.has(id)) }
        stateListeners.add(notify)
        notify(id)
        return () => stateListeners.delete(notify)
      }, [id])
      return failed ? h('div', { className: 'dsp-note err', role: 'alert' },
        h('span', null, t('unsaved')),
        h('button', { className: 'dsp-btn', type: 'button', onClick: () => flushState(id) }, t('retrySave'))) : null
    }

    function flushState(id, keepalive = false, resume = false) {
      const active = savingState.get(id)
      const p = pendingState.get(id)
      // 关窗无法等回应。连同尚未确认的键一起发，服务端按 (页面、writer、seq) 去重、拒绝倒序。
      // 从后退缓存回来时，重发仍悬着的 keepalive，别让后续编辑一直等它。
      const replace = active && (keepalive ? !active.keepalive || p : resume && active.keepalive)
      if (active && !replace) {
        if (p) { clearTimeout(p.timer); active.drain = true }
        return active.done
      }
      if (!p && !active) return Promise.resolve(true)
      if (p) { clearTimeout(p.timer); pendingState.delete(id) }
      const ops = active && p ? mergeOps(active.ops, p.ops) : (p || active).ops
      const batch = { ops, keepalive, tries: (p || active).tries || 0, drain: false }
      savingState.set(id, batch)
      async function send() {
        let failed = false
        try {
          await readReply(await fetch(API + 'state', {
            method: 'POST', credentials: 'same-origin', keepalive,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, ops, writer, seq: ++stateSeq }),
          }))
        } catch (e) {
          failed = true
          console.warn('[dsh-pages] 页面存的东西没存上', e)
        }
        // 被更新的累积请求接管了：旧回调绝不能再安排一次重试或修改提示。
        if (savingState.get(id) !== batch) return false
        savingState.delete(id)
        const next = pendingState.get(id)
        if (failed) {
          if (next) clearTimeout(next.timer)
          const back = { ops: next ? mergeOps(ops, next.ops) : ops, tries: batch.tries + 1, timer: 0 }
          pendingState.set(id, back)
          if (back.tries >= 3) {
            // 停止自动重试，不丢改动；用户可手动重试或继续编辑。
            back.tries = 0
            markFailed(id, true)
            return false
          }
          if (!batch.drain || !next) back.timer = setTimeout(() => flushState(id), 3000)
        } else markFailed(id, false)
        if (batch.drain && next) return flushState(id)
        return !failed
      }
      batch.done = send()
      return batch.done
    }
    function flushAllState(keepalive) {
      for (const id of new Set([...pendingState.keys(), ...savingState.keys()])) flushState(id, keepalive, !keepalive)
    }
    try {
      window.addEventListener('pagehide', () => flushAllState(true))
      window.addEventListener('pageshow', (e) => { if (e.persisted) flushAllState(false) })
    } catch (_) { /* 测试里没有 window */ }

    function saveState(id, ops, from) {
      for (const f of liveFrames.get(id) || []) {
        const w = f.current && f.current.contentWindow
        if (f !== from && w) try { w.postMessage({ type: 'dsp-state-sync', ops }, '*') } catch (_) { /* 已经卸了 */ }
      }
      // 连着改：攒一会儿合成一条再存；页面框卸掉、窗口关掉时马上存
      const p = pendingState.get(id) || { ops: null, timer: 0 }
      p.ops = mergeOps(p.ops, ops)
      clearTimeout(p.timer)
      p.timer = setTimeout(() => flushState(id), 300)
      pendingState.set(id, p)
    }

    function opsOf(d) {
      const o = d && d.ops
      if (!o || typeof o !== 'object') return null
      const set = {}
      if (o.set && typeof o.set === 'object') for (const [k, v] of Object.entries(o.set)) if (typeof v === 'string') set[k] = v
      return { clear: o.clear === true, set, del: Array.isArray(o.del) ? o.del.map(String) : [] }
    }

    /**
     * 载一页的 iframe：src 只用挂上时的深浅色，之后 DSH 切换时发消息过去（不重载、页面里的状态不丢）。
     * onSize：页面报上内容高度时调用。
     */
    function Frame(props) {
      const { id, v, theme, onSize } = props
      const ref = useRef(null)
      const [first] = useState(theme)
      const themeRef = useRef(theme)
      themeRef.current = theme
      const sizeRef = useRef(onSize)
      sizeRef.current = onSize
      const actionRef = useRef(props.onAction)
      actionRef.current = props.onAction
      // 页面自己跳走（改 location、meta refresh）：载入次数对不上就拉回这一页，别的网站不留在对话里；最多拉三次
      const nav = useRef({ expect: 1, resets: 0 })
      // 每次预期载入发一枚一次性握手口令给 runtime 闭包；页面若私自跳走立刻作废，外部页永远发不出 dsp-action
      const actionTokenRef = useRef('')
      const lastActionAtRef = useRef(-Infinity)
      const send = () => {
        const w = ref.current && ref.current.contentWindow
        if (w) try { w.postMessage({ type: 'dsp-theme', theme: themeRef.current }, '*') } catch (_) { /* 已经卸了 */ }
      }
      const sendToken = () => {
        const w = ref.current && ref.current.contentWindow
        if (!w || props.ariaHidden) return
        const tok = makeToken()
        actionTokenRef.current = tok
        try { w.postMessage({ type: 'dsp-action-token', token: tok }, '*') } catch (_) { /* 已经卸了 */ }
      }
      // 别处改过数据、这一框的页面没跟上：先把攒着的、正在存的都存进 DSH，再整页重载（载进来就是新的）。
      // 一次只重载一轮、两秒最多一次（页面狂发也一样）；没存上就先不重载，免得载进来旧的
      const reload = useRef(null)
      const lastReload = useRef(0) // 上次重载的时间；正在等存的时候是 -1
      reload.current = () => {
        const t = lastReload.current
        if (t < 0 || Date.now() - t < 2000) return
        lastReload.current = -1
        // 重载开始立刻作废旧口令；慢重载被新重载打断时不叠加 expect 额度
        actionTokenRef.current = ''
        flushState(id).then((ok) => {
          lastReload.current = Date.now()
          if (!ok || !ref.current) return
          nav.current.expect = 1
          ref.current.src = urlOf(id, v, themeRef.current)
        })
      }
      useEffect(send, [theme])
      useEffect(() => {
        if (typeof window === 'undefined') return
        const on = (e) => {
          const f = ref.current
          if (!f || e.source !== f.contentWindow) return
          const d = e.data
          if (d && d.type === 'dsp-size' && typeof d.h === 'number' && sizeRef.current) sizeRef.current(d.h)
          if (d && d.type === 'dsp-reload' && !props.ariaHidden) reload.current()
          // 页面里的按钮点了一下：严格校验握手口令 + 父页节流 + 清洗截断（缩略图不算用户在用）
          if (d && d.type === 'dsp-action' && typeof d.text === 'string' && !props.ariaHidden && actionRef.current) {
            const tok = actionTokenRef.current
            const now = Date.now()
            if (tok && typeof d.token === 'string' && d.token === tok && now - lastActionAtRef.current >= 600) {
              const clean = cleanActionText(d.text)
              if (clean) {
                lastActionAtRef.current = now
                actionRef.current(clean, typeof d.label === 'string' ? d.label.slice(0, 80) : '')
              }
            }
          }
          // 缩略图里跑的页面不算用户在用，不存
          const ops = d && d.type === 'dsp-state' && !props.ariaHidden ? opsOf(d) : null
          if (ops) saveState(id, ops, ref)
        }
        window.addEventListener('message', on)
        const set = liveFrames.get(id) || new Set()
        set.add(ref)
        liveFrames.set(id, set)
        return () => {
          window.removeEventListener('message', on)
          set.delete(ref)
          if (!set.size && liveFrames.get(id) === set) liveFrames.delete(id)
          // 页面框卸掉了（滚走、关掉右侧栏、换版本）：攒着的改动马上存，下次打开就是新的
          flushState(id)
        }
      }, [id])
      return h('iframe', {
        ref,
        src: urlOf(id, v, first),
        title: props.title,
        sandbox: SANDBOX,
        className: props.className,
        style: { colorScheme: theme, ...(props.style || {}) },
        loading: props.loading,
        scrolling: props.scrolling,
        tabIndex: props.tabIndex,
        'aria-hidden': props.ariaHidden,
        onLoad: () => {
          const n = nav.current
          if (n.expect > 0) n.expect--
          else {
            // 页面擅自跳走：立刻作废口令；前 3 次拉回原页，超过后外部页也不会拿到新口令
            actionTokenRef.current = ''
            if (n.resets < 3 && ref.current) {
              n.resets++
              n.expect = 1
              console.warn('[dsh-pages] 页面自己跳走了，拉回来')
              ref.current.src = urlOf(id, v, themeRef.current)
              return
            }
            return
          }
          // 重载过也按现在的深浅色，并下发新的握手口令
          send()
          sendToken()
          if (props.onLoad) props.onLoad()
        },
      })
    }

    // ── 对话里 ────────────────────────────────────────────────────────────────

    function PageIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
        h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 2 }),
        h('path', { d: 'M2 5.5h12M5 8.5h3.5M5 11h6' }))
    }

    function GuideIcon(props) {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', width: 26, height: 26, ...props },
        h('rect', { x: 3, y: 3.5, width: 18, height: 17, rx: 2.5 }),
        h('path', { d: 'M3 8h18M7 12h5M7 15.5h10' }))
    }

    /** 缩略图：iframe 按 THUMB_W 宽排版，按卡片实际宽度缩小 */
    function Thumb(props) {
      const box = useRef(null)
      const [scale, setScale] = useState(0.5)
      useEffect(() => {
        const el = box.current
        if (!el || typeof ResizeObserver === 'undefined') return
        const fit = () => { const w = el.clientWidth; if (w > 0) setScale(w / THUMB_W) }
        fit()
        const ro = new ResizeObserver(fit)
        ro.observe(el)
        return () => ro.disconnect()
      }, [])
      return h('div', { className: 'dsp-thumb', ref: box },
        h(Frame, {
          id: props.id,
          v: props.v,
          theme: props.theme,
          title: props.title,
          loading: 'lazy',
          scrolling: 'no',
          tabIndex: -1,
          ariaHidden: true,
          style: { width: THUMB_W + 'px', height: Math.ceil(THUMB_H / scale) + 'px', transform: 'scale(' + scale + ')' },
        }))
    }

    function thumbUrl(id, v, theme) {
      return API + 'thumb?id=' + encodeURIComponent(id) + '&v=' + v + '&theme=' + theme
    }

    /** 卡片上的缩略图：先用体检时截好的图（不用跑页面）；没有（没体检 / 老页面）再用活的 */
    function CardThumb(props) {
      const [failed, setFailed] = useState(!props.v)
      if (failed) return h(Thumb, props)
      return h('div', { className: 'dsp-thumb' },
        h('img', { className: 'dsp-shot', src: thumbUrl(props.id, props.v, props.theme), alt: '', onError: () => setFailed(true) }))
    }

    function PageCard(props) {
      const { block, t, open } = props
      const phase = props.phase || (block && 'kind' in block ? 'result' : block && block.phase) || 'preparing'
      const title = argText(block, 'title') || t('page')
      if (phase !== 'result') {
        const n = argText(block, 'html').length
        return h('div', { className: 'dsp-card', style: { cursor: 'default' }, 'aria-busy': true },
          h('div', { className: 'dsp-head' },
            h('span', { className: 'dsp-icon' }, h(PageIcon)),
            h('span', { className: 'dsp-titles' },
              h('div', { className: 'dsp-title' }, title),
              h('div', { className: 'dsp-sub' }, n ? t('writing') + ' ' + t('written', { n: fmtSize(n) }) : t('writing')))),
          h('div', { className: 'dsp-skel' },
            h('div', { className: 'dsp-bar', style: { width: '45%', height: 18 } }),
            h('div', { className: 'dsp-bar', style: { width: '90%' } }),
            h('div', { className: 'dsp-bar', style: { width: '80%' } }),
            h('div', { className: 'dsp-bar', style: { width: '60%' } })))
      }
      if (block.isError) {
        const msg = (block.error && (block.error.message || block.error)) || resultText(block) || ''
        return h('div', { className: 'dsp-err' }, t('failed') + (msg ? '：' + String(msg).slice(0, 200) : ''))
      }
      const ref = pageRefOf(block)
      if (!ref) return h('div', { className: 'dsp-err' }, t('noId'))
      // 写好了：页面挂在回复正下方（TurnTail），工具组里只留一行，展开「已完成」时不重复
      return h('button', { className: 'dsp-row', type: 'button', title: t('openRight'), onClick: () => open(ref.id, ref.v, title, props.sid) },
        h('span', { className: 'dsp-icon' }, h(PageIcon)),
        h('span', null, title + (ref.v > 1 ? ' · v' + ref.v : '') + ' · ' + t('openRight')))
    }

    /** card：标题 + 活的缩略图，点一下到右侧 */
    function ReadyCard(props) {
      const { id, v, title, t, open } = props
      const theme = useTheme()
      const go = () => open(id, v, title, props.sid)
      return h('div', {
        className: 'dsp-card',
        role: 'button',
        tabIndex: 0,
        title: t('open'),
        onClick: go,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } },
      },
        h('div', { className: 'dsp-head' },
          h('span', { className: 'dsp-icon' }, h(PageIcon)),
          h('span', { className: 'dsp-titles' },
            h('div', { className: 'dsp-title' }, title),
            h('div', { className: 'dsp-sub' }, v > 1 ? t('page') + ' · v' + v : t('page'))),
          h('span', { className: 'dsp-go' }, t('open') + ' →')),
        h(CardThumb, { id, v, title, theme }))
    }

    // 每页每版上次量到的高度：对话滚走再滚回来（重新挂上）时直接用，不跳
    const heights = new Map()

    /** 可信父界面确认条：展示待发送原文，必须由用户在 DSH 父界面点确认才真正发给 AI */
    function ActionConfirm(props) {
      const { pending, t, onConfirm, onCancel } = props
      if (!pending) return null
      return h('div', { className: 'dsp-note dsp-confirm', role: 'region', 'aria-label': t('pendingSend') },
        h('div', { className: 'dsp-confirm-head' },
          h('span', null, t('pendingSend')),
          h('button', { className: 'dsp-btn primary', type: 'button', onClick: onConfirm }, t('confirmSend')),
          h('button', { className: 'dsp-btn', type: 'button', onClick: onCancel }, t('cancel'))),
        h('pre', { className: 'dsp-confirm-body' }, pending.text))
    }

    /** inline：页面直接嵌在对话里，高度跟着内容 */
    function InlinePage(props) {
      const { id, v, title, t, open } = props
      const sid = props.sid || ''
      const theme = useTheme()
      const key = id + ':' + v
      // 先用上次量到的，再用体检量的，都没有才用默认高度；页面载好报上实际高度再改
      const [frameH, setFrameH] = useState(() => heights.get(key) || (props.h > 0 ? Math.max(MIN_H, Math.min(HARD_H, props.h)) : INIT_H))
      // 页面载好（报上高度或 load）之前盖一层骨架，不露白框
      const [ready, setReady] = useState(() => heights.has(key))
      const [expanded, setExpanded] = useState(false)
      // 页面发来的待确认原文（必须由用户在可信父界面点确认才发，杜绝任何页面脚本自动发消息）
      const [pending, setPending] = useState(null)
      // 页面里的按钮点了：发给 AI 的反馈，{ busy } | { text } | { error }
      const [tip, setTip] = useState(null)
      useEffect(() => { setPending(null) }, [id, v, sid])
      useEffect(() => {
        if (!tip || tip.busy) return
        const timer = setTimeout(() => setTip(null), 4000)
        return () => clearTimeout(timer)
      }, [tip])
      const act = (text, label) => {
        const clean = cleanActionText(text)
        if (!clean) return
        // 确认条开着时锁定原文，绝不允许页面在用户点击前用新消息悄悄偷换内容
        setPending((cur) => {
          if (cur) return cur
          setTip(null)
          return { text: clean, label }
        })
      }
      const confirmSend = () => {
        if (!pending) return
        const msg = formatAction(t, title, pending.text)
        setPending(null)
        if (!msg) return
        setTip({ busy: true })
        sendToAi(sid, msg).then(() => setTip({ text: t('sent') }), (e) => setTip({ error: sendError(t, e) }))
      }
      const st = useRef({ cur: frameH, delta: 0, grow: 0, frozen: false })
      const onSize = (n) => {
        setReady(true)
        const s = st.current
        if (s.frozen) return
        const want = Math.max(MIN_H, Math.min(HARD_H, Math.ceil(n)))
        const d = want - s.cur
        if (Math.abs(d) < 2) return
        // 跟着视口长的页面（100vh 再加边距）：每撑开一次就多出同样一截，连着三次就不再跟
        if (d > 0 && Math.abs(d - s.delta) < 2) {
          if (++s.grow >= 3) { s.frozen = true; return }
        } else s.grow = 0
        s.delta = d
        s.cur = want
        heights.set(key, want)
        setFrameH(want)
      }
      const tall = frameH > COLLAPSE_AT
      const clip = tall && !expanded
      const box = useRef(null)
      const toggle = () => {
        // 收起时页面顶部可能已经滚出屏幕：滚回来，不然人就找不到刚才看的页面了
        if (expanded && box.current && box.current.scrollIntoView) try { box.current.scrollIntoView({ block: 'nearest' }) } catch (_) { /* 老浏览器 */ }
        setExpanded(!expanded)
      }
      return h('div', { className: 'dsp-inline', ref: box },
        h('div', { className: 'dsp-ihead' },
          h('span', { className: 'dsp-icon' }, h(PageIcon)),
          h('span', { className: 'dsp-ititle', title }, title),
          v > 1 ? h('span', { className: 'dsp-ver' }, 'v' + v) : null,
          h('span', { className: 'dsp-sp' }),
          tall ? h('button', { className: 'dsp-btn', type: 'button', 'aria-expanded': expanded, onClick: toggle }, expanded ? t('collapse') : t('expand')) : null,
          h('button', { className: 'dsp-btn', type: 'button', title: t('openRight'), 'aria-label': t('openRight'), onClick: () => open(id, v, title, sid) },
            h('span', { className: 'dsp-long' }, t('openRight') + ' '), '↗')),
        h(SaveWarning, { id, t }),
        h(ActionConfirm, { pending, t, onConfirm: confirmSend, onCancel: () => setPending(null) }),
        tip ? h('div', { className: 'dsp-note' + (tip.error ? ' err' : ''), role: 'status' },
          h('span', null, tip.busy ? t('sending') : tip.error || tip.text)) : null,
        h('div', { className: 'dsp-ibody' + (clip ? ' clip' : ''), style: clip ? { maxHeight: COLLAPSED_H + 'px' } : undefined },
          h(Frame, {
            id,
            v,
            theme,
            title,
            className: 'dsp-frame',
            scrolling: frameH >= HARD_H ? 'auto' : 'no',
            style: { height: frameH + 'px' },
            onSize,
            onAction: act,
            onLoad: () => setReady(true),
          }),
          ready ? null : h('div', { className: 'dsp-loading', 'aria-hidden': true },
            h('div', { className: 'dsp-bar', style: { width: '40%', height: 18 } }),
            h('div', { className: 'dsp-bar', style: { width: '85%' } }),
            h('div', { className: 'dsp-bar', style: { width: '70%' } })),
          clip ? h('button', { className: 'dsp-more', type: 'button', onClick: () => setExpanded(true) }, t('expandAll')) : null))
    }

    // ── 回合尾巴：这一回合做出的页面，挂在回复正下方 ─────────────────────────────

    function argsOf(argsRaw) {
      try {
        const o = typeof argsRaw === 'string' ? JSON.parse(argsRaw || '{}') : argsRaw
        return {
          title: o && typeof o.title === 'string' ? o.title : '',
          display: o && o.display === 'card' ? 'card' : 'inline',
        }
      } catch (_) { return { title: '', display: 'inline' } }
    }

    /**
     * 按回合收集 show_page 的成功结果（只记数据，不出视图节点）。
     * 同一回合改了同一页几次（体检后修了再调）只留最后一版。
     * 会话回放时同样走一遍，所以重开 DSH、翻旧会话，页面照样在。
     */
    const pagesTurnDefinition = {
      kind: TURN_KEY,
      match: (event) => {
        const turn = event && event.data && event.data.turn
        if (turn === undefined) return null
        if (event.type === 'turn/start') return { id: String(turn), role: 'start' }
        if (event.type === 'tool/call' && (event.data.name === TOOL || event.data.name === 'run_code')) return { id: String(turn), role: 'update' }
        // 只认原样追加进来的结果；压缩上下文时替换进来的副本不算，不然页面会出两遍
        if (event.type === 'tool/result' && (event.surfaceOp === undefined || event.surfaceOp === 'append')) return { id: String(turn), role: 'update' }
        return null
      },
      start: (_context, match) => ({ turn: match.event.data.turn, calls: new Map(), programs: [], pages: [] }),
      update: (context, match) => {
        const state = context.state
        const ev = match.event
        if (ev.type === 'tool/call') {
          if (ev.data.name === 'run_code') {
            const id = ev.data.callId
            return typeof id !== 'string' || state.programs.includes(id) ? state : { ...state, programs: [...state.programs, id] }
          }
          const calls = new Map(state.calls)
          calls.set(String(ev.data.callId), argsOf(ev.data.arguments))
          return { ...state, calls }
        }
        if (ev.type !== 'tool/result') return state
        const message = ev.data && ev.data.message
        const callId = String((message && message.source && message.source.callId) || '')
        const call = state.calls.get(callId)
        if (!call || !message || message.isError === true) return state
        const ref = pageRefOf({ content: message.content })
        if (!ref) return state
        const old = state.pages.find((p) => p.id === ref.id)
        if (old && old.v >= ref.v) return state
        const page = { id: ref.id, v: ref.v, h: ref.h, title: call.title, display: call.display, seq: ev.seq, callId }
        return { ...state, pages: [...state.pages.filter((p) => p.id !== ref.id), page] }
      },
      buildLocationData: (context, scope, previous) => {
        if (scope !== 'turn' || context.state === undefined) return null
        const st = context.state
        if (previous && previous.kind === 'turn' && previous.turn === st.turn && previous.key === TURN_KEY && previous.value.pages === st.pages && previous.value.programs === st.programs) return previous
        return { kind: 'turn', turn: st.turn, key: TURN_KEY, value: { pages: st.pages, programs: st.programs } }
      },
    }

    // PTC settlements carry an explicit rootCallId but no turn. Join them to
    // their durable run_code start and publish under a root-specific key.
    // Neither response text from the parent program nor any other tool can
    // masquerade as a Pages result, even when several programs share a turn.
    const programKey = (id) => TURN_KEY + ':ptc:' + id
    const pagesProgramDefinition = {
      kind: TURN_KEY + ':ptc',
      match: (event) => {
        const d = event && event.data
        if (!d) return null
        if (event.type === 'tool/call' && d.name === 'run_code' && typeof d.callId === 'string' && Number.isInteger(d.turn))
          return { id: d.callId, role: 'start' }
        if (event.type === 'tool/ptc-dispatch' && d.name === TOOL && d.isError === false && typeof d.rootCallId === 'string' && typeof d.subCallId === 'string')
          return { id: d.rootCallId, role: 'update' }
        return null
      },
      start: (_ctx, m) => ({ turn: m.event.data.turn, id: m.event.data.callId, pages: [] }),
      update: ({ state }, { event }) => {
        const d = event.data
        if (event.type !== 'tool/ptc-dispatch' || d.rootCallId !== state.id) return state
        const ref = pageRefOf({ content: d.content })
        if (!ref) return state
        const old = state.pages.find((p) => p.id === ref.id)
        if (old && old.v >= ref.v) return state
        const call = argsOf(d.arguments)
        return { ...state, pages: [...state.pages.filter((p) => p.id !== ref.id), {
          ...ref, ...call, seq: event.seq, callId: d.subCallId,
        }] }
      },
      buildLocationData: ({ state }, scope, previous) => {
        if (scope !== 'turn' || !state || !state.pages.length) return null
        if (previous && previous.value.pages === state.pages) return previous
        return { kind: 'turn', turn: state.turn, key: programKey(state.id), value: { pages: state.pages } }
      },
    }

    function TurnTail(props) {
      const { t, open } = props
      const sid = props.sid || ''
      const turn = props.turn
      const data = turn && turn.data && typeof turn.data.get === 'function' ? turn.data.get(TURN_KEY) : undefined
      const bound = (turn && turn.end && turn.end.seq) || props.seq || Number.POSITIVE_INFINITY
      const candidates = [...(data?.pages || [])]
      for (const id of data?.programs || []) {
        const program = turn.data.get(programKey(id))
        if (program) candidates.push(...program.pages)
      }
      const latest = new Map()
      for (const p of candidates.sort((a, b) => a.seq - b.seq)) {
        if (p.seq > bound || (latest.get(p.id)?.v ?? -1) >= p.v) continue
        latest.set(p.id, p)
      }
      const pages = [...latest.values()].sort((a, b) => a.seq - b.seq)
      if (!pages.length) return null
      return h('div', { className: 'dsp-tail' },
        pages.map((p) => h(p.display === 'card' ? ReadyCard : InlinePage, { key: p.id + ':' + p.v, id: p.id, v: p.v, h: p.h, title: p.title || t('page'), t, open, sid })))
    }

    // ── 右侧栏 ────────────────────────────────────────────────────────────────

    // 页面多到这个数才出搜索框
    const SEARCH_AT = 8

    /** 我的页面：最近改过的在前，点一下看那一页；多了能搜；能删（挪进回收站，点两下才删） */
    function Gallery(props) {
      const { t, pick } = props
      const theme = useTheme()
      const [list, setList] = useState(null)
      const [q, setQ] = useState('')
      const [arm, setArm] = useState('') // 点过一次「删除」的那一页，再点才真删
      const [err, setErr] = useState('')
      useEffect(() => {
        let off = false
        getJson(API + 'list').then((r) => { if (!off) setList(r.pages || []) }).catch(() => { if (!off) setList([]) })
        return () => { off = true }
      }, [])
      useEffect(() => {
        if (!arm) return
        const timer = setTimeout(() => setArm(''), 3000)
        return () => clearTimeout(timer)
      }, [arm])
      if (!list) return h('div', { className: 'dsp-empty' }, t('loading'))
      if (!list.length) return h('div', { className: 'dsp-empty' }, t('galleryEmpty'))
      const del = (p) => {
        if (arm !== p.id) return setArm(p.id)
        setArm('')
        postJson(API + 'delete', { id: p.id })
          .then(() => setList((l) => (l || []).filter((x) => x.id !== p.id)))
          .catch((e) => setErr(t('deleteFail', { n: e.message })))
      }
      const word = q.trim().toLowerCase()
      const shown = word ? list.filter((p) => String(p.title || '').toLowerCase().includes(word)) : list
      return h('div', { className: 'dsp-gallery' },
        list.length >= SEARCH_AT ? h('input', { className: 'dsp-search', type: 'search', value: q, placeholder: t('search'), 'aria-label': t('search'), onChange: (e) => setQ(e.target.value) }) : null,
        err ? h('div', { className: 'dsp-note err', role: 'status' }, h('span', null, err)) : null,
        shown.length ? h('div', { className: 'dsp-grid' },
          shown.map((p) => h('div', { key: p.id, className: 'dsp-gcell' },
            h('button', { className: 'dsp-gitem', type: 'button', title: p.title, onClick: () => pick(p) },
              h('div', { className: 'dsp-gthumb' },
                p.thumb ? h('img', { src: thumbUrl(p.id, p.v, theme), alt: '', loading: 'lazy' }) : h(GuideIcon)),
              h('div', { className: 'dsp-gname' }, p.title || t('page')),
              h('div', { className: 'dsp-gsub' }, fmtTime(p.updated) + (p.count > 1 ? ' · ' + t('count', { n: p.count }) : ''))),
            h('button', {
              className: 'dsp-gdel' + (arm === p.id ? ' arm' : ''),
              type: 'button',
              title: t('delete'),
              'aria-label': t('delete') + ' ' + (p.title || ''),
              onClick: () => del(p),
            }, arm === p.id ? t('deleteSure') : '×')))) : h('div', { className: 'dsp-empty' }, t('noMatch')))
    }

    /** 看一页：翻版本、导出、刷新、回到全部页面；页面里的按钮能发给 AI，还能整页交给设计台接着改 */
    function Viewer(props) {
      const { id, t, back } = props
      const sid = props.sid || ''
      const theme = useTheme()
      const [meta, setMeta] = useState(null)
      const [ver, setVer] = useState(props.v || 0)
      const [bust, setBust] = useState(0)
      const [menu, setMenu] = useState(false)
      const [note, setNote] = useState(null) // { busy } | { path, name } | { error }
      const [pending, setPending] = useState(null) // 待确认发给 AI 的原文：{ text, label }
      const [tip, setTip] = useState(null) // 页面回传 / 交给设计台的提示：{ busy, text } | { error }
      const [studio, setStudio] = useState(studioOn)
      const pop = useRef(null)
      // 对话里又点了一次（revision 变了，哪怕还是同一版）：回到点的那一版
      useEffect(() => { setVer(props.v || 0); setPending(null) }, [id, props.v, props.revision])
      useEffect(() => {
        if (!menu || typeof document === 'undefined') return
        const away = (e) => { if (pop.current && !pop.current.contains(e.target)) setMenu(false) }
        const esc = (e) => { if (e.key === 'Escape') setMenu(false) }
        document.addEventListener('mousedown', away, true)
        document.addEventListener('keydown', esc, true)
        return () => {
          document.removeEventListener('mousedown', away, true)
          document.removeEventListener('keydown', esc, true)
        }
      }, [menu])
      useEffect(() => {
        let off = false
        getJson(API + 'meta?id=' + encodeURIComponent(id)).then((m) => { if (!off) setMeta(m) }).catch(() => { if (!off) setMeta(null) })
        return () => { off = true }
        // 右侧栏开着时对话里又点了新版本（revision 变了）：版本列表重新取
      }, [id, bust, props.v, props.revision])
      // 装了设计台才出「用设计台精修」；只探一次，结果记在模块里
      useEffect(() => {
        let off = false
        probeStudio().then((ok) => { if (!off) setStudio(ok) })
        return () => { off = true }
      }, [])
      useEffect(() => {
        if (!tip || tip.busy) return
        const timer = setTimeout(() => setTip(null), 5000)
        return () => clearTimeout(timer)
      }, [tip])
      const versions = (meta && meta.versions) || []
      const last = versions.length ? versions[versions.length - 1].v : 0
      const cur = ver || last
      const idx = versions.findIndex((x) => x.v === cur)
      const title = (versions[idx] && versions[idx].title) || props.title || (meta && meta.title) || t('page')
      const go = (d) => { const x = versions[idx + d]; if (x) setVer(x.v) }
      const doExport = (format) => {
        setMenu(false)
        setNote({ busy: true })
        postJson(API + 'export', { id, v: cur || undefined, format, theme })
          .then((r) => setNote({ path: r.path, name: r.name }))
          .catch((e) => setNote({ error: e.message }))
      }
      // 切页面、切版本、切会话时作废旧的待确认草稿
      useEffect(() => { setPending(null) }, [id, cur, sid])
      // 页面里的按钮点了：先在可信父界面展示待发送原文，确认条开着时锁定原文不被顶替
      const act = (text, label) => {
        const clean = cleanActionText(text)
        if (!clean) return
        setPending((prev) => {
          if (prev) return prev
          setTip(null)
          return { text: clean, label }
        })
      }
      const confirmSend = () => {
        if (!pending) return
        const msg = formatAction(t, title, pending.text)
        setPending(null)
        if (!msg) return
        setTip({ busy: true, text: t('sending') })
        sendToAi(sid, msg).then(() => setTip({ text: t('sent') }), (e) => setTip({ error: sendError(t, e) }))
      }
      // 整页交给设计台：取干净的 HTML → 存进设计目录 → 让它打开这一屏 → 若未切走会话再切到设计台页签（进行中防连点）
      const refine = () => {
        if (tip && tip.busy) return
        if (!sid) return setTip({ error: t('noSession') })
        setTip({ busy: true, text: t('handing') })
        fetchPageHtml(id, cur)
          .then((html) => postJson(STUDIO_API + 'importhtml', { session: sid, name: safeName(title), files: [{ path: 'index.html', data: toBase64(html) }] }))
          .then((r) => postJson(STUDIO_API + 'open', { session: sid, target: r.target }))
          .then(() => {
            const active = currentSid()
            if (typeof props.openStudio === 'function' && (!active || active === sid)) props.openStudio()
            setTip({ text: t('handed') })
          }, (e) => setTip({ error: t('handFail', { n: (e && e.message) || '' }) }))
      }
      return h('div', { className: 'dsp-tab' },
        h('div', { className: 'dsp-tabbar' },
          h('button', { className: 'dsp-btn', type: 'button', onClick: back, title: t('all'), 'aria-label': t('all') }, '‹', h('span', { className: 'dsp-long' }, ' ' + t('all'))),
          h('b', { title }, title),
          versions.length > 1 ? h('span', { className: 'dsp-vers' },
            h('button', { className: 'dsp-btn', type: 'button', disabled: idx <= 0, onClick: () => go(-1), title: t('prev'), 'aria-label': t('prev') }, '‹'),
            h('span', null, 'v' + cur + ' / ' + versions.length),
            h('button', { className: 'dsp-btn', type: 'button', disabled: idx < 0 || idx >= versions.length - 1, onClick: () => go(1), title: t('next'), 'aria-label': t('next') }, '›')) : null,
          h('span', { className: 'dsp-pop', ref: pop },
            h('button', { className: 'dsp-btn', type: 'button', 'aria-expanded': menu, onClick: () => setMenu(!menu) }, t('exportBtn') + ' ▾'),
            menu ? h('div', { className: 'dsp-menu', role: 'menu' },
              h('button', { className: 'dsp-btn', type: 'button', role: 'menuitem', onClick: () => doExport('png') }, t('exportPng')),
              h('button', { className: 'dsp-btn', type: 'button', role: 'menuitem', onClick: () => doExport('pdf') }, t('exportPdf')),
              h('button', { className: 'dsp-btn', type: 'button', role: 'menuitem', onClick: () => doExport('html') }, t('exportHtml'))) : null),
          studio && sid ? h('button', { className: 'dsp-btn', type: 'button', disabled: !!(tip && tip.busy), title: t('refine'), onClick: refine }, t('refine')) : null,
          h('button', { className: 'dsp-btn', type: 'button', onClick: () => setBust((n) => n + 1) }, t('reload'))),
        note ? h('div', { className: 'dsp-note' + (note.error ? ' err' : ''), role: 'status' },
          h('span', null, note.busy ? t('exporting') : note.error ? t('exportFail', { n: note.error }) : t('saved', { n: note.name })),
          note.path ? h('button', { className: 'dsp-btn', type: 'button', onClick: () => postJson(API + 'reveal', { path: note.path }).catch(() => {}) }, t('reveal')) : null,
          note.busy ? null : h('button', { className: 'dsp-btn', type: 'button', onClick: () => setNote(null), 'aria-label': '×' }, '×')) : null,
        h(SaveWarning, { id, t }),
        h(ActionConfirm, { pending, t, onConfirm: confirmSend, onCancel: () => setPending(null) }),
        tip ? h('div', { className: 'dsp-note' + (tip.error ? ' err' : ''), role: 'status' },
          h('span', null, tip.error || tip.text),
          tip.busy ? null : h('button', { className: 'dsp-btn', type: 'button', onClick: () => setTip(null), 'aria-label': '×' }, '×')) : null,
        h(Frame, { key: id + ':' + cur + ':' + bust + ':' + (props.revision || 0), id, v: cur || undefined, theme, title, className: 'dsp-full', onAction: act }))
    }

    function PageTab(props) {
      const t = props.t
      const info = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
      const nav = info && info.tab && info.tab.navigation
      const params = (nav && nav.params) || {}
      const revision = (nav && nav.revision) || 0
      // 会话 id：槽位给的优先，其次是打开时带进来的，再不行就看当前选中的会话
      const sid = props.sid || props.sessionId || (typeof params.sid === 'string' ? params.sid : '') || currentSid()
      // 在这个标签页里自己点过的（全部页面 / 某一页）；对话里又点开别的页面（revision 变了）就作废
      const [sel, setSel] = useState(null)
      const cur = sel && sel.revision === revision ? sel : { id: typeof params.id === 'string' ? params.id : '', v: Number(params.v) || 0, title: params.title || '' }
      if (!cur.id) {
        return h('div', { className: 'dsp-tab' },
          h('div', { className: 'dsp-tabbar' }, h('b', null, t('gallery'))),
          h(Gallery, { t, pick: (p) => setSel({ id: p.id, v: 0, title: p.title, revision }) }))
      }
      return h(Viewer, { key: cur.id, id: cur.id, v: cur.v, title: cur.title, revision, t, sid, openStudio: props.openStudio, back: () => setSel({ id: '', revision }) })
    }

    // ── 注册 ─────────────────────────────────────────────────────────────────

    function apply(ctx) {
      ensureStyle()
      const t = makeT(ctx)
      try { ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-pages: copy') } catch (e) { console.warn('[dsh-pages] locale', e) }
      bindOptional(ctx)

      const open = (id, v, title, sid) => {
        try {
          // 没有会话 id 就不带 sid：侧栏那边 params.sid 没有时按「当前会话」算，老的调用方也照旧对得上
          const params = sid ? { id, v: v || 0, title, sid } : { id, v: v || 0, title }
          ctx.sidebarRight.openTab(KIND, { params })
        } catch (e) {
          // 右侧栏用不了（没有这个服务、窄屏布局之类）：新标签页里看整页
          console.warn('[dsh-pages] 打不开右侧栏', e)
          try { window.open(urlOf(id, v, themeStore.get()), '_blank', 'noopener') } catch (_) { /* 也开不了就算了 */ }
        }
      }

      /** 交给设计台之后马上切到它的页签 */
      const openStudio = () => {
        try { ctx.sidebarRight.openTab(STUDIO_TAB) } catch (e) { console.warn('[dsh-pages] 打不开设计台', e) }
      }

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: KIND,
        title: () => t('tabTitle'),
        guide: [{ id: 'gallery', order: 40, title: () => t('gallery'), description: () => t('guideDesc'), icon: GuideIcon }],
      }), 'dsh-pages: tab type')

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
        locale: NS,
        inject: (sessionId) => ({ t, sid: sessionId, openStudio }),
      }, PageTab)), 'dsh-pages: tab body')

      ctx.effect(() => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
        name: 'tool.call.toolview',
        key: TOOL,
        locale: NS,
        inject: (sessionId) => ({ sid: sessionId }),
      }, (props) => h(PageCard, { ...props, t, open, sid: (props && props.sid) || '' }))), 'dsh-pages: tool row')

      // 回复正下方的页面：先注册按回合收集的定义，再挂 turnTail
      try {
        if (ctx.uiConversation && ctx.uiConversation.events && typeof ctx.uiConversation.events.register === 'function') {
          ctx.effect(() => ctx.uiConversation.events.register(pagesTurnDefinition), 'dsh-pages: turn pages')
          ctx.effect(() => ctx.uiConversation.events.register(pagesProgramDefinition), 'dsh-pages: program pages')
          ctx.effect(() => ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
            name: 'conversation.chat.turnTail',
            id: 'dsh-pages',
            order: 15,
            locale: NS,
            inject: (sessionId) => ({ t, open, sid: sessionId }),
          }, TurnTail)), 'dsh-pages: turn tail')
        }
      } catch (e) { console.warn('[dsh-pages] 回复下方的页面挂不上', e) }
    }

    exports.apply = apply
    // 注意：这里是客户端**服务名**（短的），不是包名
    exports.inject = INJECT
    exports._test = { mergeOps, saveState, flushState, argText, pageIdOf, pageRefOf, PageCard, PageTab, TurnTail, InlinePage, ReadyCard, Viewer, Gallery, Frame, pagesTurnDefinition, makeT, fmtSize, sendToAi, sendError, toBase64, safeName, probeStudio, resetStudioProbe, currentSid, cleanActionText, formatAction, bindOptional }
    return module.exports
  },
})
