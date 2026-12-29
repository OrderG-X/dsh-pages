/**
 * 客户端测试（不用开 DSH）：node --test test/test-client.mjs
 *
 * 假的 __ModuleLoader__ / react / ctx 把 lib/client.js 跑一遍：四处都注册上；
 * 卡片在生成中 / 写好 / 出错时画对东西；回复下方默认直接嵌页面、card 是缩略图；
 * 点一下按 id + 版本打开右侧栏；右侧栏没参数是「我的页面」，有参数载那一页。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

let onEffect = () => {}
let stateSlots = null
let stateIdx = 0
const react = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  useState: (init) => {
    if (!stateSlots) return [typeof init === 'function' ? init() : init, () => {}]
    const i = stateIdx++
    if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init
    return [stateSlots[i], (v) => { stateSlots[i] = typeof v === 'function' ? v(stateSlots[i]) : v }]
  },
  useEffect: (fn) => onEffect(fn),
  useRef: (v = null) => ({ current: v }),
}
let mod
globalThis.window = { __ModuleLoader__: { load: ({ factory }) => { mod = factory((name) => (name === 'react' ? react : null)) } } }
new Function(src)()

const regs = []
const opened = []
const tabTypes = []
const turnDefs = []
const ctx = {
  uiConversation: { events: { register: (d) => { turnDefs.push(d); return () => {} } } },
  slots: {
    inject: (_name, fn) => fn(),
    register: (opts, render) => { regs.push({ opts, render }); return () => {} },
  },
  locale: { register: () => () => {}, t: (k) => k },
  sidebarRight: { openTab: (kind, opts) => opened.push({ kind, opts }) },
  sidebarRightTabs: { register: (d) => { tabTypes.push(d); return () => {} } },
  effect: (fn) => fn(),
}
mod.apply(ctx)

/** 把 createElement 记下的树展开：函数组件就地调用 */
function expand(node) {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') return expand(node.type({ ...node.props, children: node.children }))
  return { ...node, children: node.children.map(expand) }
}
function texts(node, out = []) {
  if (node == null) return out
  if (typeof node === 'string' || typeof node === 'number') out.push(String(node))
  else if (Array.isArray(node)) node.forEach((n) => texts(n, out))
  else if (typeof node === 'object') node.children && node.children.forEach((n) => texts(n, out))
  return out
}
function find(node, pred) {
  if (node == null || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, pred); if (f) return f } return null }
  if (pred(node)) return node
  return find(node.children, pred)
}

const card = regs.find((r) => r.opts.name === 'tool.call.toolview')
const tail = regs.find((r) => r.opts.name === 'conversation.chat.turnTail')
const tab = regs.find((r) => r.opts.name === 'sidebar.right.pane.tab')
const reader = (o) => ({ text: (k) => o[k], complete: () => true })
const ID = 'mh8x2k1a-0a1b2c3d'

test('四处都注册上', () => {
  assert.ok(tail)
  assert.equal(turnDefs.length, 2)
  assert.equal(card.opts.key, 'show_page')
  assert.equal(tab.opts.key, '@orderg-x/dsh-pages')
  assert.equal(tabTypes[0].kind, 'dsh-pages-view')
  assert.equal(tabTypes[0].id, tab.opts.key)
  assert.equal(tabTypes[0].guide[0].id, 'gallery')
})

test('生成中：标题 + 已写多少，没有缩略图', () => {
  const block = { phase: 'preparing', name: 'show_page', args: reader({ title: '三款手机对比', html: 'x'.repeat(3000) }) }
  const tree = expand(card.render({ phase: 'preparing', block, callId: 'c1', toolName: 'show_page' }))
  const s = texts(tree).join(' ')
  assert.match(s, /三款手机对比/)
  assert.match(s, /2\.9 KB/)
  assert.equal(find(tree, (n) => n.type === 'iframe'), null)
})

test('参数还是半截 JSON 时不抛错', () => {
  const block = { phase: 'start', name: 'show_page', argsRaw: '{"title":"半截', args: { text: () => { throw new Error('boom') } } }
  const tree = expand(card.render({ phase: 'start', block }))
  assert.match(texts(tree).join(' '), /writing|正在写/)
})

test('写好了：工具组里缩成一行，点一下在右侧打开', () => {
  const block = {
    kind: 'tool-result',
    call: { name: 'show_page', argsRaw: JSON.stringify({ title: '三款手机对比', html: '<p>x</p>' }) },
    content: [{ type: 'text', text: `已显示页面「三款手机对比」\npage_id: ${ID}\n/dsh-pages/page?id=${ID}&v=2` }],
    isError: false,
  }
  const tree = expand(card.render({ phase: 'result', block }))
  assert.equal(tree.type, 'button')
  assert.equal(find(tree, (n) => n.type === 'iframe'), null)
  assert.match(texts(tree).join(''), /三款手机对比 · v2/)
  tree.props.onClick()
  assert.deepEqual(opened.pop(), { kind: 'dsh-pages-view', opts: { params: { id: ID, v: 2, title: '三款手机对比' } } })
  // 原型的结果没有版本号：当最新版
  const old = expand(card.render({ phase: 'result', block: { ...block, content: [{ type: 'text', text: `x\n/dsh-pages/page?id=${ID}` }] } }))
  old.props.onClick()
  assert.deepEqual(opened.pop().opts.params, { id: ID, v: 0, title: '三款手机对比' })
})

/** 照 DSH 的事件流跑一遍按回合收集的定义 */
function runTurn(events) {
  const def = turnDefs[0]
  let state
  for (const event of events) {
    const m = def.match(event)
    if (!m) continue
    state = m.role === 'start' ? def.start({}, { event }) : def.update({ state }, { event })
  }
  return def.buildLocationData({ state }, 'turn', undefined)
}
const call = (callId, name, args) => ({ type: 'tool/call', seq: 2, data: { turn: 1, callId, name, arguments: JSON.stringify(args) } })
const result = (callId, text, extra = {}) => ({ type: 'tool/result', seq: 3, surfaceOp: 'append', data: { turn: 1, message: { source: { callId }, content: [{ type: 'text', text }], isError: false, ...extra } } })

test('按回合收集：只收 show_page 成功的结果，替换进来的副本不重复', () => {
  const loc = runTurn([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    call('a', 'show_page', { title: '对比', html: '<p>x</p>' }),
    call('b', 'bash', { command: 'echo /dsh-pages/page?id=zzzzzzzz-00000000' }),
    result('b', '/dsh-pages/page?id=zzzzzzzz-00000000'),
    result('a', `已显示\n/dsh-pages/page?id=${ID}&v=1`),
    { ...result('a', `已显示\n/dsh-pages/page?id=${ID}&v=1`), surfaceOp: 'replace' },
    call('c', 'show_page', { title: '坏的', html: '' }),
    result('c', 'html 不能为空', { isError: true }),
  ])
  assert.equal(loc.key, 'dsh-pages-turn')
  assert.deepEqual(loc.value.pages.map((p) => [p.id, p.v, p.title, p.display]), [[ID, 1, '对比', 'inline']])
})

test('同一回合改了同一页几次：只留最后一版', () => {
  const loc = runTurn([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    call('a', 'show_page', { title: '对比', html: '<p>x</p>' }),
    result('a', `/dsh-pages/page?id=${ID}&v=1`),
    call('b', 'show_page', { title: '对比（修好）', html: '<p>y</p>', page_id: ID, display: 'card' }),
    result('b', `/dsh-pages/page?id=${ID}&v=2`),
  ])
  assert.deepEqual(loc.value.pages.map((p) => [p.v, p.title, p.display]), [[2, '对比（修好）', 'card']])
})

test('回复下方：默认把页面直接嵌在对话里，带深浅色', () => {
  const loc = runTurn([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    call('a', 'show_page', { title: '计算器', html: '<p>x</p>' }),
    result('a', `已显示\n/dsh-pages/page?id=${ID}&v=1`),
  ])
  const turn = { data: new Map([[loc.key, loc.value]]), end: { seq: 9 } }
  const tree = expand(tail.render({ turn, seq: 9, t: (k) => k, open: (id, v, title) => opened.push({ id, v, title }) }))
  const frame = find(tree, (n) => n.type === 'iframe')
  assert.equal(frame.props.className, 'dsp-frame')
  assert.equal(frame.props.src, `/dsh-pages/page?id=${ID}&v=1&theme=light`)
  assert.match(frame.props.sandbox, /allow-scripts/)
  assert.doesNotMatch(frame.props.sandbox, /allow-same-origin/)
  assert.equal(frame.props.style.height, '420px')
  assert.equal(frame.props.scrolling, 'no')
  const go = find(tree, (n) => n.type === 'button' && texts(n).join('').includes('openRight'))
  go.props.onClick()
  assert.deepEqual(opened.pop(), { id: ID, v: 1, title: '计算器' })
})

test('回复下方：体检量过高度的页面一开始就按那个高度，载好前盖着骨架', () => {
  const loc = runTurn([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    call('a', 'show_page', { title: '计算器', html: '<p>x</p>' }),
    result('a', `已显示\n/dsh-pages/page?id=${ID}&v=3&h=636`),
  ])
  assert.equal(loc.value.pages[0].h, 636)
  const turn = { data: new Map([[loc.key, loc.value]]), end: { seq: 9 } }
  const tree = expand(tail.render({ turn, seq: 9, t: (k) => k, open: () => {} }))
  const frame = find(tree, (n) => n.type === 'iframe')
  assert.equal(frame.props.style.height, '636px')
  assert.equal(frame.props.src, `/dsh-pages/page?id=${ID}&v=3&theme=light`)
  assert.ok(find(tree, (n) => n.props && n.props.className === 'dsp-loading'))
})

test('回复下方：display 是 card 时画成缩略图卡片，点一下在右侧打开', () => {
  const loc = runTurn([
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    call('a', 'show_page', { title: '三款手机对比', html: '<p>x</p>', display: 'card' }),
    result('a', `已显示\n/dsh-pages/page?id=${ID}&v=1`),
  ])
  const turn = { data: new Map([[loc.key, loc.value]]), end: { seq: 9 } }
  const tree = expand(tail.render({ turn, seq: 9, t: (k) => k, open: (id, v, title) => opened.push({ id, v, title }) }))
  // 用体检时截好的图，不跑活页面
  assert.equal(find(tree, (n) => n.type === 'iframe'), null)
  assert.equal(find(tree, (n) => n.type === 'img').props.src, `/dsh-pages/api/thumb?id=${ID}&v=1&theme=light`)
  const cardEl = find(tree, (n) => n.props && n.props.role === 'button')
  cardEl.props.onClick()
  assert.deepEqual(opened.pop(), { id: ID, v: 1, title: '三款手机对比' })
  let prevented = false
  cardEl.props.onKeyDown({ key: 'Enter', preventDefault: () => { prevented = true } })
  assert.ok(prevented)
  opened.pop()
  // 没做页面的回合什么都不画
  assert.equal(tail.render({ turn: { data: new Map(), end: { seq: 9 } }, t: (k) => k, open: () => {} }), null)
})

test('出错时说人话', () => {
  const block = { kind: 'tool-result', call: { name: 'show_page', argsRaw: '{}' }, content: [], isError: true, error: { message: 'html 不能为空' } }
  const tree = expand(card.render({ phase: 'result', block }))
  assert.match(texts(tree).join(''), /html 不能为空/)
})

test('右侧栏：没参数时是「我的页面」，有参数时载那一页那一版', () => {
  const empty = expand(tab.render({ t: (k) => k, useTabInfo: () => ({ tab: { navigation: {} } }) }))
  assert.equal(find(empty, (n) => n.type === 'iframe'), null)
  assert.match(texts(empty).join(' '), /gallery/)
  const full = expand(tab.render({ t: (k) => k, useTabInfo: () => ({ tab: { navigation: { params: { id: ID, v: 2, title: '对比' }, revision: 2 } } }) }))
  const frame = find(full, (n) => n.type === 'iframe')
  assert.equal(frame.props.src, `/dsh-pages/page?id=${ID}&v=2&theme=light`)
  assert.equal(frame.props.className, 'dsp-full')
  assert.doesNotMatch(frame.props.sandbox, /allow-same-origin/)
  const s = texts(full).join(' ')
  assert.match(s, /对比/)
  assert.match(s, /exportBtn/)
  assert.match(s, /all/)
})

test('页面存的改动合成一份：后来的盖前面的，清空之后从头算', () => {
  const { mergeOps } = mod._test
  let o = mergeOps(null, { clear: false, set: { a: '1', b: '2' }, del: [] })
  o = mergeOps(o, { clear: false, set: { c: '3' }, del: ['a'] })
  assert.deepEqual(o, { clear: false, set: { b: '2', c: '3' }, del: ['a'] })
  o = mergeOps(o, { clear: false, set: { a: '9' }, del: [] })
  assert.deepEqual(o, { clear: false, set: { b: '2', c: '3', a: '9' }, del: [] })
  assert.deepEqual(mergeOps(o, { clear: true, set: { z: '1' }, del: [] }), { clear: true, set: { z: '1' }, del: [] })
})

test('页面地址只认结果最后一行：标题里写了别的页面地址也不会认错', () => {
  const OTHER = 'aaaaaaaa-11111111'
  const text = `已显示页面「/dsh-pages/page?id=${OTHER}&v=1」：页面直接嵌在对话里。\npage_id: ${ID}\n/dsh-pages/page?id=${ID}&v=3&h=500`
  assert.deepEqual(mod._test.pageRefOf({ content: [{ type: 'text', text }] }), { id: ID, v: 3, h: 500 })
  assert.equal(mod._test.pageRefOf({ content: [{ type: 'text', text: `/dsh-pages/page?id=${OTHER}&v=1 还有别的` }] }), null)

  // 改名前的结果（/dsh-artifacts/…）照样认，旧会话里的页面还在
  assert.deepEqual(mod._test.pageRefOf({ content: [{ type: 'text', text: `x\n/dsh-artifacts/page?id=${ID}&v=2` }] }), { id: ID, v: 2, h: 0 })
})

test('页面存的改动：重载前等正在存的都存好；没存上就放回去再试，不算存好', async () => {
  const { saveState, flushState } = mod._test
  const ID2 = 'savesave-22222222'
  const sent = []
  let finish = null
  globalThis.fetch = (url, opts) => new Promise((resolve) => {
    sent.push(JSON.parse(opts.body).ops)
    finish = (ok) => resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(ok ? { ok: true } : { error: 'disk' }) })
  })
  try {
    saveState(ID2, { clear: false, set: { a: '1' }, del: [] })
    const first = flushState(ID2)
    // 第一条还在路上：再来要重载的，等它
    let done = null
    flushState(ID2).then((ok) => { done = ok })
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(sent.length, 1)
    assert.equal(done, null)
    finish(true)
    assert.equal(await first, true)
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(done, true)

    // 没存上：结果是 false；后来又改了的排在它后面，一起再存
    saveState(ID2, { clear: false, set: { b: '2' }, del: [] })
    const second = flushState(ID2)
    await new Promise((r) => setTimeout(r, 0))
    finish(false)
    assert.equal(await second, false)
    saveState(ID2, { clear: false, set: { c: '3' }, del: ['b'] })
    const third = flushState(ID2)
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(sent.at(-1), { clear: false, set: { c: '3' }, del: ['b'] })
    finish(true)
    assert.equal(await third, true)
  } finally {
    delete globalThis.fetch
  }
})

test('客户端契约：currentSid 读 sidebarRight.mounted，sendToAi 走 conversation.send 与 prompt 兜底', async () => {
  const { bindOptional, currentSid, sendToAi, formatAction, makeT } = mod._test
  const sent = []
  const prompted = []
  const disposers = []
  let active = 'sess-mounted'
  let useFallback = false
  const mockSessions = {
    scope: (id) => ({ get: (k) => (k === 'conversation' && !useFallback ? { send: (text) => { sent.push({ id, text }) } } : null) }),
    binding: (id) => ({ session: { prompt: (parts, mode) => { prompted.push({ id, parts, mode }); return { ok: true } } } }),
  }
  bindOptional({
    sidebarRight: { mounted: { getSnapshot: () => active } },
    inject: (deps, fn) => { if (deps.includes('sessions')) fn({ sessions: mockSessions, effect: (f) => disposers.push(f()) }) },
    effect: (f) => disposers.push(f()),
  })
  try {
    assert.equal(currentSid(), 'sess-mounted')
    const t = makeT({})
    const msg = formatAction(t, '对比页', '选方案 B\x00\x07')
    assert.equal(msg, '[页面「对比页」]\n选方案 B')
    await sendToAi('', msg)
    assert.deepEqual(sent, [{ id: 'sess-mounted', text: '[页面「对比页」]\n选方案 B' }])
    useFallback = true
    await sendToAi('sess-explicit', 'hello')
    assert.deepEqual(prompted, [{ id: 'sess-explicit', parts: [{ type: 'text', text: 'hello' }], mode: 'queue' }])
    active = ''
    await assert.rejects(sendToAi('', 'hello'), { code: 'nosession' })
  } finally {
    disposers.forEach((d) => typeof d === 'function' && d())
  }
})

test('客户端契约：Frame 拦截无口令伪造消息与擅自跳转，放行持口令消息并做 600ms 节流与清洗', () => {
  const { Frame } = mod._test
  const listeners = new Set()
  const origAdd = globalThis.window.addEventListener
  const origRem = globalThis.window.removeEventListener
  globalThis.window.addEventListener = (t, fn) => { if (t === 'message') listeners.add(fn) }
  globalThis.window.removeEventListener = (t, fn) => { if (t === 'message') listeners.delete(fn) }
  const effects = []
  onEffect = (fn) => { effects.push(fn) }
  try {
    const received = []
    const postedToFrame = []
    const fakeWin = { postMessage: (m) => postedToFrame.push(m) }
    const iframe = Frame({ id: ID, v: 1, theme: 'light', title: '测试', onAction: (text, label) => received.push({ text, label }) })
    // 绑定 ref.current 为假 iframe 元素并执行 effect + 首次预期 onLoad
    iframe.props.ref.current = { contentWindow: fakeWin, src: iframe.props.src }
    const cleanups = effects.map((fn) => fn()).filter((f) => typeof f === 'function')
    iframe.props.onLoad()
    const tokenMsg = postedToFrame.find((m) => m && m.type === 'dsp-action-token')
    assert.ok(tokenMsg && typeof tokenMsg.token === 'string' && tokenMsg.token.length >= 16)
    const dispatch = (data, source = fakeWin) => { for (const fn of listeners) fn({ source, data }) }
    // 伪造消息（缺口令 / 错口令 / 错来源）必须全部丢弃
    dispatch({ type: 'dsp-action', text: 'forged-no-token' })
    dispatch({ type: 'dsp-action', text: 'forged-bad-token', token: 'wrong' })
    dispatch({ type: 'dsp-action', text: 'forged-other-win', token: tokenMsg.token }, {})
    assert.deepEqual(received, [])
    // 携带正确口令放行并做清洗；600ms 内连发被父页节流
    dispatch({ type: 'dsp-action', text: '  ok\u0000\r\nline2  ', label: 'Btn', token: tokenMsg.token })
    dispatch({ type: 'dsp-action', text: 'too-fast', token: tokenMsg.token })
    assert.deepEqual(received, [{ text: 'ok\nline2', label: 'Btn' }])
    // 页面擅自跳转（非预期 onLoad）：旧口令立刻作废
    iframe.props.onLoad()
    dispatch({ type: 'dsp-action', text: 'after-nav', token: tokenMsg.token })
    assert.equal(received.length, 1)
    cleanups.forEach((c) => c())
  } finally {
    onEffect = () => {}
    globalThis.window.addEventListener = origAdd
    globalThis.window.removeEventListener = origRem
  }
})

test('客户端契约：probeStudio 不永久缓存 false，成功探测后缓存 true', async () => {
  const { probeStudio, resetStudioProbe } = mod._test
  let calls = 0
  let mode = 'fail'
  globalThis.fetch = async () => {
    calls++
    if (mode === 'fail') throw new Error('network glitch')
    if (mode === '404') return { status: 404, ok: false, json: async () => ({}) }
    return { status: 200, ok: true, json: async () => ({ ok: true }) }
  }
  try {
    resetStudioProbe()
    assert.equal(await probeStudio(), false)
    mode = '404'
    assert.equal(await probeStudio(), false)
    assert.equal(calls, 2)
    mode = 'ok'
    assert.equal(await probeStudio(), true)
    assert.equal(await probeStudio(), true)
    assert.equal(calls, 3)
  } finally {
    resetStudioProbe()
    delete globalThis.fetch
  }
})

test('客户端契约：InlinePage 收到页面回传时先展示父界面确认条，必须由用户点击确认才发给 AI', async () => {
  const { InlinePage, bindOptional, makeT } = mod._test
  const sent = []
  const disposers = []
  const mockSessions = {
    scope: (id) => ({ get: (k) => (k === 'conversation' ? { send: (text) => { sent.push({ id, text }) } } : null) }),
  }
  bindOptional({
    sidebarRight: { mounted: { getSnapshot: () => 'sess-confirm' } },
    inject: (deps, fn) => { if (deps.includes('sessions')) fn({ sessions: mockSessions, effect: (f) => disposers.push(f()) }) },
    effect: (f) => disposers.push(f()),
  })
  const t = makeT({})
  stateSlots = []
  const render = () => {
    stateIdx = 0
    return InlinePage({ id: ID, v: 1, h: 420, title: '测验', t, open: () => {}, sid: 'sess-confirm' })
  }
  try {
    let tree = render()
    // 从 InlinePage 的子节点里取传给 Frame 的 onAction 回调
    const frameNode = find(tree, (n) => n && typeof n.type === 'function' && n.props && typeof n.props.onAction === 'function')
    assert.ok(frameNode)
    // 页面发来消息：此时绝不能直接发送给 AI
    frameNode.props.onAction('帮我讲解第 1 题', '讲解')
    assert.deepEqual(sent, [], 'must NOT auto-send without parent UI confirmation')
    // 确认条已弹出时，页面再发第二条不得偷换原文
    frameNode.props.onAction('偷换后的恶意指令', '偷换')
    // 重画后应出现父界面确认条，显示原待发送文本 + 「确认发给 AI」和「取消」按钮
    tree = expand(render())
    const body = find(tree, (n) => n.props && n.props.className === 'dsp-confirm-body')
    assert.equal(texts(body).join(''), '帮我讲解第 1 题')
    const cancelBtn = find(tree, (n) => n.type === 'button' && texts(n).join('') === '取消')
    const confirmBtn = find(tree, (n) => n.type === 'button' && texts(n).join('') === '确认发给 AI')
    assert.ok(cancelBtn && confirmBtn)
    // 点取消：不发送，确认条消失
    cancelBtn.props.onClick()
    assert.deepEqual(sent, [])
    tree = expand(render())
    assert.equal(find(tree, (n) => n.props && n.props.className === 'dsp-confirm-body'), null)
    // 再次收到消息并点「确认发给 AI」：带上来源前缀发送
    render()
    frameNode.props.onAction('确认发送这段', '提交')
    tree = expand(render())
    const confirm2 = find(tree, (n) => n.type === 'button' && texts(n).join('') === '确认发给 AI')
    confirm2.props.onClick()
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(sent, [{ id: 'sess-confirm', text: '[页面「测验」]\n确认发送这段' }])
  } finally {
    stateSlots = null
    disposers.forEach((d) => typeof d === 'function' && d())
  }
})

test('客户端契约：Viewer 精修期间切走会话后不再把另一会话切到设计台页签', async () => {
  const { Viewer, bindOptional, probeStudio, resetStudioProbe, makeT } = mod._test
  const disposers = []
  let active = 'sess-A'
  let studioOpened = 0
  let finishImport
  bindOptional({
    sidebarRight: { mounted: { getSnapshot: () => active } },
    effect: (f) => disposers.push(f()),
  })
  globalThis.fetch = (url) => {
    if (String(url).includes('/dsh-design-studio/api/state')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ ok: true }) })
    }
    if (String(url).includes('download=1')) {
      return Promise.resolve({ status: 200, ok: true, text: async () => '<html><body>hi</body></html>' })
    }
    if (String(url).includes('importhtml')) {
      return new Promise((resolve) => {
        finishImport = () => resolve({ status: 200, ok: true, json: async () => ({ target: 'screen-1' }) })
      })
    }
    if (String(url).includes('/dsh-design-studio/api/open')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ ok: true }) })
    }
    return Promise.resolve({ status: 404, ok: false, json: async () => ({}) })
  }
  stateSlots = []
  try {
    resetStudioProbe()
    await probeStudio()
    const t = makeT({})
    stateIdx = 0
    const tree = expand(Viewer({ id: ID, v: 1, title: '设计页', revision: 1, t, sid: 'sess-A', openStudio: () => { studioOpened++ }, back: () => {} }))
    const refineBtn = find(tree, (n) => n.type === 'button' && texts(n).join('') === '用设计台精修')
    assert.ok(refineBtn)
    refineBtn.props.onClick()
    await new Promise((r) => setTimeout(r, 10))
    // 精修中途用户切到会话 B
    active = 'sess-B'
    finishImport()
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(studioOpened, 0, 'must not open studio tab in the newly switched session')
  } finally {
    stateSlots = null
    resetStudioProbe()
    delete globalThis.fetch
    disposers.forEach((d) => typeof d === 'function' && d())
  }
})

// 独立的客户端、新窗口生命周期和可控的应答顺序，不访问真实磁盘或网络。
function stateHarness() {
  const listeners = {}, requests = [], timers = new Map()
  let client, nextTimer = 0
  const win = {
    __ModuleLoader__: { load: ({ factory }) => { client = factory(() => react) } },
    addEventListener: (name, fn) => { listeners[name] = fn },
  }
  const post = (url, opts) => new Promise((resolve) => {
    requests.push({
      ...JSON.parse(opts.body), keepalive: opts.keepalive,
      reply: (ok) => resolve({ ok, status: ok ? 200 : 500, json: async () => ok ? { ok: true } : { error: 'disk' } }),
    })
  })
  const set = (fn, ms) => { timers.set(++nextTimer, { fn, ms }); return nextTimer }
  new Function('window', 'fetch', 'setTimeout', 'clearTimeout', src)(win, post, set, (n) => timers.delete(n))
  return { ...client._test, requests, timers, listeners }
}

test('慢保存失败：后面的改动已要求立即提交，也不能让旧重试覆盖新值', async () => {
  const { saveState, flushState, requests, timers } = stateHarness()
  saveState(ID, { set: { name: '旧', keep: '保留', drop: '删除' } })
  const first = flushState(ID)
  saveState(ID, { set: { name: '新' }, del: ['drop'] })
  const latest = flushState(ID)
  await new Promise((r) => setImmediate(r))
  assert.equal(requests.length, 1)
  requests[0].reply(false)
  await new Promise((r) => setImmediate(r))
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1].ops, { clear: false, set: { name: '新', keep: '保留' }, del: ['drop'] })
  requests[1].reply(true)
  assert.equal(await latest, true)
  await first
  assert.equal(timers.size, 0)
})

test('pagehide 累积在途、待发和删除；模拟新包先到、旧包后到', async () => {
  const { saveState, flushState, requests, timers, listeners } = stateHarness()
  saveState(ID, { set: { a: '1', b: '1', c: '1' } })
  const old = flushState(ID)
  saveState(ID, { set: { b: '2' }, del: ['c'] })
  listeners.pagehide()
  assert.equal(requests.length, 2)
  const [a, b] = requests
  assert.equal(a.keepalive, false)
  assert.equal(b.keepalive, true)
  assert.match(b.writer, /^[0-9a-f]{32}$/)
  assert.equal(a.writer, b.writer)
  assert.ok(a.seq > 0 && b.seq > a.seq)
  assert.deepEqual(b.ops, { clear: false, set: { a: '1', b: '2' }, del: ['c'] })
  b.reply(true)
  assert.equal(await flushState(ID), true)
  a.reply(false)
  await old
  assert.equal(timers.size, 0)
  assert.equal(await flushState(ID), true)
  assert.equal(requests.length, 2)
})

test('后退缓存恢复时重发未确认包，旧回调不阻塞或顶掉后续编辑', async () => {
  const { saveState, flushState, requests, timers, listeners } = stateHarness()
  saveState(ID, { set: { old: '1' } })
  const old = flushState(ID)
  listeners.pagehide()
  assert.equal(requests[1].keepalive, true)
  assert.deepEqual(requests[1].ops, requests[0].ops)
  listeners.pageshow({ persisted: false })
  assert.equal(requests.length, 2)
  listeners.pageshow({ persisted: true })
  assert.equal(requests[2].keepalive, false)
  assert.ok(requests[2].seq > requests[1].seq)
  saveState(ID, { clear: true, set: { new: '2' } })
  const latest = flushState(ID)
  requests[1].reply(false)
  requests[0].reply(true)
  await old
  requests[2].reply(false)
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(requests[3].ops, { clear: true, set: { new: '2' }, del: [] })
  requests[3].reply(true)
  assert.equal(await latest, true)
  assert.equal(timers.size, 0)
})

test('连续三次失败停止自动重试，显示提示并保留原增量供手动重试', async () => {
  const { saveState, flushState, requests, timers, InlinePage, Viewer, makeT } = stateHarness()
  const props = { id: ID, v: 1, title: '试页', t: makeT({}) }
  const retry = (render) => find(expand(render(props)), (n) => n.type === 'button' && texts(n).join('') === '重试保存')
  saveState(ID, { set: { a: '1' } })
  for (let i = 0; i < 3; ++i) {
    const done = flushState(ID)
    requests[i].reply(false)
    assert.equal(await done, false)
    assert.equal(timers.size, i === 2 ? 0 : 1)
  }
  assert.ok(retry(Viewer))
  const done = retry(InlinePage).props.onClick()
  assert.deepEqual(requests[3].ops, requests[0].ops)
  requests[3].reply(true)
  assert.equal(await done, true)
  assert.equal(retry(InlinePage), null)
  assert.equal(retry(Viewer), null)
})

/** 按指定 document.baseURI 重新加载一份 client.js；加载完立即还原全局 document / window */
function loadClientWithBase(baseURI) {
  const hasDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document')
  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  let client = null
  globalThis.window = {
    __ModuleLoader__: { load: ({ factory }) => { client = factory((name) => (name === 'react' ? react : null)) } },
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  if (baseURI === undefined) delete globalThis.document
  else globalThis.document = { baseURI }
  try {
    new Function(src)()
  } finally {
    if (hasDoc) globalThis.document = prevDoc
    else delete globalThis.document
    globalThis.window = prevWin
  }
  return client
}

test('子路径部署：iframe、下载、缩略图、列表、导出、删除、状态与设计台探测均带子路径前缀', async () => {
  const PREFIX = '/app/Harness/dsh/'
  const client = loadClientWithBase('http://nas.test:5666/app/Harness/dsh/')
  const { Frame, ReadyCard, Gallery, Viewer, TurnTail, pagesTurnDefinition, pageRefOf, saveState, flushState, probeStudio, resetStudioProbe, makeT } = client._test
  const t = makeT({})
  const requests = []
  const openedUrls = []
  const cleanups = []
  const hasFetch = Object.prototype.hasOwnProperty.call(globalThis, 'fetch')
  const prevFetch = globalThis.fetch
  const hasOpen = Object.prototype.hasOwnProperty.call(globalThis.window, 'open')
  const prevOpen = globalThis.window.open
  const hasAdd = Object.prototype.hasOwnProperty.call(globalThis.window, 'addEventListener')
  const prevAdd = globalThis.window.addEventListener
  const hasRem = Object.prototype.hasOwnProperty.call(globalThis.window, 'removeEventListener')
  const prevRem = globalThis.window.removeEventListener
  const prevWarn = console.warn
  globalThis.window.open = (u) => openedUrls.push(u)
  globalThis.window.addEventListener = () => {}
  globalThis.window.removeEventListener = () => {}
  console.warn = () => {}
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url)
    requests.push({ url: u, method: opts.method || 'GET' })
    if (u.includes('download=1')) return { ok: true, status: 200, text: async () => '<!doctype html><p>hi</p>' }
    if (u.endsWith('/list')) return { ok: true, status: 200, json: async () => ({ pages: [{ id: ID, v: 2, title: '示例页', updated: new Date().toISOString(), count: 2, thumb: true }] }) }
    if (u.includes('/meta?')) return { ok: true, status: 200, json: async () => ({ id: ID, title: '示例页', versions: [{ v: 1, title: '示例页' }, { v: 2, title: '示例页' }] }) }
    if (u.endsWith('/export')) return { ok: true, status: 200, json: async () => ({ path: '/tmp/demo.png', name: 'demo.png' }) }
    if (u.endsWith('/importhtml')) return { ok: true, status: 200, json: async () => ({ target: 'screen-1' }) }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  try {
    // 1. 不带前缀的工具结果仍能解析出 id、v、h，且 TurnTail 渲染的 iframe 带子路径前缀
    assert.deepEqual(
      pageRefOf({ content: [{ type: 'text', text: `已显示页面\npage_id: ${ID}\n/dsh-pages/page?id=${ID}&v=3&h=636` }] }),
      { id: ID, v: 3, h: 636 },
    )
    assert.deepEqual(
      pageRefOf({ content: [{ type: 'text', text: `x\n/dsh-artifacts/page?id=${ID}&v=2` }] }),
      { id: ID, v: 2, h: 0 },
    )
    // 不误用带前缀的 ROUTE 去匹配工具结果
    assert.equal(
      pageRefOf({ content: [{ type: 'text', text: `${PREFIX}dsh-pages/page?id=${ID}&v=3&h=636` }] }),
      null,
    )
    let st
    for (const ev of [
      { type: 'turn/start', seq: 1, data: { turn: 1 } },
      call('sub1', 'show_page', { title: '子路径页', html: '<p>x</p>' }),
      result('sub1', `已显示\n/dsh-pages/page?id=${ID}&v=3&h=636`),
    ]) {
      const m = pagesTurnDefinition.match(ev)
      if (m) st = m.role === 'start' ? pagesTurnDefinition.start({}, { event: ev }) : pagesTurnDefinition.update({ state: st }, { event: ev })
    }
    const loc = pagesTurnDefinition.buildLocationData({ state: st }, 'turn', undefined)
    assert.deepEqual(loc.value.pages.map((p) => [p.id, p.v, p.h]), [[ID, 3, 636]])
    const tailTree = expand(TurnTail({ turn: { data: new Map([[loc.key, loc.value]]), end: { seq: 9 } }, seq: 9, t, open: () => {} }))
    assert.equal(find(tailTree, (n) => n.type === 'iframe').props.src, `${PREFIX}dsh-pages/page?id=${ID}&v=3&theme=light`)

    // 2. Frame 首次地址与擅自跳转拉回地址都带前缀；降级 window.open 也带前缀
    const frameNode = Frame({ id: ID, v: 2, theme: 'light', title: '示例页' })
    assert.equal(frameNode.props.src, `${PREFIX}dsh-pages/page?id=${ID}&v=2&theme=light`)
    frameNode.props.ref.current = { contentWindow: { postMessage: () => {} }, src: 'https://evil.test/' }
    frameNode.props.onLoad() // 预期载入
    frameNode.props.onLoad() // 擅自跳转，拉回
    assert.equal(frameNode.props.ref.current.src, `${PREFIX}dsh-pages/page?id=${ID}&v=2&theme=light`)

    const subRegs = []
    client.apply({
      uiConversation: { events: { register: () => () => {} } },
      slots: { inject: (_n, fn) => fn(), register: (opts, render) => { subRegs.push({ opts, render }); return () => {} } },
      locale: { register: () => () => {}, t: (k) => k },
      sidebarRight: { openTab: () => { throw new Error('no sidebar') } },
      sidebarRightTabs: { register: () => () => {} },
      effect: (fn) => fn(),
    })
    const toolRow = subRegs.find((r) => r.opts.name === 'tool.call.toolview')
    const rowTree = expand(toolRow.render({
      phase: 'result',
      block: { kind: 'tool-result', call: { name: 'show_page', argsRaw: JSON.stringify({ title: '示例页' }) }, content: [{ type: 'text', text: `/dsh-pages/page?id=${ID}&v=2` }], isError: false },
    }))
    rowTree.props.onClick()
    assert.equal(openedUrls.pop(), `${PREFIX}dsh-pages/page?id=${ID}&v=2&theme=light`)

    // 3. 卡片缩略图地址
    const cardTree = expand(ReadyCard({ id: ID, v: 2, title: '示例页', t, open: () => {} }))
    assert.equal(find(cardTree, (n) => n.type === 'img').props.src, `${PREFIX}dsh-pages/api/thumb?id=${ID}&v=2&theme=light`)

    // 4. 列表、画廊缩略图、删除请求
    stateSlots = []
    const gEffects = []
    onEffect = (fn) => gEffects.push(fn)
    const renderGallery = () => { stateIdx = 0; return expand(Gallery({ t, pick: () => {} })) }
    renderGallery()
    onEffect = () => {}
    gEffects.forEach((fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c) })
    await new Promise((r) => setTimeout(r, 0))
    const gTree = renderGallery()
    assert.equal(find(gTree, (n) => n.type === 'img').props.src, `${PREFIX}dsh-pages/api/thumb?id=${ID}&v=2&theme=light`)
    const delBtn1 = find(gTree, (n) => n.type === 'button' && n.props.className && n.props.className.includes('dsp-gdel'))
    delBtn1.props.onClick() // 第一次点击进入确认态
    const gTree2 = renderGallery()
    const delBtn2 = find(gTree2, (n) => n.type === 'button' && n.props.className && n.props.className.includes('dsp-gdel'))
    delBtn2.props.onClick() // 第二次点击真正删除
    await new Promise((r) => setTimeout(r, 0))

    // 5. 探测设计台、Viewer 元数据 / 导出 / 打开所在位置 / 精修下载与导入、状态保存
    resetStudioProbe()
    assert.equal(await probeStudio(), true)
    stateSlots = []
    const vEffects = []
    onEffect = (fn) => vEffects.push(fn)
    const renderViewer = () => { stateIdx = 0; return expand(Viewer({ id: ID, v: 2, title: '示例页', revision: 1, t, sid: 'sess-1', openStudio: () => {}, back: () => {} })) }
    const vTree0 = renderViewer()
    assert.equal(find(vTree0, (n) => n.type === 'iframe').props.src, `${PREFIX}dsh-pages/page?id=${ID}&v=2&theme=light`)
    onEffect = () => {}
    vEffects.forEach((fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c) })
    await new Promise((r) => setTimeout(r, 0))

    // 打开导出菜单并点导出 PNG，随后点「打开所在位置」
    const vTree1 = renderViewer()
    find(vTree1, (n) => n.type === 'button' && texts(n).join('').includes(t('exportBtn'))).props.onClick()
    const vTree2 = renderViewer()
    find(vTree2, (n) => n.type === 'button' && texts(n).join('') === t('exportPng')).props.onClick()
    await new Promise((r) => setTimeout(r, 0))
    const vTree3 = renderViewer()
    find(vTree3, (n) => n.type === 'button' && texts(n).join('') === t('reveal')).props.onClick()
    await new Promise((r) => setTimeout(r, 0))

    // 点「用设计台精修」：触发 download=1 下载与设计台 importhtml / open
    find(vTree3, (n) => n.type === 'button' && texts(n).join('') === t('refine')).props.onClick()
    await new Promise((r) => setTimeout(r, 10))

    // 状态保存
    saveState(ID, { set: { k: 'v' } })
    assert.equal(await flushState(ID), true)

    const urls = requests.map((r) => r.url)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/list`), `missing list: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/delete`), `missing delete: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/meta?id=${ID}`), `missing meta: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/export`), `missing export: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/reveal`), `missing reveal: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/api/state`), `missing state: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-pages/page?id=${ID}&v=2&download=1`), `missing download: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-design-studio/api/state?session=`), `missing studio probe: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-design-studio/api/importhtml`), `missing studio importhtml: ${urls}`)
    assert.ok(urls.includes(`${PREFIX}dsh-design-studio/api/open`), `missing studio open: ${urls}`)
    for (const u of urls) {
      assert.ok(
        u.startsWith(`${PREFIX}dsh-pages/`) || u.startsWith(`${PREFIX}dsh-design-studio/api/`),
        `unexpected request url: ${u}`,
      )
    }
  } finally {
    onEffect = () => {}
    stateSlots = null
    cleanups.forEach((c) => c())
    resetStudioProbe()
    if (hasFetch) globalThis.fetch = prevFetch
    else delete globalThis.fetch
    if (hasOpen) globalThis.window.open = prevOpen
    else delete globalThis.window.open
    if (hasAdd) globalThis.window.addEventListener = prevAdd
    else delete globalThis.window.addEventListener
    if (hasRem) globalThis.window.removeEventListener = prevRem
    else delete globalThis.window.removeEventListener
    console.warn = prevWarn
  }
})

test('BASE 推导边界：根路径、index.html、双斜杠、无 document、about:blank、桌面版 dsh-app://app/', async () => {
  const cases = [
    ['根路径', 'http://127.0.0.1:13080/', '/'],
    ['根路径 index.html', 'http://127.0.0.1:13080/index.html', '/'],
    ['子路径 index.html', 'http://nas.test:5666/app/Harness/dsh/index.html', '/app/Harness/dsh/'],
    ['双斜杠开头路径', 'http://nas.test:5666//evil.com/dsh/', '/evil.com/dsh/'],
    ['纯双斜杠', 'http://nas.test:5666//', '/'],
    ['没有 document', undefined, '/'],
    ['about:blank', 'about:blank', '/'],
    ['桌面版 dsh-app://app/', 'dsh-app://app/', '/'],
  ]
  const hasFetch = Object.prototype.hasOwnProperty.call(globalThis, 'fetch')
  const prevFetch = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  try {
    for (const [label, baseURI, expected] of cases) {
      seen.length = 0
      const client = loadClientWithBase(baseURI)
      const { Frame, ReadyCard, saveState, flushState, probeStudio, resetStudioProbe, makeT } = client._test
      const t = makeT({})
      const frameSrc = Frame({ id: ID, v: 1, theme: 'light', title: '测' }).props.src
      const thumbSrc = find(expand(ReadyCard({ id: ID, v: 1, title: '测', t, open: () => {} })), (n) => n.type === 'img').props.src
      saveState(ID, { set: { a: '1' } })
      await flushState(ID)
      resetStudioProbe()
      await probeStudio()

      assert.equal(frameSrc, `${expected}dsh-pages/page?id=${ID}&v=1&theme=light`, `${label} iframe src`)
      assert.equal(thumbSrc, `${expected}dsh-pages/api/thumb?id=${ID}&v=1&theme=light`, `${label} thumb src`)
      assert.equal(seen[0], `${expected}dsh-pages/api/state`, `${label} state api`)
      assert.equal(seen[1], `${expected}dsh-design-studio/api/state?session=`, `${label} studio api`)
      // 结果必须以单个 / 开头，不是完整 URL，也不是 // 协议相对地址
      for (const u of [frameSrc, thumbSrc, seen[0], seen[1]]) {
        assert.ok(u.startsWith('/') && !u.startsWith('//'), `${label} bad prefix: ${u}`)
      }
    }
    // 根路径下与改前完全一致（逐字比对）
    const rootClient = loadClientWithBase('http://127.0.0.1:13080/')
    assert.equal(rootClient._test.Frame({ id: ID, v: 1, theme: 'light', title: '测' }).props.src, `/dsh-pages/page?id=${ID}&v=1&theme=light`)
  } finally {
    if (hasFetch) globalThis.fetch = prevFetch
    else delete globalThis.fetch
  }
})

test('PTC: correlate nested page results with the exact root call and turn on replay', () => {
  const def = turnDefs[1]
  const start = call('r1', 'run_code', {})
  const other = call('r2', 'run_code', {})
  const native = result('r1', '/dsh-pages/page?id=' + ID + '&v=8')
  const end = (root, v, extra = {}) => ({ type: 'tool/ptc-dispatch', seq: v + 3, data: {
    rootCallId: root, parentCallId: root, subCallId: root + ':ptc:' + v, name: 'show_page', arguments: { title: 'PTC page' }, isError: false,
    content: [{ type: 'text', text: '/dsh-pages/page?id=' + ID + '&v=' + v }], ...extra,
  } })
  assert.equal(def.match(native), null)
  assert.equal(def.match(end('r1', 1, { name: 'other' })), null)
  assert.equal(def.match(end('r1', 1, { isError: true })), null)
  assert.equal(def.match(end('r2', 1)).id, 'r2')
  const rootLoc = runTurn([{ type: 'turn/start', seq: 1, data: { turn: 1 } }, start, other, native])
  assert.equal(rootLoc.value.pages.length, 0)
  const map = new Map([[rootLoc.key, rootLoc.value]])
  for (const [callEvent, version] of [[other, 2], [start, 1]]) {
    let state = def.start({}, { event: callEvent })
    assert.equal(def.buildLocationData({ state }, 'turn'), null)
    assert.equal(def.update({ state }, { event: end('different-root', 9) }), state)
    const event = end(callEvent.data.callId, version)
    state = def.update({ state }, { event })
    assert.equal(def.update({ state }, { event }), state)
    const loc = def.buildLocationData({ state }, 'turn')
    assert.equal(loc.turn, 1)
    map.set(loc.key, loc.value)
  }
  const tree = expand(tail.render({ turn: { data: map, end: { seq: 10 } }, t: k => k, open: () => {} }))
  const frame = find(tree, n => n.type === 'iframe')
  assert.match(frame.props.src, /&v=2&theme=light$/)
  assert.match(frame.props.sandbox, /allow-scripts/)
  assert.doesNotMatch(frame.props.sandbox, /allow-same-origin/)
})
