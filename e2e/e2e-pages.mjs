/**
 * 页面插件真机测试：全新的 DSH 网页版 + 本地「假模型」+ 无头 Chrome，在官方界面里走一遍
 *   ① 打包、装进全新的 DSH
 *   ② 假模型调 show_page，参数一点点流出来 → 对话里先出「正在写页面…」卡片
 *   ③ 回合结束、工具调用折进「已完成」后 → 页面直接嵌在回复正下方，高度跟着内容；
 *      DSH 换深浅色 → 页面跟着换（不重载）；模型拿到体检结果；页面跑在沙箱里（碰不到 DSH 的 cookie / 接口）
 *   ④ 点「在右侧打开」→ 右侧栏「页面」标签载这一页
 *   ⑤ 再让模型带 page_id 改一次 → 对话里出 v2；右侧栏能翻回 v1
 *   ⑥ 导出 HTML / PNG；「全部页面」里有这一页和缩略图
 *
 *   node e2e/e2e-pages.mjs [--dsh <版本>] [--cli-dir <已安装精确版本目录>] [--html <页面文件>] [--out <截图目录>] [--light] [--keep]
 * 要本机装着 Chrome（CHROME_BIN 可指定）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn, spawnSync, execFile } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d)
const DSH_SPEC = arg('--dsh', 'latest')
// A shared, read-only CLI can back several independent profiles. Never install or mutate in this directory.
const preinstalled = arg('--cli-dir', '')
const KEEP = argv.includes('--keep')
const DARK = !argv.includes('--light')
const REGISTRY = 'https://registry.npmjs.org/'
const WIN = process.platform === 'win32'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const results = []
const check = (name, cond, extra = '') => {
  results.push({ name, ok: !!cond })
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : `  ${extra}`}`)
  return !!cond
}
const failed = () => results.filter((r) => !r.ok)

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pages-')))
const HOME = path.join(tmp, 'home')
fs.mkdirSync(HOME, { recursive: true })
const env = { ...process.env, HOME, USERPROFILE: HOME, DSH_HOME: path.join(tmp, 'dsh-home'), npm_config_registry: REGISTRY, DEEPSEEK_API_KEY: 'sk-e2e-fake' }
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { env, encoding: 'utf8', maxBuffer: 64 << 20, shell: WIN && cmd === 'npm', ...opts })
  return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() }
}
const SHOTS = path.resolve(arg('--out', path.join(tmp, 'shots')))
fs.mkdirSync(SHOTS, { recursive: true })

// 深浅色用 CSS 变量；.probe 只在深色时有 40px 高：对话里的页面高度变了，就说明深浅色切过去了。
// 「只看 5000 元以下」记在 localStorage 里：重开 DSH 还勾着，就说明页面存的东西存进 DSH 了
const DEMO = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>三款手机对比</title>
<style>:root{--bg:#f7f5f0;--fg:#1d1d1f;--card:#fff;--muted:#6b6b6b;--price:#c2410c}
:root[data-theme="dark"]{--bg:#17181b;--fg:#ececec;--card:#232428;--muted:#9a9a9a;--price:#fb923c}
body{margin:0;font:15px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif;background:var(--bg);color:var(--fg)}main{padding:24px}
h1{font-size:26px;margin:0 0 6px}p.lead{color:var(--muted);margin:0 0 18px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.card{background:var(--card);border-radius:14px;padding:16px}.card h2{margin:0 0 4px;font-size:17px}.price{font-size:24px;font-weight:700;color:var(--price)}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:10px 0 0}dt{color:var(--muted)}dd{margin:0}label{display:inline-flex;gap:8px;align-items:center;margin-bottom:16px}
.hide{display:none}.probe{height:0}:root[data-theme="dark"] .probe{height:40px}</style></head><body><main><h1>三台旗舰，各让一步</h1><p class="lead">价格、屏幕、电池、相机、重量，一页看完。</p>
<label><input type="checkbox" id="cheap"> 只看 5000 元以下</label>
<div class="grid"><div class="card" data-price="5999"><h2>iPhone 17</h2><div class="price">¥5,999</div><dl><dt>屏幕</dt><dd>6.3″ 120Hz</dd><dt>电池</dt><dd>3,700 mAh</dd><dt>相机</dt><dd>48MP ×2</dd><dt>重量</dt><dd>177 g</dd></dl></div>
<div class="card" data-price="4499"><h2>小米 16</h2><div class="price">¥4,499</div><dl><dt>屏幕</dt><dd>6.36″ 120Hz</dd><dt>电池</dt><dd>6,000 mAh</dd><dt>相机</dt><dd>50MP ×3</dd><dt>重量</dt><dd>191 g</dd></dl></div>
<div class="card" data-price="5499"><h2>华为 Mate 80</h2><div class="price">¥5,499</div><dl><dt>屏幕</dt><dd>6.7″ 120Hz</dd><dt>电池</dt><dd>5,500 mAh</dd><dt>相机</dt><dd>50MP ×3</dd><dt>重量</dt><dd>217 g</dd></dl></div></div>
<div class="probe"></div>
<script>var cb=document.getElementById('cheap');function apply(){document.querySelectorAll('.card').forEach(function(c){c.classList.toggle('hide',cb.checked&&+c.dataset.price>=5000)})}
cb.checked=localStorage.getItem('cheap')==='1';apply();cb.onchange=function(){localStorage.setItem('cheap',cb.checked?'1':'0');apply()}</script></main></body></html>`
const OWN_HTML = !!arg('--html')
const PAGE = { title: '三款旗舰手机对比', html: OWN_HTML ? fs.readFileSync(arg('--html'), 'utf8') : DEMO }

// 第一次打开有「预览版说明」挡着输入框：起 DSH 前在 web profile 的补丁层里记上已读（同设计台的 e2e）
function seedWelcome(cliDir) {
  // npm release bundles may be minified. Prefer the matching shipped source file.
  const pieces = []
  for (const base of [path.dirname(path.dirname(cliDir)), path.join(cliDir, 'node_modules')]) {
    const pkg = path.join(base, '@deepseek-ai', 'dsh-client-ui-settings-models')
    for (const rel of ['src/onboarding-copy.ts', 'lib/client.js']) {
      try { pieces.push(fs.readFileSync(path.join(pkg, rel), 'utf8')) } catch { /* optional source */ }
    }
  }
  const defs = pieces.find((src) => /WELCOME_NOTICE_SETTINGS_NAMESPACE\s*=\s*['"`]/.test(src) && /WELCOME_NOTICE_VERSION\s*=\s*['"`]/.test(src)) || ''
  const id = /WELCOME_NOTICE_SETTINGS_NAMESPACE\s*=\s*['"`]([\w-]+)['"`]/.exec(defs)?.[1]
  const version = /WELCOME_NOTICE_VERSION\s*=\s*['"`]([^'"`]+)['"`]/.exec(defs)?.[1]
  if (!id || !version) return '没找到版本号，照旧点「继续」'
  const file = path.join(env.DSH_HOME, 'profiles', 'web', 'cordis.patch.yml')
  const old = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').replace(/^\[\]\s*$/m, '')
  if (new RegExp(`^- id: ${id}$`, 'm').test(old)) return `补丁层里已有 ${id}，没动`
  const entry = `- id: ${id}\n  name: "@deepseek-ai/dsh-client-${id}"\n  config:\n    welcomeNoticeVersion: ${JSON.stringify(version)}\n`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, old && !old.endsWith('\n') ? `${old}\n${entry}` : old + entry)
  return `预先记上已读 ${version}`
}

// ── 假模型：Anthropic Messages，SSE；show_page 的参数分几十段慢慢流出来，像真模型在写 ──
// 套模板：模型只给内容
const TPL = { title: '搬家清单', template: 'checklist', data: { subtitle: '按时间排', groups: [{ title: '提前一周', items: ['约搬家公司', { text: '办宽带移机', tag: '要预约' }] }, { title: '当天', items: ['交钥匙'] }] } }
const llmLog = []
let pagesTransport = ''
let pageResult = ''
let pageId = ''
const textOf = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((c) => c.text || (c.type === 'tool_result' ? '[tool_result]' : '')).join(' '))
async function sse(res, blocks, stop) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  ev('message_start', { message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } })
  for (const [i, b] of blocks.entries()) {
    if (b.type === 'text') {
      ev('content_block_start', { index: i, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { index: i, delta: { type: 'text_delta', text: b.text } })
    } else {
      ev('content_block_start', { index: i, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } })
      const json = JSON.stringify(b.input)
      const step = Math.ceil(json.length / 40)
      for (let at = 0; at < json.length; at += step) {
        ev('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: json.slice(at, at + step) } })
        await sleep(b.slow ? 150 : 0)
      }
    }
    ev('content_block_stop', { index: i })
  }
  ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } })
  ev('message_stop', {})
  res.end()
}
const llm = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    let body = {}
    try { body = JSON.parse(raw) } catch {}
    const msgs = body.messages || []
    const last = msgs[msgs.length - 1] || {}
    const agent = Array.isArray(body.tools) && body.tools.length > 0
    llmLog.push({ agent, tools: (body.tools || []).map((t) => t.name), last: textOf(last).slice(0, 80) })
    if (!req.url.includes('/messages')) { res.writeHead(404); return res.end() }
    if (!agent) return sse(res, [{ type: 'text', text: '手机对比' }], 'end_turn')
    const names = (body.tools || []).map((t) => t.name)
    const ptc = names.includes('run_code') && !names.includes('show_page')
    const pageCall = (id, input, slow = false) => {
      pagesTransport = ptc ? 'ptc' : 'direct'
      return ptc
        ? { type: 'tool_use', id, name: 'run_code', input: {
            description: 'Build the requested comparison page',
            code: 'inspect((await tools.show_page(' + JSON.stringify(input) + ')).text)',
          }, slow }
        : { type: 'tool_use', id, name: 'show_page', input, slow }
    }
    const said = textOf(last)
    if (said.includes('[tool_result]')) {
      pageResult = (last.content || []).filter((c) => c.type === 'tool_result').map((c) => (typeof c.content === 'string' ? c.content : (c.content || []).map((x) => x.text || '').join(''))).join('\n')
      pageId = (/page_id: ([a-z0-9]+-[a-f0-9]{8})/.exec(pageResult) || [])[1] || pageId
      return sse(res, [{ type: 'text', text: '做好了：三款手机的价格、屏幕、电池、相机、重量都在这一页，勾「只看 5000 元以下」就只剩小米 16。' }], 'end_turn')
    }
    if (said.includes('MAKE-V2')) {
      const v2 = { title: '三款旗舰手机对比（按价格排）', html: PAGE.html.replace(/三台旗舰，各让一步/, '按价格从低到高'), page_id: pageId }
      return sse(res, [{ type: 'text', text: '改一下标题和排序。' }, pageCall('toolu_e2e_page2', v2)], 'tool_use')
    }
    if (said.includes('MAKE-TPL')) return sse(res, [{ type: 'text', text: '做成一张清单。' }, pageCall('toolu_e2e_tpl', TPL)], 'tool_use')
    if (said.includes('MAKE-PAGE')) {
      if (!names.includes('show_page') && !ptc) return sse(res, [{ type: 'text', text: '没有 show_page。' }], 'end_turn')
      return sse(res, [{ type: 'text', text: '我把三款机型做成一页对比。' }, pageCall('toolu_e2e_page', PAGE, true)], 'tool_use')
    }
    return sse(res, [{ type: 'text', text: '你好。' }], 'end_turn')
  })
})

// ── 无头 Chrome（CDP 走 --remote-debugging-pipe）──
function chromeBin() {
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
  const c = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    win32: roots.map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'],
  }
  return [process.env.CHROME_BIN, ...(c[process.platform] || [])].filter(Boolean).find((p) => fs.existsSync(p)) || null
}
function launchChrome(bin) {
  const udd = path.join(tmp, 'chrome')
  const proc = spawn(bin, ['--remote-debugging-pipe', `--user-data-dir=${udd}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--window-size=1440,900', '--force-device-scale-factor=2', '--lang=zh-CN', '--no-proxy-server', ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), ...(process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true })
  const pending = new Map()
  let seq = 0
  let buf = Buffer.alloc(0)
  proc.stdio[4].on('data', (d) => {
    buf = Buffer.concat([buf, d])
    let i
    while ((i = buf.indexOf(0)) >= 0) {
      const msg = JSON.parse(buf.subarray(0, i).toString('utf8'))
      buf = buf.subarray(i + 1)
      const p = msg.id && pending.get(msg.id)
      if (!p) continue
      pending.delete(msg.id)
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result)
    }
  })
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    proc.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`)
    setTimeout(() => { if (pending.delete(id)) reject(new Error(`${method} 超时`)) }, 30000)
  })
  const close = () => new Promise((r) => {
    if (proc.exitCode !== null) return r()
    if (WIN) execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], () => r())
    else { proc.kill('SIGKILL'); setTimeout(r, 500) }
  })
  return { cdp, close }
}

let web = null
let webLog = ''
let chrome = null

try {
  await new Promise((r) => llm.listen(0, '127.0.0.1', r))
  env.DEEPSEEK_BASE_URL = `http://127.0.0.1:${llm.address().port}`

  // ① 打包、装进全新的 DSH
  const cliRoot = preinstalled ? path.resolve(preinstalled) : path.join(tmp, 'cli')
  if (!preinstalled) fs.mkdirSync(cliRoot, { recursive: true })
  const pack = run('npm', ['pack', '--pack-destination', tmp], { cwd: ROOT })
  const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'))
  if (!check('打包', pack.code === 0 && tgz, pack.out.slice(-800))) throw new Error('打包失败')
  if (!preinstalled) {
    fs.writeFileSync(path.join(cliRoot, 'package.json'), '{"private":true}')
    const inst = run('npm', ['i', `@deepseek-ai/dsh@${DSH_SPEC}`, 'pnpm@11', `--registry=${REGISTRY}`, '--no-audit', '--no-fund', '--loglevel=error'], { cwd: cliRoot })
    if (!check(`装 DSH ${DSH_SPEC}`, inst.code === 0, inst.out.slice(-800))) throw new Error('DSH 没装上')
  }
  const cliDir = path.join(cliRoot, 'node_modules', '@deepseek-ai', 'dsh')
  const actual = JSON.parse(fs.readFileSync(path.join(cliDir, 'package.json'), 'utf8')).version
  if (preinstalled && actual !== DSH_SPEC) throw new Error(`只读宿主版本不符：期待 ${DSH_SPEC}，实为 ${actual}`)
  env.PATH = `${path.join(cliRoot, 'node_modules', '.bin')}${path.delimiter}${env.PATH}`
  console.log(`  （DSH ${actual}）`)
  // 用本次安装的 DSH 自己判断版本边界，不另写一套 semver，也不把声明放行当成功能实测。
  const resolveHost = createRequire(path.join(cliDir, 'package.json')).resolve
  const { evaluatePluginCompatibility } = await import(pathToFileURL(resolveHost('@deepseek-ai/dsh-app-boot')).href)
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  for (const [allowed, versions] of [
    [true, ['0.1.0-rc.1', '0.2.2-rc.5', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '0.3.1', '0.3.42', '0.3.1-alpha.1', '0.4.0-0', '0.4.0-alpha.0', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-beta.1', '0.4.0-rc.1', '0.4.0', '0.4.1', '0.4.1-alpha.1', '0.4.1-rc.1', '0.4.99', '0.4.99-rc.1']],
    [false, ['0.1.0-alpha.1', '0.2.0-alpha.1', '0.3.0-alpha.1', '0.5.0-0', '0.5.0-alpha.1', '0.5.0-rc.1', '0.5.0', '1.0.0']],
  ]) {
    for (const version of versions) {
      const issue = evaluatePluginCompatibility(manifest, {}, version)
      check(`DSH 版本声明：${allowed ? '接受' : '拒绝'} ${version}`, (issue === undefined) === allowed, JSON.stringify(issue))
    }
  }
  const add = run(process.execPath, [path.join(cliDir, 'lib', 'bin.js'), 'plugin', '--profile', 'web', 'add', path.join(tmp, tgz)], { cwd: tmp })
  if (!check('DSH 装上插件', add.code === 0, add.out.slice(-800))) throw new Error('插件没装上')
  console.log(`  （预览版说明：${seedWelcome(cliDir)}）`)
  const work = path.join(tmp, 'work')
  fs.mkdirSync(work, { recursive: true })
  // A fresh profile can have no default workspace. Register only this disposable fixture
  // using the public host registry, then pick it through the same UI as the user.
  const workspaceFixture = path.join(tmp, 'pages-qa-workspace.cjs')
  fs.writeFileSync(workspaceFixture, `exports.name='pages-qa-workspace';exports.inject=['workspaceRegistry'];exports.apply=async(ctx)=>{await ctx.workspaceRegistry.create(${JSON.stringify(work)},'Pages QA Workspace')};`)
  const workspacePatch = path.join(tmp, 'pages-qa-workspace.yml')
  fs.writeFileSync(workspacePatch, `- insert:\n    - id: pages-qa-workspace\n      name: ${JSON.stringify(workspaceFixture)}\n`)
  const url = await new Promise((resolve) => {
    web = spawn(process.execPath, [path.join(cliDir, 'lib', 'bin.js'), 'web', '--patch', workspacePatch, '--no-open', '--port', '0', '--host', '127.0.0.1'], { env, cwd: work, stdio: ['ignore', 'pipe', 'pipe'] })
    const on = (d) => { webLog = (webLog + d).slice(-50000); const m = /dsh web: (http:\/\/\S+)/.exec(webLog); if (m) resolve(m[1]) }
    web.stdout.on('data', on)
    web.stderr.on('data', on)
    web.on('exit', () => resolve(null))
    setTimeout(() => resolve(null), 180_000)
  })
  if (!check('DSH 网页版起来了', url, webLog.slice(-1500))) throw new Error('网页版没起来')

  const bin = chromeBin()
  if (!check('找到 Chrome', bin)) throw new Error('没有 Chrome')
  chrome = launchChrome(bin)
  const { targetId } = await chrome.cdp('Target.createTarget', { url })
  const { sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true })
  if (DARK) await chrome.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, sessionId)
  const page = async (expression) => {
    const r = await chrome.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  const until = async (expression, ms = 60000, every = 500) => {
    const end = Date.now() + ms
    let v = null
    while (Date.now() < end) {
      try { v = await page(expression) } catch { v = null }
      if (v) return v
      await sleep(every)
    }
    return v
  }
  const shot = async (name) => {
    const { data } = await chrome.cdp('Page.captureScreenshot', { format: 'png' }, sessionId)
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
  }
  const composer = '[contenteditable="true"], textarea'
  const pick = `[...document.querySelectorAll('button,[role="button"]')].find(b => /^(Choose workspace|选择工作区)$/.test(b.textContent.trim()))`
  // The picker chip may render before the workspace snapshot; allow normal autoselection first.
  const first = await until(`!!document.querySelector('${composer}')`, 10000) ? 'input' : await until(`document.querySelector('${composer}') ? 'input' : (${pick}) ? 'picker' : ''`, 110000)
  if (first === 'picker') {
    await page(`(${pick}).click()`)
    const row = `[...document.querySelectorAll('[role="menuitem"], [role="option"], [role="menu"] button')].find(b => b.textContent.trim().includes('Pages QA Workspace'))`
    if (await until(`!!(${row})`, 15000)) await page(`(${row}).click()`)
  }
  if (!check('界面加载出输入框', await until(`!!document.querySelector('${composer}')`, 120000))) {
    await shot('0-entry-failed')
    throw new Error('没有输入框：' + await page('document.body.innerText.slice(0, 500)'))
  }
  const CONTINUE = `[...document.querySelectorAll('button, [role="button"]')].find((x) => /^\\s*(继续|continue)\\s*$/i.test(x.textContent || ''))`
  const dismiss = async (ms) => {
    if (!(await until(`!!${CONTINUE}`, ms))) return
    for (let i = 0; i < 5 && await page(`!!${CONTINUE}`).catch(() => false); i++) {
      await page(`${CONTINUE}.click()`).catch(() => {})
      await sleep(800 + i * 700)
    }
  }
  await dismiss(8000)
  // DSH 自己有深浅色设置（不一定跟系统）：要的和它现在的不一样，就直接改 body 上的标记（插件和 DSH 的样式看的都是它）
  const DARK_ATTR = 'document.body.hasAttribute("data-ds-dark-theme")'
  if (await page(DARK_ATTR) !== DARK) await page(`document.body.toggleAttribute('data-ds-dark-theme', ${DARK}), true`)
  const say = async (text) => {
    await page(`(() => { const el = document.querySelector('${composer}'); el.focus(); return true })()`)
    await chrome.cdp('Input.insertText', { text }, sessionId)
    await sleep(300)
    for (const type of ['keyDown', 'keyUp']) await chrome.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }, sessionId)
  }

  // ② 参数流出来时：「正在写页面…」卡片
  await say('MAKE-PAGE 帮我对比一下三款手机，做成一页给我看，带个「只看 5000 元以下」的筛选')
  const modeDeadline = Date.now() + 45_000
  while (!pagesTransport && Date.now() < modeDeadline) await sleep(100)
  if (pagesTransport === 'ptc') {
    // Under PTC the host streams a program, not show_page arguments. The
    // plugin has no partial arguments until that program actually dispatches.
    const end = Date.now() + 50_000
    while (!pageResult && Date.now() < end) await sleep(100)
    check('PTC 调用 show_page，模型收到真实页面引用', /page_id: [a-z0-9]+-[a-f0-9]{8}/.test(pageResult), JSON.stringify({ result: pageResult.slice(0, 800), model: llmLog.slice(-2) }))
    if (!pageId) throw Error('PTC did not deliver a real page result')
  } else {
    const writing = await until(`(() => { const c = document.querySelector('.dsp-card[aria-busy]'); return c && /KB/.test(c.innerText) && c.innerText })()`, 60000, 150)
    check('参数流出来时，对话里先出「正在写页面…」卡片', writing, `模型请求 ${JSON.stringify(llmLog.slice(-2))}`)
    if (writing) await shot('1-writing')
  }

  // ③ 回合结束：工具组折起来了，页面直接嵌在回复正下方，高度跟着内容
  const INLINE = `[...document.querySelectorAll('.dsp-tail .dsp-inline iframe.dsp-frame')].pop()`
  const inline = await until(`(() => { const f = ${INLINE}; return f && f.getBoundingClientRect().height > 50 && f.getAttribute('src') })()`, 60000)
  if (pagesTransport === 'ptc' && pageId && !inline) console.log('PTC evidence: plugin produced a page, but it was absent from the conversation turn tail')
  check('回合结束后，页面直接嵌在回复正下方', inline, (await page('document.body.innerText.slice(-600)').catch((e) => e.message)))
  const folded = await page(`!document.querySelector('.dsp-card[aria-busy]')`)
  check('生成中的骨架卡片不再留着', folded)
  check('模型拿到的结果里有页面地址和 page_id', /\/dsh-pages\/page\?id=.+&v=1/.test(pageResult) && pageId, pageResult)
  check('模型拿到了体检结果', /体检/.test(pageResult), pageResult)
  const dshDark = await page(DARK_ATTR)
  check(`页面地址带着 DSH 当前的深浅色（${dshDark ? 'dark' : 'light'}）`, inline && inline.endsWith(`&theme=${dshDark ? 'dark' : 'light'}`), inline)
  const fit = await until(`(() => { const f = ${INLINE}; const h = Math.round(f.getBoundingClientRect().height); return h !== 420 && h > 100 && h })()`, 20000)
  check('嵌着的页面高度跟着内容（不是写死的）', fit, String(fit))
  const probe = inline && await page(`fetch(${JSON.stringify(inline)}, { credentials: 'same-origin' }).then(async (r) => ({ status: r.status, csp: r.headers.get('content-security-policy') || '', len: (await r.text()).length }))`)
  check('页面地址能取到、回应头带沙箱', probe && probe.status === 200 && /^sandbox allow-scripts/.test(probe.csp) && probe.len > 500, JSON.stringify(probe))
  const sameOrigin = await page(`(() => { const f = ${INLINE}; try { return !!f.contentDocument } catch { return false } })()`)
  check('嵌着的页面碰不到 DSH（不同源）', !sameOrigin)
  await sleep(2000)
  await shot(`2-inline-${dshDark ? 'dark' : 'light'}`)

  // DSH 换深浅色 → 页面跟着换：示例页面深色时多 40px，高度变了就是换过去了
  if (!OWN_HTML) {
    const h0 = Math.round(await page(`${INLINE}.getBoundingClientRect().height`))
    const attr = 'document.body.hasAttribute("data-ds-dark-theme")'
    const before = await page(attr)
    await chrome.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: DARK ? 'light' : 'dark' }] }, sessionId)
    // DSH 不是「跟随系统」时，直接改 body 上的标记（插件看的就是它）
    if (!(await until(`${attr} !== ${before}`, 3000))) await page(`document.body.toggleAttribute('data-ds-dark-theme'), true`)
    const want = dshDark ? h0 - 40 : h0 + 40
    const h1 = await until(`(() => { const h = Math.round(${INLINE}.getBoundingClientRect().height); return Math.abs(h - ${want}) <= 2 && h })()`, 10000)
    check('DSH 换深浅色，嵌着的页面跟着换（不重载）', h1, `${h0} → ${await page(`Math.round(${INLINE}.getBoundingClientRect().height)`)}`)
    await sleep(800)
    await shot(`2b-inline-${dshDark ? 'light' : 'dark'}`)
    await chrome.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' }] }, sessionId)
    if (await page(attr) !== before) await page(`document.body.toggleAttribute('data-ds-dark-theme'), true`)
    await until(`Math.abs(Math.round(${INLINE}.getBoundingClientRect().height) - ${h0}) <= 2`, 5000)
  }

  // ④ 点「在右侧打开」→ 右侧栏整页
  const OPEN_RIGHT = `[...[...document.querySelectorAll('.dsp-tail .dsp-inline')].pop().querySelectorAll('.dsp-ihead button')].pop()`
  await page(`${OPEN_RIGHT}.click()`)
  const full = await until(`(() => { const f = document.querySelector('iframe.dsp-full'); return f && f.getAttribute('src') })()`, 30000)
  const idOf = (u) => (/[?&]id=([^&]+)/.exec(u || '') || [])[1]
  check('点「在右侧打开」→ 右侧栏载这一页', full && idOf(full) === idOf(inline) && /&v=1/.test(full), `${full} / ${inline}`)
  const tabTitle = await page(`document.querySelector('.dsp-tabbar b')?.textContent || ''`)
  check('右侧栏顶上是页面标题', tabTitle === PAGE.title, tabTitle)
  await sleep(2000)
  await shot('3-sidebar')

  // ⑤ 带 page_id 改一次 → v2
  await say('MAKE-V2 按价格从低到高排一下')
  const v2 = await until(`(() => { const all = document.querySelectorAll('.dsp-tail .dsp-inline'); const last = all[all.length - 1]; const ver = last && last.querySelector('.dsp-ver'); return all.length >= 2 && ver && ver.textContent })()`, 60000)
  check('改页面 → 对话里出 v2', v2 === 'v2', String(v2))
  check('v2 嵌着的页面地址是第 2 版', /&v=2&/.test(await page(`${INLINE}.getAttribute('src')`)))
  await page(`${OPEN_RIGHT}.click()`)
  const vers = await until(`(() => { const v = document.querySelector('.dsp-vers'); return v && /v2 \\/ 2/.test(v.textContent) && v.textContent })()`, 15000)
  check('右侧栏能看到 v2 / 2', vers, String(vers))
  await page(`document.querySelector('.dsp-vers button').click()`)
  const back = await until(`(() => { const f = document.querySelector('iframe.dsp-full'); return f && /&v=1/.test(f.getAttribute('src')) && f.getAttribute('src') })()`, 10000)
  check('右侧栏点「上一版」→ 载第 1 版', back, String(back))
  await sleep(1500)
  await shot('4-versions')

  // ⑥ 导出
  const BTN = (re) => `[...document.querySelectorAll('.dsp-tab .dsp-btn')].find((b) => ${re}.test(b.textContent))`
  for (const [label, re] of [['HTML', '/HTML/'], ['PNG', '/PNG/']]) {
    await page(`${BTN('/导出|Export/')}.click()`)
    await until(`!!document.querySelector('.dsp-menu')`, 5000)
    await page(`${BTN(re)}.click()`)
    const saved = await until(`(() => { const n = document.querySelector('.dsp-note'); return n && !/正在导出|Exporting/.test(n.textContent) && n.textContent })()`, 30000)
    const files = fs.existsSync(path.join(HOME, 'Downloads')) ? fs.readdirSync(path.join(HOME, 'Downloads')) : []
    check(`导出 ${label} → 存进「下载」`, saved && /已存到|Saved/.test(saved) && files.some((f) => f.toLowerCase().endsWith('.' + label.toLowerCase())), `${saved} / ${files.join(',')}`)
    const file = files.find((f) => f.toLowerCase().endsWith('.' + label.toLowerCase()))
    const content = file && fs.readFileSync(path.join(HOME, 'Downloads', file))
    if (label === 'PNG') {
      check('PNG 有真实图像头和非零宽高', content?.length > 33 && content.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && content.toString('ascii', 12, 16) === 'IHDR' && content.readUInt32BE(16) > 0 && content.readUInt32BE(20) > 0)
    } else if (!OWN_HTML) {
      check('HTML 包含所选 v1 的内容（不是空页或 v2）', content?.toString('utf8').includes('三台旗舰，各让一步') && !content.toString('utf8').includes('按价格从低到高'))
    }
  }
  await shot('5-export')

  // 全部页面：一页（改过两版），有缩略图
  await page(`${BTN('/全部页面|All pages/')}.click()`)
  const items = await until(`(() => { const g = document.querySelectorAll('.dsp-gitem'); return g.length && [g.length, !!g[0].querySelector('img'), g[0].textContent] })()`, 15000)
  check('「全部页面」里有这一页，带缩略图', items && items[0] === 1 && items[1] && /2/.test(items[2]), JSON.stringify(items))
  await sleep(1200)
  await shot('6-gallery')

  // ⑦ 页面里的 localStorage：对话里勾上筛选 → 存进 DSH → 重开 DSH 还勾着
  // 沙箱里的页面多半在单独的进程里（不在主页面的框架树上）：按地址找到那个 iframe 目标，接上去算
  const frameEval = async (urlPart, expression) => {
    const { targetInfos } = await chrome.cdp('Target.getTargets')
    const t = targetInfos.find((x) => x.type === 'iframe' && x.url.includes(urlPart))
    if (t) {
      const { sessionId: s2 } = await chrome.cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })
      try {
        const r = await chrome.cdp('Runtime.evaluate', { expression, returnByValue: true }, s2)
        return r.result && r.result.value
      } finally {
        chrome.cdp('Target.detachFromTarget', { sessionId: s2 }).catch(() => {})
      }
    }
    const { frameTree } = await chrome.cdp('Page.getFrameTree', {}, sessionId)
    const all = []
    ;(function walk(n) { all.push(n.frame); (n.childFrames || []).forEach(walk) })(frameTree)
    const f = all.find((x) => x.url.includes(urlPart))
    if (!f) return undefined
    const { executionContextId } = await chrome.cdp('Page.createIsolatedWorld', { frameId: f.id, worldName: 'e2e' }, sessionId)
    const r = await chrome.cdp('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true }, sessionId)
    return r.result && r.result.value
  }
  const V2 = `id=${pageId}&v=2&theme=`
  let clicked
  for (let i = 0; i < 10 && clicked !== true; i++) {
    clicked = await frameEval(V2, `(() => { const c = document.getElementById('cheap'); if (!c) return 'none'; c.click(); return c.checked })()`).catch((e) => e.message)
    if (clicked !== true) await sleep(300)
  }
  const stateFile = path.join(HOME, '.dsh', 'dsh-pages', 'pages', pageId, 'state.json')
  let stored = null
  for (let i = 0; i < 20 && !stored; i++) {
    await sleep(250)
    try { stored = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { stored = null }
  }
  check('页面里勾上筛选 → 存进 DSH', clicked === true && stored && stored.cheap === '1', `${clicked} / ${JSON.stringify(stored)}`)
  await chrome.cdp('Page.reload', {}, sessionId)
  await sleep(1500)
  const kept = await until(`(() => { const f = [...document.querySelectorAll('.dsp-tail .dsp-inline iframe.dsp-frame')].pop(); return !!(f && f.getBoundingClientRect().height > 50) })()`, 60000)
  let still
  for (let i = 0; i < 20 && still !== true; i++) {
    still = kept ? await frameEval(V2, `document.getElementById('cheap') && document.getElementById('cheap').checked`).catch(() => undefined) : undefined
    if (still !== true) await sleep(300)
  }
  check('重开 DSH，页面里还勾着（localStorage 按页面存着）', still === true, `${kept} / ${still}`)

  // ⑦a 真浏览器卸载时的状态修复：在测试页暂扣旧请求，重载后再把原请求送到真实 DSH。
  if (!OWN_HTML && still === true) {
    const stateApi = '/dsh-pages/api/state'
    const findCheckbox = (expr) => frameEval(V2, expr)
    const clickCheckbox = `(() => { const c = document.querySelector('#cheap'); if (!c) return null; c.click(); return c.checked })()`
    await page(`(() => {
      window.__dspBeforeSaveTestReload = true
      const original = window.fetch
      window.fetch = function (input, init) {
        if (typeof input === 'string' && input.endsWith('/dsh-pages/api/state') && !init?.keepalive && !window.__heldPagesSave) {
          window.__heldPagesSave = init.body
          return new Promise(() => {})
        }
        return original.apply(this, arguments)
      }
      return true
    })()`)
    const older = await findCheckbox(clickCheckbox)
    const held = await until('window.__heldPagesSave || false', 8000, 50)
    if (!held || older !== false) throw new Error('没截获浏览器的旧保存')
    const oldOps = JSON.parse(held)
    // 测试用独立数据；让磁盘上初值与浏览器最后一笔不同，排除没保存却碰巧读回相同值。
    fs.writeFileSync(stateFile, JSON.stringify({ cheap: '0', untouched: 'acceptance-fixture' }))
    const latest = await findCheckbox(clickCheckbox)
    await sleep(100)
    await chrome.cdp('Page.reload', {}, sessionId)
    const reloaded = await until(`!window.__dspBeforeSaveTestReload && !!(${INLINE})`, 60000)
    const late = reloaded && await page(`fetch(${JSON.stringify(stateApi)}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(held)} }).then((r) => r.status)`)
    let visible
    for (let i = 0; i < 20 && visible !== true; i++) {
      visible = await findCheckbox("document.querySelector('#cheap')?.checked").catch(() => null)
      if (visible !== true) await sleep(250)
    }
    const afterSave = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    check('真实浏览器重载后，晚到的旧保存不回退新值，无关数据仍在',
      latest === true && oldOps.ops?.set?.cheap === '0' && late === 200 && visible === true &&
      afterSave.cheap === '1' && afterSave.untouched === 'acceptance-fixture',
      JSON.stringify({ latest, late, visible, afterSave }))
    const good = fs.readFileSync(stateFile)
    const damaged = Buffer.from('{"keep":"acceptance-fixture"', 'utf8')
    const tryState = (ops) => page(`fetch(${JSON.stringify(stateApi)}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ id: pageId, ops }))} }).then((r) => r.status)`)
    try {
      fs.writeFileSync(stateFile, damaged)
      const changed = await tryState({ set: { cheap: '0' } })
      const reset = await tryState({ clear: true })
      check('真实 DSH 拒绝对读坏状态做修改或重置，原始字节没变',
        changed === 500 && reset === 500 && fs.readFileSync(stateFile).equals(damaged), `${changed} / ${reset}`)
    } finally {
      fs.writeFileSync(stateFile, good)
    }
  }

  // ⑦b 只在右侧框里取消勾选，再核对对话框及磁盘。不要为选框而在每个候选框执行点击。
  const evalFrame = async (id, expression) => {
    if (id.startsWith('frame:')) {
      const { executionContextId } = await chrome.cdp('Page.createIsolatedWorld', { frameId: id.slice(6), worldName: 'pages-qa' }, sessionId)
      const r = await chrome.cdp('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true }, sessionId)
      return r.exceptionDetails ? undefined : r.result?.value
    }
    const { sessionId: s2 } = await chrome.cdp('Target.attachToTarget', { targetId: id, flatten: true })
    try {
      const r = await chrome.cdp('Runtime.evaluate', { expression, returnByValue: true }, s2)
      return r.exceptionDetails ? undefined : r.result?.value
    } finally {
      await chrome.cdp('Target.detachFromTarget', { sessionId: s2 }).catch(() => {})
    }
  }
  const widths = async () => page(`(() => {
    const side = document.querySelector('iframe.dsp-full')
    const inline = ${INLINE}
    if (!side || !inline || side.getBoundingClientRect().height < 200) return null
    return [inline, side].map(f => Math.round(f.getBoundingClientRect().width))
  })()`)
  const selectFrames = async (want) => {
    if (!want || Math.abs(want[0] - want[1]) <= 4) return null
    const { targetInfos } = await chrome.cdp('Target.getTargets')
    const out = []
    for (const t of targetInfos.filter(t => t.type === 'iframe' && t.url.includes(V2))) {
      const info = await evalFrame(t.targetId, "[innerWidth, document.querySelector('#cheap')?.checked]").catch(() => null)
      if (info && typeof info[1] === 'boolean') out.push({ id: t.targetId, width: info[0], checked: info[1] })
    }
    const uniquePair = rows => {
      const hits = want.map(w => rows.filter(x => Math.abs(x.width - w) <= 2))
      return hits.every(a => a.length === 1) ? hits.map(([x]) => x) : null
    }
    const oopif = uniquePair(out)
    if (oopif) return oopif
    // Chrome may keep both sandboxed iframes inside the tab rather than expose
    // two iframe targets. Identify both by URL and viewport before clicking either.
    const { frameTree } = await chrome.cdp('Page.getFrameTree', {}, sessionId)
    const frames = []
    ;(function walk(node) { if (node.frame.url.includes(V2)) frames.push(node.frame); (node.childFrames || []).forEach(walk) })(frameTree)
    const local = []
    for (const f of frames) {
      const id = `frame:${f.id}`
      const info = await evalFrame(id, "[innerWidth, document.querySelector('#cheap')?.checked]").catch(() => null)
      if (info && typeof info[1] === 'boolean') local.push({ id, width: info[0], checked: info[1] })
    }
    return uniquePair(local)
  }
  const readCheap = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')).cheap } catch { return undefined } }
  await page(`${OPEN_RIGHT}.click()`)
  let initial, want
  for (let i = 0; i < 35; i++) {
    want = await widths()
    initial = await selectFrames(want)
    if (initial?.every(f => f.checked === true) && readCheap() === '1') break
    await sleep(250)
  }
  let sideOff, inlineAfter, sideAfter
  if (initial?.every(f => f.checked === true) && readCheap() === '1') {
    sideOff = await evalFrame(initial[1].id, `(() => {
      const c = document.querySelector('#cheap')
      if (!c?.checked || Math.abs(innerWidth - ${want[1]}) > 2 || !location.search.includes(${JSON.stringify(V2)})) return null
      c.click()
      return c.checked
    })()`)
    const waitTo = Date.now() + 5000
    while (readCheap() !== '0' && Date.now() < waitTo) await sleep(100)
    await evalFrame(initial[0].id, `Math.abs(innerWidth - ${want[0]}) <= 2 && document.dispatchEvent(new Event('pointerover'))`).catch(() => {})
    for (let i = 0; i < 25; i++) {
      const current = await selectFrames(await widths())
      ;[inlineAfter, sideAfter] = (current || []).map(f => f.checked)
      if (inlineAfter === false && sideAfter === false) break
      await sleep(250)
    }
  }
  await shot('6b-two-views')
  check('对话里和右侧栏同时开着：右侧改了，对话里那份一回去就是新的',
    sideOff === false && inlineAfter === false && sideAfter === false && readCheap() === '0',
    JSON.stringify({ want, before: initial?.map(f => f.checked), sideOff, inlineAfter, sideAfter, stored: readCheap() }))

  // ⑧ 手机宽度：对话里的页面不撑出横向滚动，标题栏按钮都在屏幕里，「在右侧打开」能看到整页
  await chrome.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId)
  await sleep(1500)
  // 手机上右侧栏盖满整屏：先收起来回到对话
  await page(`document.querySelector('[aria-label="收起右侧边栏"], [aria-label="Collapse right sidebar"]')?.click(), true`)
  await sleep(1200)
  await shot('7a-phone')
  const phone = await page(`(() => {
    const box = [...document.querySelectorAll('.dsp-tail .dsp-inline')].pop()
    if (!box) return { box: false }
    box.scrollIntoView({ block: 'start' })
    const r = box.getBoundingClientRect()
    const btns = [...box.querySelectorAll('.dsp-ihead button')].map((b) => Math.round(b.getBoundingClientRect().right))
    const hit = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + 80, innerHeight - 10))
    return { box: true, seen: !!(hit && box.contains(hit)), left: Math.round(r.left), right: Math.round(r.right), btns, page: document.documentElement.scrollWidth }
  })()`)
  await sleep(800)
  await shot('7b-phone-inline')
  check('手机宽度：嵌着的页面和按钮都在屏幕里', phone.box && phone.seen && phone.left >= 0 && phone.right <= 390 && phone.btns.every((x) => x <= 390) && phone.page <= 392, JSON.stringify(phone))
  await page(`${OPEN_RIGHT}.click()`)
  const phoneFull = await until(`(() => { const f = document.querySelector('iframe.dsp-full'); if (!f) return false; const r = f.getBoundingClientRect(); return r.width > 300 && r.height > 300 && r.left >= -1 && r.right <= 391 && [Math.round(r.width), Math.round(r.height)] })()`, 10000)
  await sleep(1200)
  await shot('7c-phone-open')
  check('手机宽度：「在右侧打开」能看到整页', phoneFull, JSON.stringify(phoneFull))

  // ⑨ 「我的页面」里删掉：点两下才删，挪进回收站
  await chrome.cdp('Emulation.clearDeviceMetricsOverride', {}, sessionId)
  await sleep(800)
  await page(`${BTN('/全部页面|All pages/')}.click()`)
  await until(`!!document.querySelector('.dsp-gdel')`, 10000)
  await page(`document.querySelector('.dsp-gdel').click()`)
  const armed = await until(`(() => { const b = document.querySelector('.dsp-gdel.arm'); return b && b.textContent })()`, 3000, 100)
  await page(`document.querySelector('.dsp-gdel').click()`)
  const gone = await until(`!document.querySelector('.dsp-gitem')`, 5000)
  const trashed = fs.existsSync(path.join(HOME, '.dsh', 'dsh-pages', 'trash')) && fs.readdirSync(path.join(HOME, '.dsh', 'dsh-pages', 'trash')).some((n) => n.endsWith(pageId))
  check('「我的页面」点两下删掉，页面挪进回收站', armed && gone && trashed, `${armed} / ${gone} / ${trashed}`)

  // ⑩ 套模板：模型只给 template + data，插件排成页面，照样嵌在对话里、体检
  const oldId = pageId
  await say('MAKE-TPL 做个搬家清单')
  const tplSrc = await until(`(() => { const f = ${INLINE}; const s = f && f.getAttribute('src'); return s && !s.includes('${oldId}') && f.getBoundingClientRect().height > 100 && s })()`, 60000)
  await sleep(800)
  await shot('9-template')
  check('套模板：对话里嵌出清单页', tplSrc, String(tplSrc))
  check('套模板：模型拿到的结果里说了用的哪个模板、体检没问题', /用的清单模板/.test(pageResult) && /体检：没发现问题/.test(pageResult), pageResult)
  const tplHtml = tplSrc ? await page(`fetch(${JSON.stringify(tplSrc)}).then((r) => r.text())`) : ''
  check('套模板：页面是插件排的（带模板标记和勾选框）', /content="checklist"/.test(tplHtml) && /class="todo"/.test(tplHtml), tplHtml.slice(0, 300))

  const errs = webLog.split('\n').filter((l) => /dsh-pages/i.test(l) && /error|fail|失败/i.test(l))
  check('DSH 日志里没有插件报错', !errs.length, errs.slice(0, 5).join('\n'))
} catch (e) {
  check('没有异常', false, (e && e.stack) || e)
} finally {
  if (failed().length) console.log(`\n—— DSH 日志（最后 3000 字）——\n${webLog.slice(-3000).replace(/([?&]token=)[^\s&]+/g, '$1[redacted]')}`)
  if (chrome) await chrome.close()
  if (web) {
    if (WIN) execFile('taskkill', ['/pid', String(web.pid), '/T', '/F'], () => {})
    else web.kill('SIGTERM')
  }
  llm.close()
  console.log(`\n${results.length - failed().length}/${results.length} 通过；截图在 ${SHOTS}${KEEP ? `；临时目录 ${tmp}` : ''}`)
  if (!KEEP) {
    await sleep(1500)
    if (!SHOTS.startsWith(tmp)) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
  }
  process.exit(failed().length ? 1 : 0)
}
