/**
 * 页面存在 ~/.dsh/dsh-pages/pages/<id>/ 下：
 *
 *   meta.json  { id, title, display, created, updated, versions: [{ v, title, created, bytes, check }] }
 *   v1.html …  模型给的原样 HTML（套外壳、塞脚本都在送出去时做，以后改外壳老页面也跟着变）
 *   v1.jpg …   体检时截的缩略图（「我的页面」里用）；v1-dark.jpg 是深色的
 *   state.json 页面自己用 localStorage 存的东西（各版本共用：改出新版本，用户填过的还在）
 *
 * 最早的原型存成平铺的 <id>.html + <id>.json：照样能读，当第 1 版；带它的 page_id 改页面时搬进文件夹。
 * 「我的页面」里删掉的整页挪进 ~/.dsh/dsh-pages/trash/（不真删，手动挪回 pages/ 就回来了）。
 * 同一页的写入排队，两次改同一页不会抢版本号；另外还有一把跨进程的锁（pages/.locks/<id>，DSH 桌面端和命令行
 * 同时开着、都在改同一页时也不会互相覆盖）。
 * meta.json 读进来先校验：版本号只认正整数（拼文件名用），坏掉的记录当没有这一页，不拖垮整个列表。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

export const ID_RE = /^[a-z0-9]{6,16}-[a-f0-9]{8}$/
const MAX_VERSIONS = 200

export function dataDir() {
  return path.join(os.homedir(), '.dsh', 'dsh-pages', 'pages')
}

export function newId() {
  return Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex')
}

const pageDir = (id) => path.join(dataDir(), id)

async function readJson(file) {
  try { return JSON.parse(await fs.promises.readFile(file, 'utf8')) } catch { return null }
}

/** 校验 meta：版本号必须是正整数、不重复（按从小到大排），一个像样的版本都没有 → null */
export function cleanMeta(meta, id) {
  if (!meta || typeof meta !== 'object' || !Array.isArray(meta.versions)) return null
  const seen = new Set()
  const versions = meta.versions
    .filter((x) => x && typeof x === 'object' && Number.isSafeInteger(x.v) && x.v > 0 && !seen.has(x.v) && seen.add(x.v))
    .map((x) => ({ ...x, title: typeof x.title === 'string' ? x.title : '' }))
    .sort((a, b) => a.v - b.v)
  if (!versions.length) return null
  return { ...meta, id, title: typeof meta.title === 'string' ? meta.title : '', display: meta.display === 'card' ? 'card' : 'inline', versions }
}

/** 这一页的记录；没有这一页（或记录坏了）→ null */
export async function readMeta(id) {
  if (!validId(id)) return null
  const raw = await readJson(path.join(pageDir(id), 'meta.json'))
  if (raw) return cleanMeta(raw, id)
  // 原型留下的平铺文件
  const old = await readJson(path.join(dataDir(), id + '.json'))
  if (!old || !fs.existsSync(path.join(dataDir(), id + '.html'))) return null
  const created = old.created || new Date(0).toISOString()
  const title = typeof old.title === 'string' ? old.title : ''
  return { id, title, display: 'card', created, updated: created, legacy: true, versions: [{ v: 1, title, created }] }
}

/** 某一版的 HTML（v 不给就是最新一版）→ { v, html } 或 null */
export async function readVersion(id, v) {
  const meta = await readMeta(id)
  if (!meta || !meta.versions.length) return null
  const want = v ? meta.versions.find((x) => x.v === Number(v)) : meta.versions[meta.versions.length - 1]
  if (!want) return null
  const file = meta.legacy ? path.join(dataDir(), id + '.html') : path.join(pageDir(id), `v${want.v}.html`)
  try { return { v: want.v, meta, html: await fs.promises.readFile(file, 'utf8') } } catch { return null }
}

export function thumbFile(id, v, dark) {
  return path.join(pageDir(id), `v${Number(v)}${dark ? '-dark' : ''}.jpg`)
}

const LOCK_STALE_MS = 15000 // 锁放了这么久还没撤：拿锁的进程多半没了
const LOCK_WAIT_MS = 10000

function validId(id) {
  return typeof id === 'string' && ID_RE.test(id)
}

function assertId(id) {
  if (!validId(id)) throw Object.assign(new Error('无效的 page_id'), { code: 400 })
}

// 文件名本身就是持有者标识。另一个持有者拿锁后，旧进程 unlink 的名字已经不存在，
// 即使目录名被重用，rmdir 也不能删除一个装着新标识的非空目录。
async function release(lock, owner) {
  await fs.promises.unlink(path.join(lock, owner))
  await fs.promises.rmdir(lock).catch((e) => {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e
  })
}

async function clearStale(lock, stat) {
  if (!stat.isDirectory() || Date.now() - stat.mtimeMs <= LOCK_STALE_MS) return
  const entries = await fs.promises.readdir(lock)
  if (!entries.length) {
    await fs.promises.rmdir(lock) // 旧版的空锁目录
    return
  }
  if (entries.length !== 1) return
  const owner = entries[0]
  const match = /^owner-([1-9]\d*)-([a-f0-9]{32})$/.exec(owner)
  if (!match) return
  // 仅回收确定已经退出的进程。调度暂停、PID 被重用、无权检查时，宁可让等待者超时。
  try { process.kill(Number(match[1]), 0); return } catch (e) { if (e.code !== 'ESRCH') return }
  await release(lock, owner)
}

async function sweepStaged(dir) {
  const names = await fs.promises.readdir(dir).catch(() => [])
  const now = Date.now()
  for (const name of names) {
    const match = /^\.owner-([1-9]\d*)-([a-f0-9]{32})$/.exec(name)
    if (!match) continue
    const full = path.join(dir, name)
    const st = await fs.promises.lstat(full).catch(() => null)
    if (!st || !st.isDirectory() || now - st.mtimeMs <= LOCK_STALE_MS) continue
    try { process.kill(Number(match[1]), 0); continue } catch (e) { if (e.code !== 'ESRCH') continue }
    await fs.promises.rm(full, { recursive: true, force: true }).catch(() => {})
  }
}

async function withLock(id, fn) {
  const dir = path.join(dataDir(), '.locks')
  const lock = path.join(dir, id)
  const owner = 'owner-' + process.pid + '-' + crypto.randomBytes(16).toString('hex')
  const staged = path.join(dir, '.' + owner)
  await fs.promises.mkdir(dir, { recursive: true })
  await sweepStaged(dir)
  await fs.promises.mkdir(staged)
  let acquired = false
  try {
    await fs.promises.writeFile(path.join(staged, owner), '', { flag: 'wx' })
    const until = performance.now() + LOCK_WAIT_MS
    while (performance.now() < until) {
      const stat = await fs.promises.lstat(lock).catch((e) => {
        if (e.code !== 'ENOENT') throw e
        return null
      })
      if (!stat) {
        try {
          // 发布时已经有唯一标识。两个进程竞争，rename 不能覆盖对方的非空目录。
          await fs.promises.rename(staged, lock)
          acquired = true
          break
        } catch (e) {
          if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(e.code)) throw e
        }
      } else {
        // 无法清理和刚被其他进程释放同样走下面的延迟 / 截止时间。
        await clearStale(lock, stat).catch(() => {})
      }
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 50))
    }
    if (!acquired) throw new Error('这一页正忙（别的 DSH 进程在改它），稍后再试')
    return await fn()
  } finally {
    if (acquired) await release(lock, owner).catch((e) => { if (e.code !== 'ENOENT') throw e })
    else await fs.promises.rm(staged, { recursive: true, force: true })
  }
}

const queues = new Map()
function serial(id, fn0) {
  const fn = () => withLock(id, fn0)
  const prev = queues.get(id) || Promise.resolve()
  const next = prev.then(fn, fn)
  const tail = next.catch(() => {})
  queues.set(id, tail)
  tail.then(() => { if (queues.get(id) === tail) queues.delete(id) })
  return next
}

async function writeMeta(id, meta) {
  const file = path.join(pageDir(id), 'meta.json')
  const tmp = file + '.' + process.pid + '.tmp'
  await fs.promises.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf8')
  await fs.promises.rename(tmp, file)
}

/**
 * 存一版。没给 pageId → 新页面第 1 版；给了 → 这一页的下一版（找不到这一页 → 抛错）。
 * 返回 { id, v, meta }
 */
export async function saveVersion({ pageId, title, html, display, template }) {
  const id = pageId == null || pageId === '' ? newId() : pageId
  assertId(id)
  return serial(id, async () => {
    const now = new Date().toISOString()
    let meta = null
    if (pageId) {
      meta = await readMeta(pageId)
      if (!meta) throw new Error(`找不到 page_id「${pageId}」。要做新页面就别带 page_id`)
      if (meta.versions.length >= MAX_VERSIONS) throw new Error(`这一页已经存了 ${MAX_VERSIONS} 版，做成新页面吧（别带 page_id）`)
    }
    await fs.promises.mkdir(pageDir(id), { recursive: true })
    if (meta && meta.legacy) {
      // 原型的平铺文件搬进文件夹当第 1 版（原文件留着不动）
      const source = path.join(dataDir(), id + '.html'), dest = path.join(pageDir(id), 'v1.html')
      try { await fs.promises.copyFile(source, dest, fs.constants.COPYFILE_EXCL) } catch (e) {
        if (e.code !== 'EEXIST') throw e
        // 上次迁移在写 meta 前中断，只复用内容一致的正文。
        if (!(await fs.promises.readFile(source)).equals(await fs.promises.readFile(dest))) throw e
      }
      delete meta.legacy
    }
    if (!meta) meta = { id, title, display, created: now, updated: now, versions: [] }
    let v = meta.versions.at(-1)?.v || 0
    for (;;) {
      if (!Number.isSafeInteger(++v)) throw new Error('版本号超出上限')
      try {
        await fs.promises.writeFile(path.join(pageDir(id), `v${v}.html`), html, { encoding: 'utf8', flag: 'wx' })
        break
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
        // 上次写完正文、更新 meta 前可能中断。保留已有正文，使用下一号。
      }
    }
    meta = {
      ...meta,
      title,
      display: display || meta.display || 'inline',
      updated: now,
      versions: [...meta.versions, { v, title, created: now, bytes: Buffer.byteLength(html, 'utf8'), ...(template ? { template } : {}) }],
    }
    await writeMeta(id, meta)
    return { id, v, meta }
  })
}

/** 体检做完把结果记到那一版上（缩略图另存） */
export async function noteCheck(id, v, check, jpg, jpgDark) {
  assertId(id)
  return serial(id, async () => {
    const meta = await readMeta(id)
    if (!meta || meta.legacy || !meta.versions.some((x) => x.v === v)) return
    if (jpg && jpg.length) await fs.promises.writeFile(thumbFile(id, v), jpg).catch(() => {})
    if (jpgDark && jpgDark.length) await fs.promises.writeFile(thumbFile(id, v, true), jpgDark).catch(() => {})
    const versions = meta.versions.map((x) => (x.v === v ? { ...x, check, thumb: !!(jpg && jpg.length) } : x))
    await writeMeta(id, { ...meta, versions })
  })
}

// 页面里按字数限 25 万字左右（runtime.js 的 LIMIT）；一个汉字 3 字节，这里按字节放宽到 1 MB
const STATE_MAX = 1024 * 1024

// 同一窗口在关闭时可能抢先发来包含前面改动的合并包。只记最近提交的序号，
// 不保存页面内容；重启、超出上限或切换服务进程后不保证去重。
const stateSequences = new Map()
const MAX_STATE_WRITERS = 4096

/** 只有文件确实不存在才是初次使用。损坏或暂时读不到时不能让一次保存覆盖旧数据。 */
export async function readState(id) {
  if (!validId(id)) return {}
  const file = path.join(pageDir(id), 'state.json')
  let bytes
  try {
    bytes = await fs.promises.readFile(file)
  } catch (e) {
    if (e.code === 'ENOENT') {
      // 悬空符号链接也会读出 ENOENT，不能直接拿新文件替换它。
      try { await fs.promises.lstat(file) } catch (statError) {
        if (statError.code === 'ENOENT') return {}
        throw statError
      }
    }
    throw e
  }
  const st = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!st || typeof st !== 'object' || Array.isArray(st) || Object.values(st).some(v => typeof v !== 'string')) {
    throw new Error('invalid page state')
  }
  return st
}

/**
 * 把页面对 localStorage 的改动合进存着的那份：{ clear?, del?: [键], set?: { 键: 值 } }（先清、再删、再设）。
 * 发的是改动不是整份：两个窗口（电脑上和手机上）开着同一页、各改各的键，谁也不会抹掉谁。
 * 不是这一页 / 格式不对 / 太大 → 抛错（带 code）
 */
export async function writeState(id, ops, { writer, seq } = {}) {
  assertId(id)
  const ordered = writer !== undefined || seq !== undefined
  if (ordered && (typeof writer !== 'string' || !/^[a-f0-9]{32}$/.test(writer) || !Number.isSafeInteger(seq) || seq < 1)) {
    throw Object.assign(new Error('bad state sequence'), { code: 400 })
  }
  const key = ordered ? id + ':' + writer : null
  return serial(id, async () => {
    if (!(await readMeta(id))) throw Object.assign(new Error('找不到这一页'), { code: 404 })
    if (!ops || typeof ops !== 'object' || Array.isArray(ops)) throw Object.assign(new Error('bad state'), { code: 400 })
    if (key && seq <= (stateSequences.get(key) || 0)) return
    const set = ops.set && typeof ops.set === 'object' && !Array.isArray(ops.set) ? ops.set : {}
    const del = Array.isArray(ops.del) ? ops.del : []
    const base = await readState(id) // 即使是清空也必须先确认旧状态可读
    const clean = Object.assign(Object.create(null), ops.clear === true ? null : base)
    for (const k of del) delete clean[String(k)]
    for (const [k, v] of Object.entries(set)) if (typeof v === 'string') clean[k] = v
    const text = JSON.stringify(clean)
    if (Buffer.byteLength(text, 'utf8') > STATE_MAX) throw Object.assign(new Error('too large'), { code: 413 })
    await fs.promises.mkdir(pageDir(id), { recursive: true })
    const file = path.join(pageDir(id), 'state.json')
    const tmp = file + '.' + process.pid + '.tmp'
    await fs.promises.writeFile(tmp, text, 'utf8')
    await fs.promises.rename(tmp, file)
    if (key) {
      stateSequences.delete(key)
      stateSequences.set(key, seq)
      if (stateSequences.size > MAX_STATE_WRITERS) stateSequences.delete(stateSequences.keys().next().value)
    }
  })
}

export function trashDir() {
  return path.join(path.dirname(dataDir()), 'trash')
}

/** 删一页：整个文件夹（和原型的平铺文件）挪进回收站。没有这一页 → false */
export function trashPage(id) {
  if (!validId(id)) return Promise.resolve(false)
  return serial(id, async () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const moves = [[pageDir(id), id], [path.join(dataDir(), id + '.html'), id + '.html'], [path.join(dataDir(), id + '.json'), id + '.json']]
      .filter(([from]) => fs.existsSync(from))
    if (!moves.length) return false
    await fs.promises.mkdir(trashDir(), { recursive: true })
    for (const [from, name] of moves) await fs.promises.rename(from, path.join(trashDir(), `${stamp}-${name}`))
    return true
  })
}

/** 「我的页面」：最近改过的在前 */
export async function listPages(limit = 300) {
  let names = []
  try { names = await fs.promises.readdir(dataDir()) } catch { return [] }
  const ids = new Set()
  for (const n of names) {
    const id = n.replace(/\.json$/, '')
    if (ID_RE.test(id)) ids.add(id)
  }
  const out = []
  for (const id of ids) {
    const meta = await readMeta(id).catch(() => null)
    if (!meta || !meta.versions.length) continue
    const last = meta.versions[meta.versions.length - 1]
    out.push({ id, title: meta.title || last.title || '', updated: meta.updated, created: meta.created, v: last.v, count: meta.versions.length, thumb: !!last.thumb })
  }
  out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)))
  return out.slice(0, limit)
}
