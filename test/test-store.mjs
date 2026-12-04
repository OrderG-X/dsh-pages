import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { dataDir, newId, saveVersion, noteCheck, readVersion, writeState, trashPage } from '../lib/store.js'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsp-store-'))
process.env.HOME = process.env.USERPROFILE = home
test.after(() => fs.rmSync(home, { recursive: true, force: true }))
const lockFor = (id) => path.join(dataDir(), '.locks', id)
const page = { title: 'test', html: '<p>one</p>', display: 'inline' }

test('非法 ID 在创建存储和锁目录前拒绝', async () => {
  for (const id of ['invalid', '../invalid', ['abcdef-01234567']]) {
    await assert.rejects(saveVersion({ ...page, pageId: id }), { code: 400 })
    await assert.rejects(writeState(id, {}), { code: 400 })
    await assert.rejects(noteCheck(id, 1, {}, Buffer.from('test')), { code: 400 })
    assert.equal(await trashPage(id), false)
  }
  assert.equal(fs.existsSync(dataDir()), false)
})

test('被中断的写入留下正文时，后续保存跳过该版本号', async () => {
  const { id } = await saveVersion(page)
  const file = path.join(dataDir(), id, 'v2.html')
  fs.writeFileSync(file, 'previous writer')
  const next = await saveVersion({ ...page, pageId: id, html: '<p>next</p>' })
  assert.equal(next.v, 3)
  assert.equal((await readVersion(id, 3)).html, '<p>next</p>')
  assert.equal(fs.readFileSync(file, 'utf8'), 'previous writer')
})

test('释放只认自己的标识，更换持有者后保留新锁', async (t) => {
  const { id } = await saveVersion(page)
  const lock = lockFor(id), previous = lock + '.previous'
  const writeFile = fs.promises.writeFile.bind(fs.promises)
  const replacement = 'owner-' + process.pid + '-' + 'a'.repeat(32)
  t.mock.method(fs.promises, 'writeFile', async (file, ...args) => {
    if (file.includes('state.json.')) {
      assert.match(fs.readdirSync(lock)[0], /^owner-\d+-[a-f0-9]{32}$/)
      fs.renameSync(lock, previous)
      fs.mkdirSync(lock)
      fs.writeFileSync(path.join(lock, replacement), '')
    }
    return writeFile(file, ...args)
  })
  await writeState(id, {})
  assert.deepEqual(fs.readdirSync(lock), [replacement])
})

test('已退出的持有者和旧的空锁可回收', async () => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid
  const old = new Date(Date.now() - 60_000)
  const { id } = await saveVersion(page)
  for (const marker of [null, 'owner-' + dead + '-' + 'a'.repeat(32)]) {
    const lock = lockFor(id)
    fs.mkdirSync(lock)
    if (marker) fs.writeFileSync(path.join(lock, marker), '')
    fs.utimesSync(lock, old, old)
    await writeState(id, {})
    assert.equal(fs.existsSync(lock), false)
  }
})

test('清除陈旧锁失败或持有者仍在运行时，按截止时间退出', async (t) => {
  const ids = [newId(), newId()]
  const old = new Date(Date.now() - 60_000)
  for (const id of ids) fs.mkdirSync(lockFor(id), { recursive: true })
  const owner = 'owner-' + process.pid + '-' + 'b'.repeat(32)
  fs.writeFileSync(path.join(lockFor(ids[1]), owner), '')
  for (const id of ids) fs.utimesSync(lockFor(id), old, old)
  const rmdir = fs.promises.rmdir.bind(fs.promises)
  let retries = 0
  t.mock.method(fs.promises, 'rmdir', async (p, ...args) => {
    if (p === lockFor(ids[0])) { retries++; throw Object.assign(new Error('busy'), { code: 'EBUSY' }) }
    return rmdir(p, ...args)
  })
  // 用单调时钟模拟等待经过，保留实际目录竞争和重试。
  let tick = 0
  t.mock.method(performance, 'now', () => (tick += 1000))
  await Promise.all(ids.map((id) => assert.rejects(writeState(id, {}), /正忙/)))
  assert.ok(retries >= 1 && retries < 10)
  assert.deepEqual(fs.readdirSync(lockFor(ids[1])), [owner])
})

test('已退出进程遗留的过期 .owner-* 暂存目录会被自动清理', async () => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid
  const old = new Date(Date.now() - 60_000)
  const { id } = await saveVersion(page)
  const staleStaged = path.join(dataDir(), '.locks', '.owner-' + dead + '-' + 'c'.repeat(32))
  const liveStaged = path.join(dataDir(), '.locks', '.owner-' + process.pid + '-' + 'd'.repeat(32))
  fs.mkdirSync(staleStaged, { recursive: true })
  fs.mkdirSync(liveStaged, { recursive: true })
  fs.utimesSync(staleStaged, old, old)
  fs.utimesSync(liveStaged, old, old)
  await writeState(id, {})
  assert.equal(fs.existsSync(staleStaged), false)
  assert.equal(fs.existsSync(liveStaged), true)
  fs.rmSync(liveStaged, { recursive: true, force: true })
})
