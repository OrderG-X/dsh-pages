/**
 * 无头浏览器的进程管理（不开真浏览器，用假进程）：node --test test/test-browser.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, getEventListeners } from 'node:events'
import { PassThrough } from 'node:stream'
import { userInfo } from 'node:os'

const { createBrowser, frameReader } = await import(new URL('../lib/browser.js', import.meta.url))

/** 假浏览器：收到指令过 delay 毫秒才回话 */
function fakeLaunch(delay) {
  const spawned = []
  const launch = () => {
    const p = new EventEmitter()
    const input = new PassThrough()
    const output = new PassThrough()
    p.pid = 4242
    p.stdio = [null, null, null, input, output]
    p.kill = () => { setImmediate(() => p.emit('exit', 0)) }
    let buf = ''
    input.on('data', (c) => {
      buf += c
      let i
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i))
        buf = buf.slice(i + 1)
        setTimeout(() => output.write(JSON.stringify({ id: msg.id, result: { product: 'Fake/1' } }) + '\0'), delay)
      }
    })
    spawned.push(p)
    return p
  }
  return { launch, spawned }
}

test('浏览器还在开（进程有了、还没回话）：第二个来的也一起等，开好前不算 running', async () => {
  const { launch, spawned } = fakeLaunch(150)
  const b = createBrowser({ bin: '/fake/chrome', launch, platform: 'linux' })
  try {
    const t0 = Date.now()
    const a = b.ready()
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(b.running(), false)
    await b.ready()
    assert.ok(Date.now() - t0 >= 140, '第二个也等到了回话：' + (Date.now() - t0))
    await a
    assert.equal(b.running(), true)
    assert.equal(spawned.length, 1)
  } finally {
    b.destroy()
  }
})

/** 会走完 withPage 的假浏览器：log 记下收到的指令、强杀信号；log.stuck 时不理 Browser.close（只能强杀） */
function pageLaunch(log, { pid = 4242, killDelay = 1 } = {}) {
  let opened = 0
  const launch = (_bin, _args, opts) => {
    log.env = opts.env
    opened++
    const p = new EventEmitter()
    const input = new PassThrough()
    const output = new PassThrough()
    p.pid = pid
    p.stdio = [null, null, null, input, output]
    log.output = output
    p.kill = (sig) => { log.killed = sig || 'SIGTERM'; setTimeout(() => p.emit('exit', 0), killDelay) }
    let buf = ''
    input.on('data', (c) => {
      buf += c
      let i
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i))
        buf = buf.slice(i + 1)
        log.push(msg.method)
        const r = (result) => output.write(JSON.stringify({ id: msg.id, result }) + '\0')
        if (msg.method === 'Target.createTarget') r({ targetId: 'T1' })
        else if (msg.method === 'Target.attachToTarget') r({ sessionId: 'S1' })
        else if (msg.method === 'Target.closeTarget' && log.closeTarget) log.closeTarget(() => r({ success: true }))
        else if (msg.method === 'Page.navigate') {
          r({ frameId: 'T1' })
          if (log.onNavigate) log.onNavigate()
          else setTimeout(() => output.write(JSON.stringify({ method: 'Page.loadEventFired', sessionId: 'S1', params: {} }) + '\0'), 2)
        } else if (msg.method === 'Browser.close') { r({}); if (!log.stuck) setTimeout(() => p.emit('exit', 0), 1) }
        else r({})
      }
    })
    return p
  }
  return { launch, opened: () => opened }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('关浏览器：先让它自己关（Browser.close），不强杀——强杀会在系统临时目录留下 com.google.Chrome.XXXXXX', async () => {
  const log = []
  const { launch } = pageLaunch(log)
  const b = createBrowser({ bin: '/fake/chrome', launch, platform: 'linux', idleMs: 10 })
  try {
    assert.equal(await b.withPage({ url: 'http://127.0.0.1:9/a.html', w: 100, h: 100 }, async () => 'x'), 'x')
    await wait(60)
    assert.equal(b.running(), false)
    assert.ok(log.includes('Browser.close'), log.join(','))
    assert.equal(log.killed, undefined)
  } finally { b.destroy() }
})

test('关浏览器：不肯自己退的到点强杀；关的途中新来的等它退了再开一个', async () => {
  const log = []
  log.stuck = true
  const { launch, opened } = pageLaunch(log)
  const b = createBrowser({ bin: '/fake/chrome', launch, platform: 'linux', idleMs: 10 })
  try {
    await b.withPage({ url: 'http://127.0.0.1:9/a.html', w: 100, h: 100 }, async () => 'x')
    await wait(60)
    assert.ok(log.includes('Browser.close'), '先请它自己关')
    assert.equal(b.running(), false, '正在关的不算能用：体检要等新开的那个')
    const during = await b.withPage({ url: 'http://127.0.0.1:9/b.html', w: 100, h: 100 }, async () => 'ran')
    assert.equal(during, 'ran')
    assert.equal(log.killed, 'SIGKILL')
    assert.equal(opened(), 2)
  } finally { log.stuck = false; b.destroy(); await wait(20) }
})

test('关浏览器（Windows）：taskkill 还没杀完时来的新任务，等旧的退了再开一个', async () => {
  const log = []
  const { launch, opened } = pageLaunch(log, { killDelay: 150 })
  const taskkills = []
  const run = (cmd, args, done) => {
    taskkills.push([cmd, ...args])
    done(new Error('simulated'))
  }
  const b = createBrowser({ bin: '/fake/chrome', launch, platform: 'win32', idleMs: 10, run })
  try {
    await b.withPage({ url: 'http://127.0.0.1:9/a.html', w: 100, h: 100 }, async () => 'x')
    await wait(60)
    const during = await b.withPage({ url: 'http://127.0.0.1:9/b.html', w: 100, h: 100 }, async () => 'ran').catch((e) => e.message)
    assert.equal(during, 'ran')
    assert.equal(opened(), 2)
    assert.deepEqual(taskkills[0], ['taskkill', '/pid', '4242', '/T', '/F'])
    assert.equal(log.killed, 'SIGTERM')
    assert.equal(log.env.USERPROFILE, userInfo().homedir)
  } finally { b.destroy(); await wait(200) }
})

test('管道消息按字节限制，支持多条和分帧，超限只报告一次', () => {
  const seen = [], errors = []
  const max = Buffer.byteLength('{"t":"中"}')
  const read = frameReader((msg) => seen.push(msg), (e) => errors.push(e), max)
  const bytes = Buffer.from('{"t":"中"}\0{}\0')
  for (const byte of bytes) read(Buffer.from([byte]))
  read(Buffer.from('{}\0{}\0bad\0'))
  assert.deepEqual(seen, [{ t: '中' }, {}, {}, {}])
  read(Buffer.alloc(max, 97))
  read(Buffer.from('b'))
  read(Buffer.from('{}\0'))
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /size limit/)
  assert.equal(seen.length, 4)
  const oversized = frameReader(assert.fail, (e) => errors.push(e), 3)
  oversized(Buffer.from('1234\0'))
  assert.equal(errors.length, 2)
})

test('三个标签页都在等待关闭确认时，第四个请求仍在队列中', async () => {
  const log = [], acknowledgements = []
  let blocked
  const waiting = new Promise((resolve) => { blocked = resolve })
  log.closeTarget = (ack) => {
    acknowledgements.push(ack)
    if (acknowledgements.length === 3) blocked()
  }
  const { launch } = pageLaunch(log)
  const browser = createBrowser({ bin: '/fake', launch, platform: 'linux' })
  const jobs = Array.from({ length: 4 }, () => browser.withPage({ url: async () => 'http://localhost', w: 50, h: 50 }, (page) => page.url))
  try {
    await waiting
    assert.equal(log.filter((m) => m === 'Target.createTarget').length, 3)
    log.closeTarget = (ack) => ack()
    for (const ack of acknowledgements) ack()
    assert.deepEqual(await Promise.all(jobs), Array(4).fill('http://localhost'))
  } finally { browser.destroy() }
})

const pageOptions = { url: 'http://127.0.0.1/test', w: 100, h: 100 }

test('取消排队的页面不调用惰性 URL，也不占用下一个名额', { timeout: 2000 }, async (t) => {
  const log = []
  const b = createBrowser({ bin: '/fake/chrome', launch: pageLaunch(log).launch, platform: 'linux' })
  t.after(() => b.destroy())
  const gate = Promise.withResolvers()
  const active = Array.from({ length: 3 }, () => b.withPage(pageOptions, () => gate.promise))
  const ctl = new AbortController()
  const queued = b.withPage({ ...pageOptions, url: assert.fail, signal: ctl.signal }, assert.fail)
  const following = b.withPage(pageOptions, () => 'next')
  try {
    ctl.abort(new Error('queued cancellation'))
    await assert.rejects(queued, /queued cancellation/)
    assert.equal(getEventListeners(ctl.signal, 'abort').length, 0)
  } finally {
    gate.resolve()
    await Promise.all(active)
  }
  assert.equal(await following, 'next')
})

test('取消等待页面载入时关闭目标，移除监听并释放名额', { timeout: 2000 }, async (t) => {
  const navigating = Promise.withResolvers()
  const log = []
  log.onNavigate = navigating.resolve
  const b = createBrowser({ bin: '/fake/chrome', launch: pageLaunch(log).launch, platform: 'linux' })
  t.after(() => b.destroy())

  const ctl = new AbortController()
  const job = b.withPage({ ...pageOptions, signal: ctl.signal }, assert.fail)
  await navigating.promise
  ctl.abort(new Error('load cancelled'))
  await assert.rejects(job, /load cancelled/)
  assert.equal(getEventListeners(ctl.signal, 'abort').length, 0)
  assert.ok(log.includes('Target.closeTarget'))
  log.onNavigate = null
  assert.equal(await b.withPage(pageOptions, () => 'ready'), 'ready')
})

test('CDP 管道断开时拒绝活跃任务，下一次打开新进程', { timeout: 2000 }, async (t) => {
  const log = []
  const { launch, opened } = pageLaunch(log)
  const b = createBrowser({ bin: '/fake/chrome', launch, platform: 'linux' })
  t.after(() => b.destroy())

  const job = b.withPage(pageOptions, () => {
    log.output.emit('error', new Error('broken CDP pipe'))
    return new Promise(() => {})
  })
  await assert.rejects(job, /broken CDP pipe/)
  assert.ok(log.includes('Browser.close'))
  assert.equal(await b.withPage(pageOptions, () => 'recovered'), 'recovered')
  assert.equal(opened(), 2)
})
