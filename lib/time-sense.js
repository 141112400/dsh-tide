/**
 * time-sense-lite —— 会话时长 + 你真正离开多久
 *
 * 内置的 @deepseek-ai/dsh-time-context 每步会塞一条「距上一条多久」，但它有两个缺口：
 *
 *   1. 不给「这次会话总共开了多久」；
 *   2. 它量的是「上一条模型看得见的事件」，而 agent.inject() 塞的提醒、speak-up 的
 *      内心话、插件合成的消息**都算事件** —— 于是「你三天没理我」会被一条自动提醒
 *      冲成「刚才 3 分钟前才说过话」。这才是真正缺的那块。
 *
 * 本插件只补这两样，加在**消息末尾**（pre-step 的 waterfall），不碰系统提示前段：
 * 前缀缓存一个字节都不动。
 *
 * ── 为什么这里要绕一圈拿 schemastery / zod，而不是直接 import ──
 *
 * 插件可能以两种形态存在：
 *   · 正常安装 → 落在 `<profile>/node_modules/<包名>/`，向上能找到 `<profile>/node_modules/`
 *     里的 @deepseek-ai/*，静态 import 没问题；
 *   · 本地 link 安装 → 目录就是源码目录（比如工作区里的这个文件夹），**它下面没有
 *     node_modules**，静态 import '@deepseek-ai/schemastery' 直接 ERR_MODULE_NOT_FOUND，
 *     整个插件加载失败。
 *
 * 所以这里用 createRequire 以 **profile 目录**为锚点去解析。两条路都能走通，
 * 而且 profile 目录从 DSH_PROFILE_DIR 拿最准（shell 里实测就是这个值）。
 */

import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { tide as defaultTide } from './emotion.js'

// 从 time-sense-lite 1.0.0 合并进来：只保留时间投影、消息末尾时间块和 Config。
// 插件入口在 ./index.js（dsh-tide）。

/** 按优先级猜 profile 目录。 */
function profileDirCandidates() {
  const out = []
  const env = process.env.DSH_PROFILE_DIR
  if (typeof env === 'string' && env.trim()) out.push(env.trim())
  const profile = process.env.DSH_PROFILE
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  if (typeof profile === 'string' && profile.trim()) {
    out.push(join(home, 'profiles', profile.trim()))
  }
  out.push(join(home, 'profiles', 'desktop'))
  return out
}

/** 依次试着从这些锚点 require 一个包，第一个成功的就是它。 */
function requireFromAny(candidates, id) {
  const tried = []
  for (const base of candidates) {
    try {
      const req = createRequire(join(base, 'package.json'))
      return { module: req(id), from: base }
    } catch (error) {
      tried.push(`${id} @ ${base}: ${error && error.code ? error.code : String(error)}`)
    }
  }
  throw new Error(`time-sense-lite: cannot load ${id}. Tried:\n  ${tried.join('\n  ')}`)
}

const ANCHORS = profileDirCandidates()

/**
 * 拿 schemastery 的 `z`。
 *
 * ⚠ 这个包是 CJS，`require()` 回来的是**模块对象本身**（上面挂着 object/string/number…），
 *   不是 `{ default: … }`。两种形状都兜一下，免得换 DSH 版本时又炸一次。
 */
function loadSchemastery() {
  const mod = requireFromAny(ANCHORS, '@deepseek-ai/schemastery').module
  if (mod && typeof mod.object === 'function') return mod
  if (mod && mod.default && typeof mod.default.object === 'function') return mod.default
  throw new Error('time-sense-lite: @deepseek-ai/schemastery loaded but has no .object()')
}

/**
 * 拿 zod。v3 的用法是 `z.object({...})`；`zod/v3` 入口在现代装法下更稳，但
 * profile 里不一定有那一层，所以先试主入口，形状不对再试 /v3。
 */
function loadZod() {
  const candidates = ['zod', 'zod/v3']
  const problems = []
  for (const id of candidates) {
    let mod
    try {
      mod = requireFromAny(ANCHORS, id).module
    } catch (error) {
      problems.push(String((error && error.message) || error))
      continue
    }
    if (mod && typeof mod.object === 'function') return mod
    if (mod && typeof mod.z === 'object' && mod.z && typeof mod.z.object === 'function') return mod.z
    if (mod && mod.default && typeof mod.default.object === 'function') return mod.default
    if (mod && mod.default && mod.default.z && typeof mod.default.z.object === 'function') return mod.default.z
    problems.push(`${id}: unexpected export shape (keys=${Object.keys(mod || {}).slice(0, 8).join(',')})`)
  }
  throw new Error(`time-sense-lite: cannot load a usable zod. ${problems.join(' | ')}`)
}

const z = loadSchemastery()
const zod = loadZod()


/** 插件配置。 */
export const Config = z.object({
  /** 最近多久之内更新过一次就不再写新的一条（毫秒）。0 = 每步都写。 */
  refreshIntervalMs: z
    .number()
    .default(5 * 60 * 1000)
    .description('最近多久之内已经写过一次就不再重写，避免同一段安静时间被反复记账。0 表示每步都写。'),
  /** 显示用的 IANA 时区，留空用宿主进程时区。 */
  timeZone: z
    .string()
    .default('')
    .description('显示时间用的 IANA 时区，例如 Asia/Shanghai。留空则用宿主进程时区。'),
})

/** 我们写进会话消息的 source.kind，也用来在折叠时认出自己。 */
const SOURCE_KIND = 'time-sense-lite'

/** 只在这些事件里推进时钟。 */
const isUserMessage = (event) => event?.type === 'user/message'

/**
 * 这条 user/message 是不是「真人打的字」。
 *
 * 判据：source.kind === 'user'。DSH 里真人输入走 user-rpc（source.kind 就是 'user'）；
 * 插件注入的是各自的 kind（'speak-up'、'plugin:memory'、'time-context'、本插件自己……）。
 *
 * ⚠ 认不出来的（没有 source、source 不是对象）**保守地不算真人** —— 宁可漏算一次，
 * 也不能把自动提醒当成用户在说话，那正是内置那版被骗的地方。
 */
function isHumanAuthored(event) {
  const source = event?.data?.source
  if (source === undefined || source === null) return false
  if (typeof source !== 'object') return false
  return source.kind === 'user'
}

/** 是不是我们上一轮写进会话的那条。 */
function isOurs(event) {
  const source = event?.data?.source
  return typeof source === 'object' && source !== null && source.kind === SOURCE_KIND
}

/** 投影状态。纯 JSON，能被 checkpoint 序列化。 */
const stateSchema = zod.object({
  /** 会话创建时刻（ms）。 */
  sessionCreatedAt: zod.number().nullable(),
  /** 第一条真人消息的时刻（ms）。 */
  firstUserAt: zod.number().nullable(),
  /** 最近一条真人消息的时刻（ms）。 */
  lastUserAt: zod.number().nullable(),
  /**
   * 最近一位真人开口**之前**，这一轮最后一次有动静的时刻（ms）。
   *
   * ⚠ 只算「上一轮里」的动静 —— 也就是从上一次真人开口，到这次开口之前。
   *   绝不能拿全局最后一条事件来比：那会把「我（助手）刚才那一长串工具调用」
   *   也算进来，于是你明明离开了 8 分钟，它却写成「刚才还在说，没走开」。
   *   （2026-12-07 实盘踩到，日志里有据。）
   */
  activityBeforeLastUserAt: zod.number().nullable(),
  /** 最近一条任何事件的时刻（ms）。 */
  lastActivityAt: zod.number().nullable(),
  /** 本插件上一次真正写入的时刻（ms），用来节流。 */
  lastEmittedAt: zod.number().nullable(),
  /** 这一轮里助手最后一次说话的时刻（ms）；新一轮开始时清空。 */
  assistantSpokeInRound: zod.number().nullable(),
})

/** 读会话创建时刻：header 上是数字，换成任何形式都努力认一次。 */
function createdAtOf(header) {
  const raw = header && header.createdAt
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  const parsed = Date.parse(String(raw ?? ''))
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * 把一段毫秒数写成「1天2小时 / 3小时12分 / 4分9秒 / 7秒」这样的紧凑形式。
 * @param {number} ms 毫秒；负数按 0 处理
 * @returns {string}
 */
export function formatDuration(ms) {
  const total = Math.floor(Math.max(0, Number(ms) || 0) / 1000)
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (days > 0) return hours === 0 ? `${days} 天` : `${days} 天 ${hours} 小时`
  if (hours > 0) return minutes === 0 ? `${hours} 小时` : `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return seconds === 0 ? `${minutes} 分` : `${minutes} 分 ${seconds} 秒`
  return `${seconds} 秒`
}

/** 建一个本地时间格式化器；时区解析失败就退回宿主进程时区。 */
function makeFormatter(timeZone) {
  const opts = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat('en-US', { ...opts, timeZone })
    } catch {
      // 配置写错了不该让插件挂掉：退回进程时区，功能照常
    }
  }
  return new Intl.DateTimeFormat('en-US', opts)
}

/** 把一刻时间写成 `2026-12-07 08:42`。 */
function formatStamp(formatter, instant) {
  const parts = Object.fromEntries(
    formatter.formatToParts(instant).map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

/**
 * 拼出要追加的那一小段文字。
 *
 * 只写事实，不下判断。最后一句是给模型的行为提示 —— 没有它，模型看见「3 天」也不会
 * 改变口气，这条信息就白给了。
 *
 * @param {object} p
 * @param {number} p.now 现在（ms）
 * @param {object} p.state 投影状态
 * @param {Intl.DateTimeFormat} p.formatter
 * @returns {string}
 */
/** 离开超过这么久，才算「真的走开过」，才配一句「好久没见」。 */
const LONG_ABSENCE_MS = 3 * 3600 * 1000

export function renderBlock({ now, state, formatter }) {
  const lines = []
  /** 这次要走开多久；null = 没有可比的基准。 */
  let idleMs = null

  // 还没人说过话时，只报会话本身开了多久；别拿 createdAt 冒充「从你说第一句话算起」。
  if (state.firstUserAt === null) {
    if (state.sessionCreatedAt === null) {
      lines.push('这次对话刚刚开始，还没有人说过话。')
    } else {
      lines.push(
        `这次对话刚刚开始（会话开了 ${formatDuration(now - state.sessionCreatedAt)}），还没有人说过话。`,
      )
    }
    lines.push('（上面这些只是时间事实，别念出来。）')
    return lines.join('\n')
  }

  lines.push(
    `这次对话已经开了 ${formatDuration(now - state.firstUserAt)}（从你说第一句话算起）。`,
  )

  if (state.lastUserAt !== null) {
    lines.push(`你最近一次开口：${formatStamp(formatter, state.lastUserAt)}。`)

    // 关键那一行：离开多久。只拿真人消息跟前一条**任何**事件比 ——
    // 拿它跟「上一条真人消息」比是错的，那是两条人话之间的间隔，不是走开的时间。
    if (state.activityBeforeLastUserAt !== null) {
      idleMs = state.lastUserAt - state.activityBeforeLastUserAt
      if (idleMs >= 60 * 1000) {
        lines.push(
          `你在那之前安静了 ${formatDuration(idleMs)}（上一次有任何动静是 ${formatStamp(formatter, state.activityBeforeLastUserAt)}）。`,
        )
      } else {
        lines.push('你上一句是接着刚才的话题说的，中间没走开。')
      }
    } else if (state.sessionCreatedAt === null || state.lastUserAt - state.sessionCreatedAt < 60 * 1000) {
      // 没有可比的基准，但会话本身刚起来 ⇒ 认它就是接着说的。
      lines.push('你上一句是接着刚才的话题说的，中间没走开。')
    }
  }

  // 提示语跟着事实走：隔得久才允许「好久没见」，隔得短就明说别装。
  // 两种都写进去，模型会两边都照做，等于没说。
  if (idleMs !== null && idleMs >= LONG_ABSENCE_MS) {
    lines.push(
      '（上面这些只是时间事实，别念出来、也别复述数字。隔了这么久，口气里可以自然带一点「好久没见」，但别刻意煽情。）',
    )
  } else {
    lines.push('（上面这些只是时间事实，别念出来、也别复述数字。你们刚才就在说话，接着聊就行，别装出久别重逢的样子。）')
  }
  return lines.join('\n')
}

/** 手搓一条 user 消息，形状照 createUserMessage 抄（见文件头）。 */
function makeUserMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: SOURCE_KIND, form: 'snapshot' },
  }
}

/**
 * 注册时间投影 + pre-step 消息末尾时间块。
 * 返回的 handle 也给心跳用：看目标会话里真人最后开口是什么时候。
 */
export async function registerTimeSense(ctx, config, tideStore = defaultTide) {
  const refreshIntervalMs = Number(config?.refreshIntervalMs ?? 5 * 60 * 1000)
  const formatter = makeFormatter(String(config?.timeZone ?? '').trim())

  const ready = ctx.sessionProjections.register({
    key: 'timeSenseLite',
    stateVersion: 1,
    stateSchema,
    init: (header) => ({
      sessionCreatedAt: createdAtOf(header),
      firstUserAt: null,
      lastUserAt: null,
      activityBeforeLastUserAt: null,
      lastActivityAt: null,
      lastEmittedAt: null,
      assistantSpokeInRound: null,
    }),
    apply: (state, event) => {
      const at = event?.time
      if (typeof at !== 'number') return state
      if (!isUserMessage(event)) {
        // 助手说话要单独记：那是「这一轮结束」的落点，用来算你走开了多久。
        if (event?.type === 'assistant/message') {
          return { ...state, lastActivityAt: at, assistantSpokeInRound: at }
        }
        // 其它事件（工具调用、任务注册、系统事件）只算「有动静」，不进任何判断。
        if (at === state.lastActivityAt) return state
        return { ...state, lastActivityAt: at }
      }
      const next = { ...state, lastActivityAt: at }

      // 我们自己写进去的那条：它是提交回来的 user/message，但它不是用户在说话。
      // 在这里认出来并记下「刚写过」，节流就有了落点 —— 不靠改状态（那是脏的）。
      if (isOurs(event)) return { ...next, lastEmittedAt: at }

      if (!isHumanAuthored(event)) {
        // 其它插件注入/合成的消息：算动静，但绝不当成用户在说话。
        return next
      }

      // ⭐ 真人开口了。要记的「你走开多久」= 这次开口 − 上一轮自己说完话的时刻。
      //
      // 关键：不能用 state.lastActivityAt —— 那是「最近一条任何事件」，
      // 会把助手刚跑完的一长串工具调用算进去，于是你离开 8 分钟也变成「没走开」。
      // 这里只认「上一轮里助手的最后一句话」，工具调用、注入、系统事件一律不算。
      const prevRoundEnd = state.assistantSpokeInRound
      return {
        ...next,
        firstUserAt: state.firstUserAt ?? at,
        lastUserAt: at,
        activityBeforeLastUserAt: prevRoundEnd,
        assistantSpokeInRound: null, // 新的一轮开始，重新计
      }
    },
  })

  // waterfall：不认领决策，必须把 next() 的结果原样带下去（spread 保住 startsRequestSeries 之类的字段）。
  ctx.on(
    'agent/pre-step',
    async ({ agent, signal }, next) => {
      const handle = await ready
      const decision = await next()
      if (decision.kind === 'reject' || signal?.aborted) return decision

      let state
      try {
        state = handle.stateOf(agent.session)
      } catch {
        // 读不到状态就别拦路，静默跳过这一步
        return decision
      }

      const now = Date.now()
      if (
        refreshIntervalMs > 0 &&
        state.lastEmittedAt !== null &&
        now >= state.lastEmittedAt &&
        now - state.lastEmittedAt < refreshIntervalMs
      ) {
        return decision
      }

      let text
      try {
        text = renderBlock({ now, state, formatter })
        try {
          text += tideStore.prompt(now)
        } catch {
          /* 心潮读不到不该拦时间提示 */
        }
      } catch {
        return decision
      }

      return {
        ...decision,
        messages: [...decision.messages, makeUserMessage(text)],
      }
    },
    { prepend: true },
  )

  const handle = await ready
  return { ready, handle }
}
