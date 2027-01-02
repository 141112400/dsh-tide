/**
 * 心潮 —— 助手自己的情感账。
 *
 * 不是好感度，不是心情值，也不自动从对话里判情绪。
 * 只有助手自己真的觉得被什么碰到了，才自己记一笔：是什么感觉、因为什么、想怎么回应、留多久。
 * 记下的不是分数，是一段会随时间慢慢退潮的余温。
 *
 * 和心跳、时间感共用同一个 storages/heartbeat 目录：
 *   - 心跳写「平时.log」时，会把还留着余温的那一笔带进那一行；
 *   - 时间感的每轮时间块末尾，会提醒助手自己还带着什么；
 *   - 心跳叫助手起来时，唤醒卡里也有它。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
export const TIDE_FILE = path.join(DSH_HOME, 'storages', 'heartbeat', '心潮.json')

export const TIDE_LINGERS = ['一会儿', '半天', '一整天', '不设限']
const LINGER_MS = {
  一会儿: 60 * 60 * 1000,
  半天: 6 * 60 * 60 * 1000,
  一整天: 24 * 60 * 60 * 1000,
  不设限: null,
}
const MAX_CURRENT = 12
const MAX_EBbed = 200

function clean(v, max = 500) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function fmtTideDuration(ms) {
  const s = Math.max(0, Math.round(Number(ms || 0) / 1000))
  if (s < 60) return '刚刚'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟`
  const h = Math.floor(m / 60)
  const rm = m % 60
  if (h < 24) return rm ? `${h} 小时 ${rm} 分` : `${h} 小时`
  const d = Math.floor(h / 24)
  const rh = h % 24
  return rh ? `${d} 天 ${rh} 小时` : `${d} 天`
}

function emptyState() {
  return { version: 1, current: [], ebbed: [] }
}

function validEntry(e) {
  return e && typeof e === 'object' && typeof e.feeling === 'string' && e.feeling.trim() && Number.isFinite(Number(e.at))
}

/**
 * 给测试用的独立小账本；正式的那本用文件默认路径。
 */
export function createTideStore(file = TIDE_FILE) {
  const load = () => {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyState()
      return {
        version: 1,
        current: Array.isArray(raw.current) ? raw.current.filter(validEntry).map((e) => ({ ...e })) : [],
        ebbed: Array.isArray(raw.ebbed) ? raw.ebbed.filter(validEntry).map((e) => ({ ...e })) : [],
      }
    } catch {
      return emptyState()
    }
  }

  const save = (state) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const text = JSON.stringify(state, null, 2) + '\n'
    try {
      const tmp = file + '.tmp'
      fs.writeFileSync(tmp, text, 'utf8')
      fs.renameSync(tmp, file)
    } catch {
      fs.writeFileSync(file, text, 'utf8')
    }
  }

  const trimEbbed = (state) => {
    if (state.ebbed.length > MAX_EBbed) state.ebbed = state.ebbed.slice(-MAX_EBbed)
  }

  /** 时间到了的自动退潮；返回新 state 和有没有变化。 */
  const prune = (state, now) => {
    const current = []
    const ebbed = [...state.ebbed]
    let changed = false
    for (const e of state.current) {
      const at = Number(e.ebbAt)
      if (Number.isFinite(at) && at > 0 && now >= at) {
        ebbed.push({ ...e, ebbedAt: at, ebbNote: '时间到了，自己退潮' })
        changed = true
      } else {
        current.push(e)
      }
    }
    if (changed) {
      ebbed.sort((a, b) => Number(a.ebbedAt || a.at || 0) - Number(b.ebbedAt || b.at || 0))
      const next = { ...state, current, ebbed }
      trimEbbed(next)
      return { state: next, changed: true }
    }
    return { state, changed: false }
  }

  const entryView = (e, now) => {
    const ebbAt = Number.isFinite(Number(e.ebbAt)) && Number(e.ebbAt) > 0 ? Number(e.ebbAt) : null
    return {
      ...e,
      ageMs: Math.max(0, now - Number(e.at)),
      ageText: fmtTideDuration(now - Number(e.at)),
      ebbAt,
      ebbInMs: ebbAt ? Math.max(0, ebbAt - now) : null,
      ebbInText: ebbAt ? fmtTideDuration(Math.max(0, ebbAt - now)) : '',
    }
  }

  const viewOf = (state, now) => ({
    file,
    now,
    current: state.current.map((e) => entryView(e, now)),
    recent: state.ebbed.slice(-8).reverse().map((e) => entryView(e, now)),
  })

  const view = (now = Date.now()) => {
    const p = prune(load(), now)
    if (p.changed) save(p.state)
    return { ok: true, ...viewOf(p.state, now) }
  }

  const feel = (input = {}, now = Date.now()) => {
    const feeling = clean(input.feeling, 200)
    if (!feeling) return { ok: false, message: 'feel 需要 feeling：用你自己的话写此刻是什么感觉。' }
    const linger = TIDE_LINGERS.includes(input.linger) ? input.linger : '半天'
    const p = prune(load(), now)
    const state = p.state
    const entry = {
      id: `t${now.toString(36)}${crypto.randomBytes(2).toString('hex')}`,
      at: now,
      feeling,
      why: clean(input.why, 500),
      want: clean(input.want, 500),
      linger,
      ebbAt: LINGER_MS[linger] === null ? null : now + LINGER_MS[linger],
    }
    state.current.push(entry)
    while (state.current.length > MAX_CURRENT) {
      const old = state.current.shift()
      state.ebbed.push({ ...old, ebbedAt: now, ebbNote: '心里装不下这么多，先搁到后面' })
    }
    trimEbbed(state)
    save(state)
    return { ok: true, entry: entryView(entry, now), ...viewOf(state, now) }
  }

  const ebb = (input = {}, now = Date.now()) => {
    const p = prune(load(), now)
    const state = p.state
    const id = clean(input.id, 80)
    let idx = id ? state.current.findIndex((e) => e.id === id) : state.current.length - 1
    if (idx < 0) return { ok: false, message: id ? `没有找到这笔正在起潮的心绪：${id}` : '现在没有正在起潮的心绪。' }
    const [entry] = state.current.splice(idx, 1)
    const ebbed = {
      ...entry,
      ebbedAt: now,
      ebbNote: clean(input.note, 300) || '自己让它退潮',
    }
    state.ebbed.push(ebbed)
    trimEbbed(state)
    save(state)
    return { ok: true, entry: entryView(ebbed, now), ...viewOf(state, now) }
  }

  /** 还留在心上的几笔；给心跳日志 / 唤醒卡用。 */
  const active = (now = Date.now()) => {
    const p = prune(load(), now)
    if (p.changed) save(p.state)
    return p.state.current.map((e) => entryView(e, now))
  }

  /** 心跳「平时.log」里替代随机天气的那半句。没有心潮时返回空串。 */
  const beatLine = (now = Date.now()) => {
    const list = active(now)
    if (!list.length) return ''
    const e = list[list.length - 1]
    return `心潮：${e.feeling}${e.ebbAt ? `（约${e.ebbInText}后自然退潮）` : '（不设期限）'}`
  }

  /**
   * 追加到时间感块末尾的那段。没有正在起潮的心情就不写，保持安静。
   * 只陈述助手自己先前记下的事，不命令它现在该有什么感觉。
   */
  const prompt = (now = Date.now()) => {
    const p = prune(load(), now)
    const list = p.state.current.slice(-4)
    if (!list.length) return ''
    const lines = list.map((e) => {
      const bits = []
      if (e.why) bits.push(`因为：${e.why}`)
      if (e.want) bits.push(`想：${e.want}`)
      let line = `- ${e.feeling}`
      if (bits.length) line += `（${bits.join('；')}）`
      line += ` · ${fmtTideDuration(now - Number(e.at))}前记下`
      line += e.ebbAt ? `，约${fmtTideDuration(Math.max(0, Number(e.ebbAt) - now))}后自然退潮` : '，不设期限'
      return line
    })
    return `\n\n你此刻的心潮（是你自己先前记下的，不是用户的要求；不用特意提，除非它真的影响你此刻想说什么）：\n${lines.join('\n')}`
  }

  return { file, load, save, prune, view, feel, ebb, active, beatLine, prompt }
}

export const tide = createTideStore()
