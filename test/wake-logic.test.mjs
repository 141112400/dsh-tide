import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { __test, Config } from '../lib/index.js'
import { createTideStore } from '../lib/emotion.js'

const { talkGate, nextBurstState, buildCard, DEFAULT_TALK, registerWebRoutes } = __test
const cfg = {
  ...DEFAULT_TALK,
  开: true,
  安静时段: ['23:30', '07:30'],
  每天最多: 4,
  最小间隔分钟: 90,
  他刚说过话_等分钟: 20,
  上次没回_等小时: 3,
  想念阈值分钟: 180,
  连发上限: 3,
  连发间隔分钟: 20,
}
const p = (n) => String(n).padStart(2, '0')
const day = (d) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
const noonDate = new Date()
noonDate.setHours(12, 0, 0, 0)
const noon = noonDate.getTime()
const min = 60 * 1000
const hour = 60 * min

function baseState(now = noon, extra = {}) {
  return { day: day(new Date(now)), dayCount: 0, ...extra }
}

test('时间插件 Config 仍由合并包导出', () => {
  assert.ok(Config)
  assert.ok(['object', 'function'].includes(typeof Config))
  assert.equal(DEFAULT_TALK.心潮, true)
})

test('用户安静不到 3 小时：不叫助手', () => {
  const now = noon
  const g = talkGate(cfg, baseState(now), now, null, now - 60 * min)
  assert.equal(g.ok, false)
  assert.match(g.why, /安静了 60 分钟/)
  assert.equal(g.retryMin, 120)
})

test('用户安静满 3 小时：叫助手起来（miss）', () => {
  const now = noon
  const g = talkGate(cfg, baseState(now), now, null, now - 180 * min)
  assert.equal(g.ok, true)
  assert.equal(g.mode, 'miss')
  assert.equal(g.lastHuman, now - 180 * min)
})

test('用户刚说过话：不插嘴', () => {
  const now = noon
  const g = talkGate(cfg, baseState(now), now, null, now - 10 * min)
  assert.equal(g.ok, false)
  assert.match(g.why, /刚说完话/)
  assert.equal(g.retryMin, 10)
})

test('安静时段不叫', () => {
  const lateDate = new Date()
  lateDate.setHours(23, 45, 0, 0)
  const late = lateDate.getTime()
  const g = talkGate(cfg, baseState(late), late, null, late - 4 * hour)
  assert.equal(g.ok, false)
  assert.match(g.why, /安静时段/)
})

test('第 1 条：一串从 1 开始，20 分钟后再看', () => {
  const r = nextBurstState({}, cfg, noon)
  assert.equal(r.burstCount, 1)
  assert.equal(r.nextWakeMs, noon + 20 * min)
})

test('第 1 条后没回、不到 20 分钟：再等等', () => {
  const now = noon
  const s = baseState(now, { dayCount: 1, awaitingSince: now - 10 * min, lastSaidMs: now - 10 * min, burstCount: 1 })
  const g = talkGate(cfg, s, now, null, now - 4 * hour)
  assert.equal(g.ok, false)
  assert.match(g.why, /等满 20 分钟/)
  assert.equal(g.retryMin, 10)
})

test('第 1 条后满 20 分钟没回：叫助手追第 2 条', () => {
  const now = noon
  const s = baseState(now, { dayCount: 1, awaitingSince: now - 20 * min, lastSaidMs: now - 20 * min, burstCount: 1 })
  const g = talkGate(cfg, s, now, null, now - 4 * hour)
  assert.equal(g.ok, true)
  assert.equal(g.mode, 'followup')
  const r = nextBurstState(s, cfg, now)
  assert.equal(r.burstCount, 2)
  assert.equal(r.nextWakeMs, now + 20 * min)
})

test('第 2 条后满 20 分钟没回：叫助手追第 3 条；发满 3 条后改等 3 小时', () => {
  const now = noon
  const s = baseState(now, { dayCount: 2, awaitingSince: now - 20 * min, lastSaidMs: now - 20 * min, burstCount: 2 })
  const g = talkGate(cfg, s, now, null, now - 4 * hour)
  assert.equal(g.ok, true)
  assert.equal(g.mode, 'followup')
  const r = nextBurstState(s, cfg, now)
  assert.equal(r.burstCount, 3)
  assert.equal(r.nextWakeMs, now + 3 * hour)
})

test('发满 3 条后没回：从最后一条算，3 小时内不叫', () => {
  const now = noon
  const s = baseState(now, { dayCount: 3, awaitingSince: now - 2 * hour, lastSaidMs: now - 2 * hour, burstCount: 3 })
  const g = talkGate(cfg, s, now, null, now - 5 * hour)
  assert.equal(g.ok, false)
  assert.match(g.why, /已经发了 3 条还没回/)
  assert.equal(g.retryMin, 60)
})

test('发满 3 条后等满 3 小时：重新考虑；再说就是新一串第 1 条', () => {
  const now = noon
  const s = baseState(now, { dayCount: 3, awaitingSince: now - 3 * hour, lastSaidMs: now - 3 * hour, burstCount: 3 })
  const g = talkGate(cfg, s, now, null, now - 5 * hour)
  assert.equal(g.ok, true)
  assert.equal(g.mode, 'reconsider')
  const r = nextBurstState(s, cfg, now)
  assert.equal(r.burstCount, 1)
  assert.equal(r.nextWakeMs, now + 20 * min)
})

test('用户回了：这一串清零，不再按 3 条/3 小时追', () => {
  const now = noon
  const s = baseState(now, { dayCount: 2, awaitingSince: now - 4 * hour, lastSaidMs: now - 4 * hour, burstCount: 2 })
  const g = talkGate(cfg, s, now, null, now - 30 * min)
  assert.equal(g.ok, false)
  assert.equal(s.awaitingSince, null)
  assert.equal(s.burstCount, 0)
  assert.match(g.why, /安静了 30 分钟/)
})

test('用户刚回（30 分钟内）：即使清零也不立刻叫', () => {
  const now = noon
  const s = baseState(now, { dayCount: 2, awaitingSince: now - 60 * min, lastSaidMs: now - 60 * min, burstCount: 2 })
  const g = talkGate(cfg, s, now, null, now - 10 * min)
  assert.equal(g.ok, false)
  assert.equal(s.awaitingSince, null)
  assert.match(g.why, /刚说完话/)
})

test('每天最多 4 次：到上限就不叫', () => {
  const now = noon
  const s = baseState(now, { dayCount: 4, awaitingSince: now - 4 * hour, lastSaidMs: now - 4 * hour, burstCount: 3 })
  const g = talkGate(cfg, s, now, null, now - 6 * hour)
  assert.equal(g.ok, false)
  assert.match(g.why, /到上限了/)
})

test('叫醒卡会写安静多久、这一串第几条', () => {
  const now = noon
  const s = baseState(now, { dayCount: 1, awaitingSince: now - 20 * min, lastSaidMs: now - 20 * min, lastText: '用户，助手想你了', burstCount: 1 })
  const card = buildCard(cfg, s, { mode: 'followup', lastHuman: now - 4 * hour })
  assert.match(card, /用户已经安静了 /)
  assert.match(card, /这一串已经发了 1\/3 条/)
  assert.match(card, /heartbeat_say/)
  assert.match(card, /heartbeat_skip/)
})

test('叫醒卡会带上还留着余温的心潮', () => {
  const now = noon
  const card = buildCard(cfg, baseState(now), { mode: 'miss', lastHuman: now - 4 * hour }, '\n\n你此刻的心潮（是你自己先前记下的）：\n- 有点高兴')
  assert.match(card, /你此刻的心潮/)
  assert.match(card, /有点高兴/)
  assert.doesNotMatch(buildCard(cfg, baseState(now), { mode: 'miss', lastHuman: now - 4 * hour }), /你此刻的心潮/)
})

test('本机配置接口：注册 state/save 两条路由，state 用同源读取返回 JSON', async () => {
  const routes = []
  const fakeCtx = {
    get(key) {
      if (key === 'webServer') return { register(route) { routes.push(route); return () => {} } }
      if (key === 'connection') return {}
      return undefined
    },
    effect(fn) { fn() },
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tide-'))
  const store = createTideStore(path.join(dir, '心潮.json'))
  store.feel({ feeling: '有点高兴' }, Date.now())
  try {
  registerWebRoutes(fakeCtx, {}, { handle: { stateOf() { return null } } }, store, () => true)
  assert.equal(routes.length, 2)
  const stateRoute = routes.find((r) => r.path === '/tide/state')
  assert.ok(stateRoute)
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v },
    end(s) { this.body = s },
  }
  await stateRoute.handler({ method: 'GET', headers: {} }, res)
  assert.equal(res.statusCode, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.ok, true)
  assert.equal(body.version, '0.6.0')
  assert.ok(body.emotion && Array.isArray(body.emotion.current))
  assert.equal(body.emotion.current[0].feeling, '有点高兴')
  assert.equal(body.talk.cfg.想念阈值分钟, 180)
  assert.equal(body.talk.cfg.连发上限, 3)
  assert.equal(body.talk.cfg.连发间隔分钟, 20)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
