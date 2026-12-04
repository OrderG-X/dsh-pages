/**
 * 无头浏览器（照设计工作台的 browser.js 抄来的）：页面存好后在电脑上另开一个看不见的 Chrome（或 Edge、Chromium、Brave），
 * 打开页面体检、截缩略图，导出 PNG / PDF 也靠它。
 *
 * 用 --remote-debugging-pipe 和它说话（不开端口，别的程序连不进来）；临时用户目录，用完删掉；
 * 闲置一会儿自己关，插件停用时一起关。找不到浏览器 → available() 是 false，体检跳过、导出只能存 HTML。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFile } from 'node:child_process'

const IDLE_MS = 90000 // 闲置多久关掉
const CALL_MS = 30000 // 一条指令最多等多久
const CLOSE_MS = 600 // 让浏览器自己关，最多等多久再强杀
const LOAD_MS = 15000 // 页面载入最多等多久（到点照样往下走：有个图一直载不完也能量）
const MAX_PAGES = 3 // 同时开几个页面

/** 这台电脑上的 Chromium 系浏览器；DSH_PAGES_BROWSER / CHROME_BIN 可以指定 */
export function findBrowser({ env = process.env, platform = process.platform, exists = fs.existsSync, home = os.homedir() } = {}) {
  const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
  const mac = (app, bin) => [`/Applications/${app}.app/Contents/MacOS/${bin}`, `${home}/Applications/${app}.app/Contents/MacOS/${bin}`]
  const list = {
    darwin: [...mac('Google Chrome', 'Google Chrome'), ...mac('Microsoft Edge', 'Microsoft Edge'), ...mac('Chromium', 'Chromium'), ...mac('Brave Browser', 'Brave Browser')],
    win32: roots.flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Microsoft\\Edge\\Application\\msedge.exe`, `${d}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`]),
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge', '/usr/bin/brave-browser'],
  }
  for (const p of [env.DSH_PAGES_BROWSER, env.CHROME_BIN, ...(list[platform] || [])]) {
    if (!p) continue
    try { if (exists(p)) return p } catch { /* 读不了就下一个 */ }
  }
  return null
}

/** CDP 管道上的消息：JSON 后面跟一个 \0。一块数据里可能有半条、也可能有好几条 */
export function frameReader(onMsg, onError = () => {}, maxBytes = 128 * 1024 * 1024) {
  let buffer = Buffer.alloc(0), used = 0, failed = false
  return (chunk) => {
    if (failed) return
    for (let start = 0; start < chunk.length;) {
      const end = chunk.indexOf(0, start)
      let data = chunk.subarray(start, end < 0 ? chunk.length : end)
      const size = used + data.length
      if (size > maxBytes) {
        failed = true
        buffer = Buffer.alloc(0)
        onError(new Error('CDP message exceeds size limit'))
        return
      }
      if (end < 0 || used) {
        // 分帧时按倍数扩容。即使每次只收到一字节，也不为每个分片保留一个 Buffer。
        if (size > buffer.length) {
          const grown = Buffer.allocUnsafe(Math.min(maxBytes, Math.max(size, 4096, buffer.length * 2)))
          buffer.copy(grown, 0, 0, used)
          buffer = grown
        }
        data.copy(buffer, used)
        used = size
        if (end < 0) return
        data = buffer.subarray(0, used)
        buffer = Buffer.alloc(0)
        used = 0
      }
      start = end + 1
      let msg
      try { msg = JSON.parse(data.toString('utf8')) } catch { continue }
      onMsg(msg)
    }
  }
}

const PREFIX = 'dsh-pages-browser-'
const STALE_MS = 3600 * 1000 // 一小时没动过的临时用户目录：上回没删掉的（DSH 被强退、插件进程直接退出）
let swept = false

/** 清掉以前留下的临时用户目录（每个进程只扫一次；正在用的浏览器闲置 90 秒就关，不会一小时不动） */
function sweep(dir = os.tmpdir(), now = Date.now()) {
  if (swept) return
  swept = true
  let names = []
  try { names = fs.readdirSync(dir) } catch { return }
  for (const n of names) {
    if (!n.startsWith(PREFIX)) continue
    const p = path.join(dir, n)
    try { if (now - fs.statSync(p).mtimeMs > STALE_MS) fs.rmSync(p, { recursive: true, force: true }) } catch { /* 下次再说 */ }
  }
}

export function createBrowser({ bin = findBrowser(), log = () => {}, idleMs = IDLE_MS, launch = spawn, platform = process.platform } = {}) {
  let proc = null
  let starting = null
  let closing = null // 正在等浏览器自己退出
  let dir = ''
  let seq = 0
  let open = 0
  let idle = null
  let dead = false // destroy() 之后：不再开浏览器，排队的、新来的都直接失败
  const pending = new Map() // 指令 id → { resolve, reject, timer }
  const waiters = new Set() // 等事件的：{ method, sessionId, done }
  const listeners = new Set() // 一直听的：{ method, sessionId, fn }
  const queue = [] // 等空位开页面的

  const fail = (err) => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err) }
    pending.clear()
  }

  const onMsg = (msg) => {
    if (msg.id) {
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.error) p.reject(new Error(msg.error.message || 'cdp error'))
      else p.resolve(msg.result || {})
      return
    }
    for (const w of [...waiters]) if (w.method === msg.method && (!w.sessionId || w.sessionId === msg.sessionId)) w.done(msg.params || {})
    for (const l of [...listeners]) if (l.method === msg.method && l.sessionId === msg.sessionId) { try { l.fn(msg.params || {}) } catch { /* 听的人自己的错 */ } }
  }

  /** 一直听一个事件，返回取消函数 */
  function on(method, sessionId, fn) {
    const l = { method, sessionId, fn }
    listeners.add(l)
    return () => listeners.delete(l)
  }

  function call(method, params = {}, sessionId) {
    if (!proc) return Promise.reject(new Error('browser not running'))
    return new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => { if (pending.delete(id)) reject(new Error(`${method} timeout`)) }, CALL_MS)
      pending.set(id, { resolve, reject, timer })
      try { proc.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`) } catch (e) { pending.delete(id); clearTimeout(timer); reject(e) }
    })
  }

  /** 等一个事件（到点就当等到了，返回 null） */
  function once(method, sessionId, ms) {
    let w
    const p = new Promise((resolve) => {
      const timer = setTimeout(() => { waiters.delete(w); resolve(null) }, ms)
      w = { method, sessionId, done: (v) => { clearTimeout(timer); waiters.delete(w); resolve(v) } }
      waiters.add(w)
    })
    return p
  }

  // 宿主进程退出时浏览器来不及报「退出了」：那时同步删掉临时目录
  let onHostExit = null
  function cleanup() {
    if (onHostExit) { process.removeListener('exit', onHostExit); onHostExit = null }
    proc = null
    starting = null
    fail(new Error('browser exited'))
    for (const w of [...waiters]) w.done(null) // 等页面载入的不用再等了
    const d = dir
    dir = ''
    // 自己建的临时用户目录：浏览器退了马上删（Windows 上进程刚退时文件可能还占着，隔一会儿再试，最多三次；
    // 还删不掉的，下次开浏览器时按时间清掉）
    if (d) {
      let tries = 0
      const rm = () => {
        try { fs.rmSync(d, { recursive: true, force: true }) } catch (e) {
          if (++tries < 4) setTimeout(rm, 2000).unref?.()
          else log(new Error(`临时目录删不掉，留在 ${d}：${e && e.message}`))
        }
      }
      rm()
    }
  }

  async function start() {
    if (closing) await closing // 上一个还在关：等它退了再开，别往快关掉的浏览器发命令
    if (starting) return starting // 正在开：进程有了、还没回话，一起等它
    if (proc) return
    if (!bin) throw new Error('no-browser')
    if (dead) throw new Error('browser closed')
    sweep()
    starting = (async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
      const d = dir
      onHostExit = () => { try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* 下次开浏览器时按时间清 */ } }
      process.once('exit', onHostExit)
      const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
        '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--disable-component-update',
        '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb',
        ...(platform === 'darwin' ? ['--use-mock-keychain'] : []),
        ...(platform === 'linux' && process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []),
        'about:blank']
      // Windows 上 USERPROFILE 被改到别处（测试、隔离环境里常这么做）时，浏览器卡住一句话都不回：给它系统记的真用户目录
      let env = process.env
      if (platform === 'win32') { try { env = { ...process.env, USERPROFILE: os.userInfo().homedir } } catch { /* 拿不到就照旧 */ } }
      const p = launch(bin, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, env })
      proc = p
      p.on('exit', () => { if (proc === p) cleanup() })
      p.on('error', (e) => { log(e); if (proc === p) cleanup() })
      p.stdio[4].on('data', frameReader(onMsg, (e) => {
        if (proc === p) { log(e); fail(e); stop() }
      }))
      p.stdio[3].on('error', () => {})
      await call('Browser.getVersion')
    })()
    try { await starting } catch (e) { stop(); throw e } finally { starting = null }
  }

  function stop() {
    clearTimeout(idle)
    const p = proc
    if (!p || closing) return
    // 等它真退出：这段时间来的新任务不能接着用这条快断的管道
    let done
    closing = new Promise((r) => { done = r })
    const kill = setTimeout(() => { try { p.kill('SIGKILL') } catch { /* 已经退了 */ } }, platform === 'win32' ? CLOSE_MS * 5 : CLOSE_MS)
    p.once('exit', () => { clearTimeout(kill); closing = null; done() })
    if (platform === 'win32') {
      try { p.stdio[3].end() } catch { /* 已经断了 */ }
      execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], (err) => {
        if (!err) return
        log(err)
        try { p.kill() } catch { /* 已经退了 */ }
      })
      return
    }
    // 先让它自己关：系统临时目录里的 com.google.Chrome.XXXXXX 只有它自己删得掉，强杀就留下了。等一会儿还没退再杀
    try { p.stdio[3].write(`${JSON.stringify({ id: ++seq, method: 'Browser.close' })}\0`); p.stdio[3].end() } catch { /* 已经断了 */ }
  }

  /** 插件停用：关掉浏览器，排队等页面的都失败，之后再也不开 */
  function destroy() {
    dead = true
    for (const next of queue.splice(0)) next()
    stop()
  }

  const touch = () => {
    clearTimeout(idle)
    if (!open) idle = setTimeout(() => { if (!open) stop() }, idleMs)
  }

  /**
   * 开一个 w×h 的页面载入 url，fn(page) 里量 / 截图，完了关掉。
   * url 可以是函数：排到空位、真要开页面时才算（带时效口令的地址这样不会排队排过期）。
   * 只放这一页进来：页面自己跳走（改 location、meta refresh、自动点链接）都拦下（中止，原页面留着），记在 page.blocked。
   *   page.eval(表达式)：在页面里算（Promise 会等），返回 JSON 值
   *   page.shot({ clip })：截视口；clip（{ x, y, width, height }，CSS 像素，按整页坐标 = 视口位置 + 滚动距离）只截那一块 → JPEG Buffer
   *   page.call(方法, 参数)：直接发一条 CDP 指令（改视口大小、存 PDF 之类）
   *   page.blocked：拦下的跳转地址；page.exceptions：浏览器报上来的脚本错误（页面里的小脚本没装上时也有）
   */
  async function withPage({ url, w, h, scale = 1, dark = false }, fn) {
    if (dead) throw new Error('browser closed')
    if (open >= MAX_PAGES) await new Promise((r) => queue.push(r))
    else open++
    if (dead) throw new Error('browser closed')
    clearTimeout(idle)
    let owner
    let targetId = ''
    const offs = []
    try {
      await start()
      owner = proc
      ;({ targetId } = await call('Target.createTarget', { url: 'about:blank' }))
      const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
      const c = (m, p) => call(m, p, sessionId)
      await c('Page.enable')
      const target = typeof url === 'function' ? await url() : url
      const blocked = []
      const exceptions = []
      let first = true
      offs.push(on('Fetch.requestPaused', sessionId, (p) => {
        // 只管最外面这一层（主框架的 id 就是 targetId）：页面自己嵌的框架本来就被 CSP 拦着
        if (first || p.frameId !== targetId) { if (p.frameId === targetId) first = false; c('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); return }
        if (blocked.length < 5) blocked.push(String(p.request && p.request.url || '').slice(0, 200))
        // Aborted：跳转作罢，不换成错误页，原页面留着接着量
        c('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Aborted' }).catch(() => {})
      }))
      offs.push(on('Runtime.exceptionThrown', sessionId, (p) => {
        const d = p.exceptionDetails || {}
        const text = (d.exception && d.exception.description ? String(d.exception.description).split('\n')[0] : d.text) || '脚本出错'
        if (exceptions.length < 10) exceptions.push(text.slice(0, 240) + (d.lineNumber >= 0 ? `（第 ${d.lineNumber + 1} 行）` : ''))
      }))
      await c('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] })
      await c('Runtime.enable')
      // 和右侧栏里一样按桌面方式排版（mobile: false）：页面宽就是 w，不看 <meta viewport>
      await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false })
      await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
      const loaded = once('Page.loadEventFired', sessionId, LOAD_MS)
      const nav = await c('Page.navigate', { url: target })
      if (nav.errorText) throw new Error(nav.errorText)
      await loaded
      const page = {
        url: target, // 原定地址，独立于页面自己报告的身份
        eval: async (expression) => {
          const r = await c('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
          if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'eval failed')
          return r.result ? r.result.value : undefined
        },
        shot: async ({ clip, quality = 82 } = {}) => {
          const r = await c('Page.captureScreenshot', { format: 'jpeg', quality, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
          return Buffer.from(r.data, 'base64')
        },
        call: c,
        blocked,
        exceptions,
      }
      return await fn(page)
    } finally {
      for (const off of offs) off()
      if (targetId && proc === owner) {
        try {
          const result = await call('Target.closeTarget', { targetId })
          if (result.success === false) throw new Error('could not close target')
        } catch (e) {
          if (proc === owner) { log(e); stop(); await closing }
        }
      }
      const next = queue.shift()
      if (next) next() // 直接把名额交给排队的请求
      else open--
      touch()
    }
  }

  /** 只把浏览器开起来（开着没页面也照样到点关）。Windows 开机后头一回开要十几秒，体检先等它开好再计时 */
  async function ready() {
    await start()
    touch()
  }

  return {
    available: () => !!bin,
    bin: () => bin,
    ready,
    withPage,
    stop,
    destroy,
    running: () => !!proc && !starting && !closing, // 开好了、能用（还在开的、正在关的都不算）
  }
}
