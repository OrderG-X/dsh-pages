/**
 * dsh-pages —— 让模型把回答做成一页网页，直接在对话里能看能用。
 *
 *   工具  show_page({ title, template?+data? | html, page_id?, display? })：存一版页面；带 page_id 就是改那一页（存成新版本，旧版留着）。
 *         常见的（报告、对比、清单、看板、时间线、学习卡片、测验、流程图、思维导图、技术路线）套模板：模型只写 data，插件排版（见 templates.js）；
 *         别的才让模型写整页 HTML，存的时候塞进同一套设计（design.js，放在 @layer 里，页面自己的样式盖得过它）。
 *         存好后在无头浏览器里体检（报错、空白、溢出、深色适配），结果一起回给模型
 *   路由  /dsh-pages/page?id=&v=&theme=：要 DSH 的登录态；回应头带 CSP sandbox，
 *         页面跑在不透明源里，碰不到 DSH 的接口和 cookie，也不能往外发请求（只能从几个 CDN 拉库和图标；别处的图片也不行）。
 *         送出去时在 <head> 最前面塞一小段脚本（runtime.js）：深浅色跟着 DSH、高度告诉外面、外部链接新窗口开
 *   接口  /dsh-pages/api/{list,meta,thumb,export,reveal,delete,state}：「我的页面」、版本、缩略图、导出、删（挪进回收站）、
 *         页面自己存的 localStorage（送页面时带上，见 runtime.js）
 *   客户端 对话里直接嵌页面 / 缩略图卡片，右侧栏看整页、翻版本、导出（见 client.js）
 *
 * 不 import 任何 @deepseek-ai/*（link 装法下解析不到），工具外壳按 dsh-tools 的产出手搓。
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { dataDir, newId, readMeta, readVersion, saveVersion, noteCheck, listPages, thumbFile, trashPage, readState, writeState, ID_RE } from './store.js'
import { injectRuntime } from './runtime.js'
import { createBrowser } from './browser.js'
import { checkPage, shootPage, printPage } from './check.js'
import { renderTemplate, templateLabel, TEMPLATES } from './templates.js'
import { withDesign } from './design.js'

export { dataDir, newId }

export const name = '@orderg-x/dsh-pages'
export const inject = ['tools', 'webServer']

export const PKG = '@orderg-x/dsh-pages'
export const TOOL = 'show_page'
export const ROUTE = '/dsh-pages/page'
export const API = '/dsh-pages/api/'
const MAX_BYTES = 2 * 1024 * 1024
const MAX_BODY = 64 * 1024
const CHECK_MS = 15000 // 体检最多等多久；超时就先回结果，不耽误模型
const START_MS = 30000 // 浏览器还没开时先等它开好（另算，最多这么久）：Windows 上头一回开要十几秒，不能吃掉体检的时间
const TOKEN_MS = 60000

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i

// 每个回应都带这个头：前端靠它分清「插件路由在回话」还是「路由根本没挂上」
const MARK = { 'X-DSH-Pages': PKG }

// 页面里能用的外部资源：常见 CDN 的库、字体、图标图片；不能 fetch / XHR / WebSocket，也不能载别处的图片、音视频
// （不然页面能把用户填的东西拼进图片地址发出去）
const CDN = 'https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com'
export const SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals'
export const CSP = [
  `sandbox ${SANDBOX}`,
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${CDN}`,
  `style-src 'unsafe-inline' ${CDN} https://fonts.googleapis.com`,
  `font-src data: ${CDN} https://fonts.gstatic.com`,
  `img-src data: blob: ${CDN}`,
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ')

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// 老页面（存的时候还没套设计）只给了一段 HTML 时套的外壳：基本排版 + 一套跟着深浅色变的颜色变量（页面里可以直接用 var(--fg) 这些）
// 新存的一段 HTML 在 withDesign 里就套成整页了，走不到这里
const BASE_STYLE = ':root{color-scheme:light dark;--fg:#1f2329;--muted:#646a73;--bg:#fff;--card:#f5f6f7;--line:#e5e6eb;--accent:#3370ff}' +
  ':root[data-theme=dark]{--fg:#e6e8eb;--muted:#9aa0a8;--bg:#18191c;--card:#232428;--line:#33353a;--accent:#6b93ff}' +
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--fg:#e6e8eb;--muted:#9aa0a8;--bg:#18191c;--card:#232428;--line:#33353a;--accent:#6b93ff}}' +
  'body{margin:0;padding:20px 24px;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6;color:var(--fg);background:var(--bg)}' +
  'a{color:var(--accent)}table{border-collapse:collapse}th,td{border-bottom:1px solid var(--line);padding:6px 10px;text-align:left}'

/** 模型只给了一段 HTML（没有 <html> / doctype）时，套一个带基本排版的外壳 */
export function wrapPage(title, html) {
  if (/<!doctype\s+html|<html[\s>]/i.test(html)) return html
  return '<!doctype html><html lang="zh"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${escapeHtml(title)}</title><style>${BASE_STYLE}</style>` +
    `</head><body>${html}</body></html>`
}

/** 存成新页面（测试和老调用用）：返回 id */
export async function savePage({ title, html }) {
  const { id } = await saveVersion({ title, html, display: 'inline' })
  return id
}

// ── 把门 ────────────────────────────────────────────────────────────────────

function ownHost(ctx) {
  try { return new URL(ctx.webServer.getOrigin()).host } catch { return '' }
}

/** Host / Sec-Fetch-Site / Origin 三道，照 DSH 自家路由的规矩（防 DNS 重绑定、跨站） */
function fenceOk(req, own) {
  const host = String(req.headers.host || '')
  if (!LOOPBACK_HOST.test(host) && !(own && host === own)) return false
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  try { return new URL(origin).host === host } catch { return false }
}

/** DSH 的 connection 服务：验登录 cookie 用的就是它。拿不到（老版本）返回 null */
function connectionOf(ctx) {
  try {
    return ctx.get('connection')
  } catch {
    return null
  }
}

function reply(res, code, text) {
  res.writeHead(code, { ...MARK, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

function json(res, code, body) {
  res.writeHead(code, { ...MARK, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(new Error('too large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { reject(new Error('bad json')) }
    })
    req.on('error', reject)
  })
}

/** 登录态 + 防跨站；不过就直接回了，返回 false */
function admit(ctx, req, res, asJson, peer) {
  const deny = (code, text) => { if (asJson) json(res, code, { error: text }); else reply(res, code, text) }
  let rejected
  if (peer !== undefined) {
    if (peer?.principal?.kind !== 'owner') rejected = 403
  } else {
    const conn = connectionOf(ctx)
    if (typeof conn?.requestRejection === 'function') rejected = conn.requestRejection(req)
    else if (conn || !LOOPBACK.has(req.socket.remoteAddress) || !fenceOk(req, ownHost(ctx))) rejected = 403
  }
  if (rejected) {
    deny(rejected, rejected === 401 ? 'unauthorized' : 'forbidden')
    return false
  }
  // 改东西的请求：只收同源发来的 JSON（跨站表单发不了 application/json）
  if (req.method === 'POST') {
    if (req.headers['sec-fetch-site'] === 'cross-site' || !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
      deny(403, 'forbidden')
      return false
    }
  }
  return true
}

const MISSING = '<!doctype html><meta charset="utf-8"><body style="font:14px system-ui,sans-serif;color:#888;text-align:center;margin:0;padding:48px 16px">页面找不到了（可能在「我的页面」里删掉了）</body>'

/** 标题 → 文件名：只留各国文字、数字、_ 和 -；Windows 的保留名（CON、NUL、COM1…）前面加 page- */
export function safeName(title) {
  const s = String(title || 'page').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page'
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? 'page-' + s : s
}

// ── 工具 ────────────────────────────────────────────────────────────────────

export function pageTool(run) {
  return {
    name: TOOL,
    description:
      '把回答做成一页网页，直接显示在对话里（能点能用），用户也能在右侧栏看整页、导出。\n' +
      '什么时候用：用户说「做成一页 / 做个页面给我看 / 用网页展示」，或者回答是对比、表格、清单 / 计划、数据图表、时间线、流程图、思维导图、技术路线 / 路线图、小工具 / 计算器、测验 / 学习卡片这类「看一页比读一段字清楚」的。' +
      '一次调用就完成：不要写文件、不要开预览、不要自己截图检查、不要加载 ui-design 技能。' +
      '只有用户要设计产品界面（网站 / App 的设计稿、海报、幻灯片），或者明确要「设计」一张好看的图当作品时，才走 ui-design 和设计工作台；在对话里快速出一张思维导图、路线图来看来用，就用这里。纯聊天、几句话能说完的不要用。\n' +
      '两种做法：\n' +
      '1. 套模板（优先）：报告、对比、清单 / 计划、数据看板、时间线、学习卡片、测验、流程图、思维导图、技术路线，传 template 和 data，只写内容；排版、配色、深浅色、手机适配、勾选 / 答题 / 记住了这些交互和保存都由插件做，又快又不会写坏。\n' +
      '2. 写整页 HTML：模板放不下的（计算器、小游戏、特殊交互、特别的版式）才传 html。' +
      '手写 HTML 时，在按钮上加 data-dsh-action="发送的文字"，或在表单上加 <form data-dsh-action="说明">（提交时自动带上表单输入），用户点击或提交就能把选择发回对话。计算器等动态页面可在用户点击事件内调用 window.dshSend(text) 把结果发回对话。' +
      '有交互的页面也别先在本地服务器或浏览器里试：页面跑在 DSH 的沙箱里，别处试不准；直接调，存好会自动体检，脚本报错会交给你。\n' +
      '改已经做好的页面：带上次结果里的 page_id 再调一次，传完整的新内容（模板就传完整的 data），存成新版本（旧版本留着，用户能来回翻）。\n' +
      '写 HTML 时：完整、自包含的页面，脚本和页面特有的样式写在页面里；图表等库可以从 cdn.jsdelivr.net / cdnjs.cloudflare.com / unpkg.com 引。' +
      '页面跑在沙箱里：不能 fetch 任何地址、不能读本机文件、不能载别处的图片，数据直接写进页面，图用 SVG / emoji / CSS 画；localStorage 直接用（插件接好了，按页面存在 DSH 里，重开、改出新版本都还在，不用自己兜底）；同一页可能同时开在对话里和右侧栏，监听 storage 事件重画，两边就实时同步。' +
      '设计：页面会自动带上和模板同一套设计，直接用，别自己另配一套颜色、字体、圆角、阴影。标题、正文、链接、表格、按钮、输入框不写样式就已经是这套；' +
      '颜色只用这些变量：--bg 底、--surface 面板、--sunk 凹进去的底、--line 细线、--fg 字、--fg2 次要字、--muted 说明字、--accent 唯一的强调色（--accent-soft 是它的浅底）；--good / --bad / --warn 只表示好、不好、要留意（各有 -soft 浅底、-ink 字色）；图表按 --c1、--c2 … --c8 的顺序取色（JS 里用 getComputedStyle(document.documentElement).getPropertyValue 读）。' +
      '现成的类：外层 <main class="page">（宽度和留白）；页头 <header class="hd"><div class="kicker">类别小字</div><h1>标题</h1><p class="sub">一句说明</p></header>；面板 .panel（自带内边距）；' +
      '一排大数字 <div class="panel stats"><div class="stat"><div class="l">名称</div><div class="v">数字</div><div class="m">补充</div></div>…</div>（数字太长会自动缩小，单位写进 .m）；' +
      '输入 <label class="field"><span>名称</span><input></label>，几个一起放进 <div class="fields">；主按钮 <button class="primary">；一排控件 .bar；分段切换 .seg（选中的按钮 aria-pressed="true"）；开关 <label class="toggle"><input type="checkbox">文字</label>；' +
      '标签 .chip（.good / .warn / .mute）；涨跌 .d.good / .d.bad；结论 .verdict；补充说明 .aside；表格包 <div class="panel tbl">（贴着面板边、没有内边距，表格的标题写在面板外面）。表格、按钮、输入框、面板别再自己写样式；自己写的 CSS 会盖过这套，只在需要时补布局和页面特有的部件。' +
      '排版：页面嵌在对话里（宽约 700px，高度跟着内容走），不要用 100vh 撑满屏；外面已经有边框，别给整页再套一层带边框 / 阴影的大卡片（.panel 用在页面里的小块上）；窄屏（手机）也要能看。' +
      '深浅色：用上面的变量就自动跟着 DSH 切换，不用做切换按钮；非要用别的颜色，:root 里给浅色、:root[data-theme="dark"] 里给深色。\n' +
      '存好后会自动在浏览器里体检（报错、空白、溢出、深色），结果在工具返回里；有问题就改了再调一次，没问题就别再检查。' +
      '调用后回复里不要再贴 HTML / data，一两句话说明页面里有什么就行。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '页面标题，短一点，例如「三款手机对比」' },
        template: {
          type: 'string',
          enum: TEMPLATES,
          description: '套哪个模板：report 报告 / compare 对比 / checklist 清单、计划 / dashboard 数据看板 / timeline 时间线 / flashcards 学习卡片 / quiz 测验 / flow 流程图 / mindmap 思维导图 / roadmap 技术路线、路线图。用模板就传 data、不传 html',
        },
        data: {
          type: 'object',
          description:
            '模板的内容（JSON 对象）。所有模板都可以带 subtitle（副标题）、note（页尾备注）；文字里能用 **加粗**、`代码`、[链接](https://…)，换行写 \\n，「- 」开头的行是列表。? 是可选：\n' +
            '- report：{summary?, metrics?:[{label, value, delta?, note?}], sections:[{heading, text?, bullets?:[…], table?:{columns:[…], rows:[[…]]}, note?}], sources?:[…]}\n' +
            '- compare：{items:[{name, badge?, headline?（最显眼的一项，如价格）, note?, specs?:{字段: 值}, pros?:[…], cons?:[…]}], best?:{字段: "high" | "low"}（数越大 / 越小越好，会标出最好的）, recommend?:"推荐那项的 name", verdict?:"结论"}\n' +
            '- checklist：{groups:[{title?, items:["事项" 或 {text, note?, tag?}]}]}（只有一组可以直接给 items；勾选自动保存）\n' +
            '- dashboard：{metrics?:[{label, value, delta?（如 "+12%"）, good?:"down"（降了才是好事时写）, note?}], charts?:[{type:"bar" | "line" | "pie", title, labels:[…], series:[{name, values:[数字…]}], unit?}], table?}\n' +
            '- timeline：{events:[{time, title, text?, tag?, status?:"done" | "now" | "todo"}]}\n' +
            '- flashcards：{cards:[{front, back, hint?}]}（翻面、标记记住了、打乱）\n' +
            '- quiz：{questions:[{question, options:[…], answer（正确选项的序号，从 0 开始）, explain?}]}（点了就判对错、算分）\n' +
            '- flow：{nodes:[{id, text, kind?:"start" | "step" | "decision" | "end", note?}], edges?:[{from, to, label?}]}（不给 edges 就按顺序连）\n' +
            '- mindmap：{center?（中心，不写就用标题）, branches:["文字" 或 {text, note?, children?:[同样的结构…]}]}（中心下面最多 5 层、200 个节点；节点文字写短，note 只给要紧的几处；左右排、连线、手机上改竖排、点节点折叠都由插件做，节点多了对话里先收起深层、点开再看）；也可以只给 outline:"Markdown 大纲"（「## 」是一级分支，下面「- 」列表每深一层多缩进两个空格）\n' +
            '- roadmap 有两种，看用户要哪种图写其中一种：\n' +
            '  · 申报书 / 论文 / 开题报告里那种自上而下的技术路线：{layers:[{label?:"阶段名，如 研究内容", items?:["方框文字" 或 {id?, text, note?, key?:true（重点，标蓝）}], groups?:[{title:"如 研究内容一", items:[…]}]（同一层里用虚线框分组）}], links?:[{from, to, label?}]（from / to 写 id 或方框原文；label 写短，线旁放不下的会改成图下面的脚注；不给 links 就层和层之间画箭头）}，至少 2 层\n' +
            '  · 按时间的产品 / 技术 / 项目路线图：{periods:["2026 Q1", "Q2", …]（时间段按先后，最多 24 个，名字不能重：跨年时每个都带年份）, lanes:[{name, items:[{text, start, end?（都写 periods 里的原文；不写 end 就占一格）, status?:"done" | "now" | "todo", note?}]}], milestones?:[{time, text}], now?:"现在所在的那个 period"}',
        },
        html: { type: 'string', description: '不用模板时：完整的 HTML 页面（<!doctype html> 开头）' },
        page_id: { type: 'string', description: '改已有页面时填上次返回的 page_id；做新页面不填' },
        display: {
          type: 'string',
          enum: ['inline', 'card'],
          description: 'inline（默认）：页面直接嵌在对话里，适合小工具、计算器、对比、图表、测验；card：对话里只放一张缩略图卡片，点开在右侧看，适合很长的报告、文档',
        },
      },
      required: ['title'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          id: { type: 'string' },
          v: { type: 'number' },
          title: { type: 'string' },
          display: { type: 'string' },
          template: { type: 'string' },
        },
        required: ['text', 'id'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute: (args) => run(args || {}),
  }
}

/** 无头浏览器按需开启的独立回环服务。口令绑定页面和版本，不参与 DSH 路由鉴权。 */
export function createRenderServer(servePage, log = () => {}) {
  const tokens = new Map()
  let listening
  let boundPort = 0
  let closed = false
  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '').toLowerCase()
      if (!boundPort || host !== `127.0.0.1:${boundPort}`) return reply(res, 403, 'forbidden')
      const { pathname, searchParams: q } = new URL(req.url, 'http://127.0.0.1')
      if (pathname !== '/page') return reply(res, 404, 'not found')
      if (req.method !== 'GET') return reply(res, 405, 'method not allowed')
      const k = String(req.headers['x-dsh-pages-token'] || q.get('k') || '')
      const token = tokens.get(k)
      if (closed || req.socket.remoteAddress !== '127.0.0.1' || !token || token.exp <= Date.now() ||
          token.id !== q.get('id') || String(token.v) !== q.get('v')) return reply(res, 403, 'forbidden')
      q.delete('download')
      await servePage(req, res, q)
    } catch (e) {
      log(e)
      if (!res.headersSent) reply(res, 500, 'internal')
      else res.destroy()
    }
  })

  async function url(id, v, theme, full = false, checkMode = false) {
    if (closed) throw new Error('render server closed')
    if (!listening) {
      listening = new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          server.off('error', reject)
          server.unref()
          boundPort = server.address().port
          resolve(boundPort)
        })
      }).catch((e) => { listening = undefined; throw e })
    }
    const port = await listening
    if (closed) throw new Error('render server closed')
    const now = Date.now()
    for (const [key, token] of tokens) if (token.exp <= now) tokens.delete(key)
    while (tokens.size >= 128) tokens.delete(tokens.keys().next().value)
    const k = crypto.randomBytes(24).toString('hex')
    tokens.set(k, { id, v, exp: now + TOKEN_MS })
    const q = new URLSearchParams({ id, v: String(v), k, theme })
    if (full) q.set('full', '1')
    if (checkMode) q.set('check', '1')
    return `http://127.0.0.1:${port}/page?${q}`
  }

  function close() {
    closed = true
    tokens.clear()
    return listening?.then(() => new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections?.()
    }), () => {})
  }
  return { url, close }
}

export function apply(ctx) {
  const log = (e) => {
    try { ctx.logger.warn(`dsh-pages: ${e && e.message ? e.message : e}`) } catch { /* 没 logger 就算了 */ }
  }

  // 体检用的无头浏览器：用到时才开，闲置自己关，插件停用时关掉。DSH_PAGES_CHECK=0 关掉体检
  let browser = null
  ctx.effect(() => {
    const b = process.env.DSH_PAGES_CHECK === '0' ? null : createBrowser({ log })
    browser = b
    return () => {
      if (b) b.destroy()
      if (browser === b) browser = null
    }
  }, 'dsh-pages: headless browser')

  let renderer
  ctx.effect(() => {
    const service = createRenderServer(servePage, log)
    renderer = service
    return () => service.close()
  }, 'dsh-pages: local renderer')

  async function pageRoute(req, res, peer) {
    if (!admit(ctx, req, res, false, peer)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, 'method not allowed')
    return servePage(req, res, new URL(req.url, 'http://127.0.0.1').searchParams)
  }

  async function servePage(req, res, q) {
    const id = q.get('id') || ''
    const head = {
      ...MARK,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    }
    const found = ID_RE.test(id) ? await readVersion(id, q.get('v')) : null
    if (!found) {
      res.writeHead(404, head)
      return res.end(req.method === 'HEAD' ? undefined : MISSING)
    }
    const title = (found.meta.versions.find((x) => x.v === found.v) || {}).title || found.meta.title
    const page = wrapPage(title, found.html)
    let body
    if (q.get('download') === '1') {
      // 存成文件：原样页面，不带注入的脚本
      body = Buffer.from(page, 'utf8')
      head['Content-Disposition'] = `attachment; filename="page.html"; filename*=UTF-8''${encodeURIComponent(safeName(title) + '.html')}`
    } else {
      const identity = { id, v: found.v, ...(q.get('check') === '1' && q.get('full') !== '1' ? { check: true } : {}) }
      let state
      try { state = await readState(id) } catch {
        // 不能在空状态下运行页面脚本。原始 HTML 下载不依赖用户保存的内容。
        res.writeHead(500, head)
        return res.end(req.method === 'HEAD' ? undefined : '<!doctype html><meta charset="utf-8"><p>暂时无法读取已保存的页面数据，请稍后重试。</p>')
      }
      body = Buffer.from(injectRuntime(page, q.get('theme'), state, identity), 'utf8')
    }
    res.writeHead(200, { ...head, 'Content-Length': body.length })
    res.end(req.method === 'HEAD' ? undefined : body)
  }

  // ── 接口 ──

  async function listRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    json(res, 200, { pages: await listPages() })
  }

  async function metaRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    const id = new URL(req.url, 'http://127.0.0.1').searchParams.get('id') || ''
    const meta = await readMeta(id)
    if (!meta) return json(res, 404, { error: 'not found' })
    json(res, 200, { id: meta.id, title: meta.title, display: meta.display, created: meta.created, updated: meta.updated, versions: meta.versions })
  }

  async function thumbRoute(req, res, peer) {
    if (!admit(ctx, req, res, false, peer)) return
    const q = new URL(req.url, 'http://127.0.0.1').searchParams
    const id = q.get('id') || ''
    const v = Number(q.get('v'))
    let buf = null
    if (ID_RE.test(id) && Number.isInteger(v) && v > 0) {
      // 要深色的没有（老页面）就给浅色的
      if (q.get('theme') === 'dark') buf = await fs.promises.readFile(thumbFile(id, v, true)).catch(() => null)
      if (!buf) buf = await fs.promises.readFile(thumbFile(id, v)).catch(() => null)
    }
    if (!buf) return reply(res, 404, 'no thumb')
    res.writeHead(200, { ...MARK, 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' })
    res.end(buf)
  }

  const exported = new Set()
  async function exportRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
    let body
    try { body = await readBody(req) } catch (e) { return json(res, 400, { error: e.message }) }
    const id = String(body.id || '')
    const format = ['html', 'png', 'pdf'].includes(body.format) ? body.format : ''
    if (!format) return json(res, 400, { error: 'format 只能是 html / png / pdf' })
    const found = ID_RE.test(id) ? await readVersion(id, body.v) : null
    if (!found) return json(res, 404, { error: '找不到这一页' })
    const title = (found.meta.versions.find((x) => x.v === found.v) || {}).title || found.meta.title
    let buf
    if (format === 'html') buf = Buffer.from(wrapPage(title, found.html), 'utf8')
    else {
      if (!browser || !browser.available()) return json(res, 400, { error: '这台电脑上没找到 Chrome / Edge，只能导出 HTML' })
      const theme = body.theme === 'dark' && format === 'png' ? 'dark' : 'light'
      // full=1：思维导图这类默认收起一部分的，导出时全展开（用户自己收起过的照旧）
      const url = () => renderer.url(id, found.v, theme, true)
      try {
        buf = format === 'png' ? await shootPage(browser, url) : await printPage(browser, url)
      } catch (e) {
        log(e)
        return json(res, 500, { error: '导出没成功：' + e.message })
      }
    }
    const dir = path.join(os.homedir(), 'Downloads')
    try {
      fs.mkdirSync(dir, { recursive: true })
      const base = safeName(title) + (found.meta.versions.length > 1 ? `-v${found.v}` : '')
      // 不覆盖已有的文件：重名就加 -2、-3…（wx：两次导出同时落盘也不会写到同一个文件上）
      let file = ''
      for (let i = 1; !file && i < 1000; i++) {
        const f = path.join(dir, i === 1 ? `${base}.${format}` : `${base}-${i}.${format}`)
        try { fs.writeFileSync(f, buf, { flag: 'wx' }); file = f } catch (e) { if (e.code !== 'EEXIST') throw e }
      }
      if (!file) throw new Error('「下载」里同名文件太多了')
      exported.add(file)
      json(res, 200, { path: file, name: path.basename(file) })
    } catch (e) {
      json(res, 500, { error: e.message })
    }
  }

  async function revealRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
    let body
    try { body = await readBody(req) } catch (e) { return json(res, 400, { error: e.message }) }
    const file = String(body.path || '')
    if (!exported.has(file) || !fs.existsSync(file)) return json(res, 404, { error: 'not exported here' })
    const [cmd, args] = process.platform === 'darwin' ? ['open', ['-R', file]]
      : process.platform === 'win32' ? ['explorer', [`/select,${file}`]]
        : ['xdg-open', [path.dirname(file)]]
    execFile(cmd, args, (e) => { if (e && process.platform !== 'win32') log(e) }) // explorer 正常也返回 1
    json(res, 200, { ok: true })
  }

  async function deleteRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
    let body
    try { body = await readBody(req) } catch (e) { return json(res, 400, { error: e.message }) }
    if (!(await trashPage(String(body.id || '')))) return json(res, 404, { error: '找不到这一页' })
    json(res, 200, { ok: true })
  }

  async function stateRoute(req, res, peer) {
    if (!admit(ctx, req, res, true, peer)) return
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
    let body
    try { body = await readBody(req, 1536 * 1024) } catch (e) { return json(res, 400, { error: e.message }) }
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error: 'bad state' })
      await writeState(String(body.id || ''), body.ops, { writer: body.writer, seq: body.seq })
      json(res, 200, { ok: true })
    } catch (e) {
      if ([400, 404, 413].includes(e.code)) return json(res, e.code, { error: e.message })
      json(res, 500, { error: '页面数据暂时无法保存，请稍后重试。' })
    }
  }

  const routes = { [ROUTE]: pageRoute, [API + 'list']: listRoute, [API + 'meta']: metaRoute, [API + 'thumb']: thumbRoute, [API + 'export']: exportRoute, [API + 'reveal']: revealRoute, [API + 'delete']: deleteRoute, [API + 'state']: stateRoute }
  for (const [p, handler] of Object.entries(routes)) {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: p,
      auth: 'required',
      handler: (req, res, peer) => {
        return Promise.resolve(handler(req, res, peer)).catch((e) => {
          log(e)
          if (!res.headersSent) reply(res, 500, 'internal')
        })
      },
    }), `dsh-pages: ${p}`)
  }

  // ── 工具 ──

  async function check(id, v) {
    if (!browser || !browser.available()) return { text: '（这台电脑上没找到 Chrome / Edge，没做体检）' }
    const url = () => renderer.url(id, v, 'light', false, true)
    let timer
    if (!browser.running()) {
      await Promise.race([browser.ready().catch(() => {}), new Promise((r) => { timer = setTimeout(r, START_MS) })])
      clearTimeout(timer)
    }
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), CHECK_MS) })
    const note = (r) => noteCheck(id, v, { ok: r.ok, issues: r.issues, darkOk: r.darkOk, height: r.height }, r.jpg, r.jpgDark)
    const running = checkPage(browser, url)
    try {
      const r = await Promise.race([running, timeout])
      if (!r) {
        // 先回模型；体检跑完了照样记下结果、存缩略图
        running.then(note).catch(log)
        return { text: '体检：没跑完（页面载入太慢），先这样' }
      }
      await note(r).catch(log)
      return { height: r.height, text: r.ok ? '体检：没发现问题。' : '体检发现：\n' + r.issues.map((s) => '- ' + s).join('\n') + '\n改好了用同一个 page_id 再调一次 show_page。' }
    } catch (e) {
      log(e)
      return { text: '体检未完成：' + e.message }
    } finally {
      clearTimeout(timer)
    }
  }

  async function run(args) {
    const title = String(args.title || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80) || '页面'
    let html
    let template = ''
    if (args.template) {
      const out = renderTemplate(args.template, args.data, title)
      html = out.html
      template = out.name
    } else {
      html = String(args.html || '')
      if (!html.trim()) throw new Error('要么传 template + data 套模板，要么传 html')
      html = withDesign(html, title)
    }
    if (Buffer.byteLength(html, 'utf8') > MAX_BYTES) throw new Error('页面太大（超过 2 MB），把数据精简一下再试')
    const pageId = String(args.page_id || '').trim()
    if (pageId && !ID_RE.test(pageId)) throw new Error(`page_id「${pageId.slice(0, 40)}」不对。要做新页面就别带 page_id`)
    const display = args.display === 'card' ? 'card' : 'inline'
    const { id, v } = await saveVersion({ pageId, title, html, display, template })
    const { text: checked, height } = await check(id, v)
    const where = display === 'card' ? '对话里放了一张卡片，用户点开在右侧看整页' : '页面直接嵌在对话里，用户能直接用，也能在右侧看整页'
    const lines = [
      `已显示页面「${title}」${v > 1 ? `（第 ${v} 版）` : ''}${template ? `，用的${templateLabel(template)}模板` : ''}：${where}。`,
      `page_id: ${id}（要改这一页就带上它再调 show_page，会存成新版本）`,
      checked,
      // 最后一行是页面地址：客户端从这里认出是哪一页、哪一版；h 是体检量出的嵌入高度，对话里先按它撑开，不跳
      `${ROUTE}?id=${id}&v=${v}${height > 0 ? `&h=${Math.round(height)}` : ''}`,
    ].filter(Boolean)
    return { text: lines.join('\n'), id, v, title, display, ...(template ? { template } : {}) }
  }

  ctx.tools.register(pageTool(run))
}
