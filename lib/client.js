// 心跳与时间 · 网页半边：插件列表 -> 心跳与时间 -> 配置。
// 只和本机宿主的两条接口打交道：GET /tide/state、POST /tide/save。
window.__ModuleLoader__.load({
  id: 'dsh-tide',
  factory: (require) => {
    var module = { exports: {} }
    const React = require('react')
    const h = React.createElement
    const B = '/tide'

    const call = (path, init) => {
      const opts = { cache: 'no-store', credentials: 'same-origin', ...init }
      try { if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(15000) } catch { /* 老浏览器 */ }
      return fetch(B + path, opts)
        .then((r) => r.json().catch(() => ({})).then((j) => ({ ...(j || {}), ok: Boolean(r.ok && j && j.ok), status: r.status })))
        .catch((e) => ({ ok: false, status: 0, message: e && e.name === 'TimeoutError' ? 'DSH 没回应（超时）' : '连不上 DSH' }))
    }

    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13, lineHeight: 1.7, maxWidth: 760 },
      card: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', borderRadius: 10, padding: '12px 14px', background: 'var(--dsw-alias-bg-layer-1, transparent)' },
      h: { fontSize: 14, fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      dim: { opacity: 0.62, fontSize: 12 },
      row: { display: 'flex', flexDirection: 'column', gap: 4 },
      input: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.15))', borderRadius: 6, padding: '6px 8px', background: 'transparent', color: 'inherit', fontSize: 13, width: '100%', boxSizing: 'border-box' },
      btn: { border: 'none', borderRadius: 8, padding: '7px 16px', background: 'var(--dsw-alias-state-business-primary, #2563eb)', color: '#fff', fontSize: 13, cursor: 'pointer' },
      ghost: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.2))', borderRadius: 8, padding: '7px 14px', background: 'transparent', color: 'inherit', fontSize: 13, cursor: 'pointer' },
      ok: { color: 'var(--dsw-alias-state-business-primary, #2563eb)' },
      bad: { color: 'var(--dsw-alias-state-danger-primary, #c0392b)' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 8 },
      stat: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.09))', borderRadius: 8, padding: '8px 10px', minWidth: 0 },
      statLabel: { fontSize: 11.5, opacity: 0.58, marginBottom: 2 },
      statVal: { fontSize: 17, fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' },
      dot: { width: 7, height: 7, borderRadius: '50%', display: 'inline-block', background: '#2e9f6e', boxShadow: '0 0 0 3px rgba(46,159,110,.14)', flex: '0 0 7px' },
      line: { fontFamily: 'Consolas, "Cascadia Mono", monospace', fontSize: 11.5, lineHeight: 1.65, opacity: 0.72, overflowWrap: 'anywhere' },
      quote: { borderLeft: '2px solid var(--dsw-alias-border-l2, rgba(0,0,0,.18))', paddingLeft: 10, margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
      details: { border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))', borderRadius: 8, padding: '8px 10px', marginTop: 4 },
      summary: { cursor: 'pointer', fontWeight: 600, fontSize: 12.5 },
      fieldHint: { fontSize: 11.5, opacity: 0.55, lineHeight: 1.55 },
      group: { gridColumn: '1 / -1', fontWeight: 600, fontSize: 12.5, opacity: 0.68, margin: '4px 0 -2px' },
      feedback: { marginTop: 10, borderRadius: 8, padding: '7px 10px', fontSize: 12.5, border: '1px solid transparent' },
    }

    const p2 = (n) => String(n).padStart(2, '0')
    const fmtClock = (ms) => {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '—'
      const d = new Date(n)
      const now = new Date()
      const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`
      return d.toDateString() === now.toDateString() ? hm : `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${hm}`
    }
    const fmtFull = (ms) => {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '—'
      const d = new Date(n)
      return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
    }
    const fmtDur = (ms) => {
      const n = Number(ms)
      if (!Number.isFinite(n)) return '—'
      const t = Math.max(0, Math.floor(n / 1000))
      const d = Math.floor(t / 86400), hr = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
      if (d > 0) return hr ? `${d} 天 ${hr} 小时` : `${d} 天`
      if (hr > 0) return m ? `${hr} 小时 ${m} 分` : `${hr} 小时`
      if (m > 0) return `${m} 分钟`
      return `${s} 秒`
    }
    const fmtIn = (ms, now) => {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '—'
      const d = n - now
      return d <= 0 ? '现在' : `还有 ${fmtDur(d)}`
    }
    const num = (v) => (v === '' || v === null || v === undefined ? '' : String(v))

    function formFromState(st) {
      const c = st.talk.cfg
      const skip = Array.isArray(c.skip后等待分钟) ? c.skip后等待分钟 : [90, 120]
      const quiet = Array.isArray(c.安静时段) ? c.安静时段 : ['23:30', '07:30']
      const wake = Array.isArray(c.唤醒间隔分钟) ? c.唤醒间隔分钟 : [45, 75]
      return {
        enabled: Boolean(c.开),
        emotion: c.心潮 !== false,
        miss: num(c.想念阈值分钟), dailyMax: num(c.每天最多), burstMax: num(c.连发上限), burstGap: num(c.连发间隔分钟),
        unrepliedHours: num(c.上次没回_等小时), waitAfterSpoke: num(c.他刚说过话_等分钟), minGap: num(c.最小间隔分钟),
        skipMin: num(skip[0]), skipMax: num(skip[1]), quietStart: quiet[0] || '23:30', quietEnd: quiet[1] || '07:30',
        target: c.目标会话 || '', fallback: c.回退会话 || '', qq: c.对方QQ || '', wakeMin: num(wake[0]), wakeMax: num(wake[1]),
      }
    }

    function Field({ label, hint, children }) {
      return h('label', { style: S.row },
        h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, label),
        children,
        hint ? h('span', { style: S.fieldHint }, hint) : null)
    }

    function Stat({ label, value, sub }) {
      return h('div', { style: S.stat },
        h('div', { style: S.statLabel }, label),
        h('div', { style: S.statVal }, value),
        sub ? h('div', { style: S.dim }, sub) : null)
    }

    function Group({ text }) {
      return h('div', { style: S.group }, text)
    }

    function Root() {
      const [st, setSt] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [dirty, setDirty] = React.useState(false)
      const dirtyRef = React.useRef(false)
      const editRevRef = React.useRef(0)
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState('')
      const [msgKind, setMsgKind] = React.useState('ok')
      const [err, setErr] = React.useState('')

      const load = React.useCallback((replace = false) => {
        return call('/state').then((r) => {
          if (!r.ok) { setErr(r.message || '读取失败'); return false }
          setErr('')
          setSt(r)
          if (replace || !dirtyRef.current) {
            setForm(formFromState(r))
            dirtyRef.current = false
            setDirty(false)
          }
          return true
        })
      }, [])
      React.useEffect(() => {
        load(false)
        const t = setInterval(() => load(false), 10000)
        return () => clearInterval(t)
      }, [load])

      const upd = (key, value) => {
        dirtyRef.current = true
        editRevRef.current += 1
        setDirty(true)
        setMsg('')
        setForm((f) => ({ ...(f || {}), [key]: value }))
      }

      const reload = () => {
        if (dirty && typeof window !== 'undefined' && window.confirm && !window.confirm('重新读取会丢掉还没保存的改动，确定？')) return
        setMsg('')
        load(true).then((ok) => {
          if (!ok) { setMsgKind('bad'); setMsg('重新读取失败：' + (err || 'DSH 没回应')) }
        })
      }

      const validate = (f) => {
        const out = []
        const int = (v, label, min, max) => {
          const n = Number(v)
          if (!Number.isInteger(n) || n < min || n > max) out.push(`${label}要在 ${min}–${max} 之间`)
        }
        int(f.miss, '想念阈值', 1, 10080)
        int(f.dailyMax, '每天最多', 1, 20)
        int(f.burstMax, '连发上限', 1, 10)
        int(f.burstGap, '连发间隔', 1, 1440)
        int(f.waitAfterSpoke, '刚说过话等', 0, 1440)
        int(f.minGap, '两次主动至少隔', 1, 1440)
        int(f.skipMin, 'skip 后等待最短', 1, 1440)
        int(f.skipMax, 'skip 后等待最长', 1, 1440)
        if (Number.isInteger(Number(f.skipMin)) && Number.isInteger(Number(f.skipMax)) && Number(f.skipMin) > Number(f.skipMax)) out.push('skip 后等待：最短不能大于最长')
        int(f.wakeMin, '兜底唤醒最短', 1, 1440)
        int(f.wakeMax, '兜底唤醒最长', 1, 1440)
        if (Number.isInteger(Number(f.wakeMin)) && Number.isInteger(Number(f.wakeMax)) && Number(f.wakeMin) > Number(f.wakeMax)) out.push('兜底唤醒间隔：最短不能大于最长')
        const hours = Number(f.unrepliedHours)
        if (!Number.isFinite(hours) || hours < 0.1 || hours > 72) out.push('最后一条后等待要在 0.1–72 小时之间')
        const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/
        if (!timeRe.test(String(f.quietStart))) out.push('安静时段开始时间不对')
        if (!timeRe.test(String(f.quietEnd))) out.push('安静时段结束时间不对')
        if (!String(f.target || '').trim()) out.push('目标会话不能是空的')
        if (String(f.fallback || '').length > 200) out.push('回退会话太长了（最多 200 字符）')
        if (!/^\d{5,20}$/.test(String(f.qq || '').trim())) out.push('对方 QQ 要是 5–20 位数字')
        return out
      }

      const save = () => {
        if (!form) return
        const bad = validate(form)
        if (bad.length) { setMsgKind('bad'); setMsg('先别保存：' + bad[0]); return }
        const myRev = editRevRef.current
        setBusy(true)
        setMsg('')
        const patch = {
          开: Boolean(form.enabled),
          心潮: Boolean(form.emotion),
          想念阈值分钟: Number(form.miss),
          每天最多: Number(form.dailyMax),
          连发上限: Number(form.burstMax),
          连发间隔分钟: Number(form.burstGap),
          上次没回_等小时: Number(form.unrepliedHours),
          他刚说过话_等分钟: Number(form.waitAfterSpoke),
          最小间隔分钟: Number(form.minGap),
          skip后等待分钟: [Number(form.skipMin), Number(form.skipMax)],
          安静时段: [form.quietStart, form.quietEnd],
          目标会话: form.target,
          回退会话: form.fallback,
          对方QQ: form.qq,
          唤醒间隔分钟: [Number(form.wakeMin), Number(form.wakeMax)],
        }
        call('/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).then((r) => {
          setBusy(false)
          if (!r.ok) { setMsgKind('bad'); setMsg('保存失败：' + (r.message || '未知原因')); return }
          setSt(r)
          if (editRevRef.current === myRev) {
            setForm(formFromState(r))
            dirtyRef.current = false
            setDirty(false)
            setMsgKind('ok')
            setMsg('已保存。下一次检查起按新设置来。')
          } else {
            setDirty(true)
            setMsgKind('bad')
            setMsg('上一版已保存；但你刚又改了输入，新改动还没保存。')
          }
        })
      }

      if (!st && !err) return h('div', { style: S.wrap }, h('div', { style: S.dim }, '读取心跳与时间…'))
      if (!st && err) {
        return h('div', { style: S.wrap }, h('div', { style: S.card }, h('div', { style: S.bad }, '⚠ ' + err),
          h('div', { style: { marginTop: 8 } }, h('button', { style: S.btn, onClick: () => load(true) }, '重新读取'))))
      }

      const now = st.now || Date.now()
      const hb = st.heartbeat
      const ts = st.talk.state
      const c = st.talk.cfg
      const cfgNow = form || formFromState(st)
      const silenceMs = ts.lastHumanMs ? Math.max(0, now - ts.lastHumanMs) : null
      const awaiting = Boolean(ts.awaitingSince)
      const owes = Array.isArray(hb.owed) ? hb.owed : []
      const em = st.emotion || { current: [], recent: [] }

      return h('div', { style: S.wrap },
        h('div', { style: S.card },
          h('div', { style: S.h }, h('span', { style: S.dot, 'aria-hidden': true }), '心跳与时间', h('span', { style: S.dim }, '运行中 · v' + st.version + ' · 本次启动 ' + st.launch)),
          err ? h('div', { style: S.bad, role: 'alert' }, '⚠ ' + err) : null,
          h('div', { style: S.grid },
            h(Stat, { label: '心跳拍', value: String(hb.beats), sub: `下一拍 ${fmtClock(hb.nextBeatMs)}${hb.nextBeatMs ? '（' + fmtIn(hb.nextBeatMs, now) + '）' : ''}` }),
            h(Stat, { label: '用户安静了', value: silenceMs === null ? '—' : fmtDur(silenceMs), sub: ts.lastHumanMs ? `最后开口 ${fmtClock(ts.lastHumanMs)}` : '暂无可用记录' }),
            h(Stat, { label: '今天主动找用户', value: `${ts.dayCount}/${c.每天最多}`, sub: awaiting ? `等用户回 · 这一串 ${ts.burstCount}/${c.连发上限} 条` : '没欠着回复' }),
            h(Stat, { label: '下一次想说话检查', value: fmtIn(ts.nextWakeMs, now), sub: `计划 ${fmtClock(ts.nextWakeMs)}` }))),

        h('div', { style: S.card },
          h('div', { style: S.h }, '现在'),
          h('div', { style: { marginBottom: 9 } }, h('span', { style: { fontWeight: 600 } }, '心跳：'), h('span', { style: S.dim }, '只记账，不叫醒助手；下一拍 ' + fmtClock(hb.nextBeatMs))),
          hb.lastLine ? h('div', { style: { ...S.line, marginBottom: 10 } }, hb.lastLine) : h('div', { style: S.dim }, '还没有心跳行。'),
          h('div', { style: { marginBottom: 4 } },
            h('span', { style: { fontWeight: 600 } }, '用户在不在：'), h('span', null, hb.present ? '刚说过话，在' : '暂时没读到新消息'),
            '　', h('span', { style: S.dim }, `自己的东西：${Array.isArray(hb.ownToday) && hb.ownToday.length ? hb.ownToday.join('、') : '今天还空着（连着 ' + hb.idleBeats + ' 拍）'}`)),
          owes.length ? h('div', { style: { marginTop: 6 } }, h('span', { style: { fontWeight: 600 } }, '唤醒卡上欠着：'), owes.join('、')) : null,
          h('div', { style: { marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.08))' } },
            h('div', { style: { fontWeight: 600, marginBottom: 3 } }, '想说话'),
            ts.lastSaidMs
              ? h('div', null,
                h('div', { style: S.dim }, `${fmtFull(ts.lastSaidMs)} 发出 · ${awaiting ? '用户还没回' : '没在等回复'} · 这一串 ${ts.burstCount}/${ts.burstLimit} 条`),
                h('div', { style: S.quote }, ts.lastText || '（空）'))
              : h('div', { style: S.dim }, '还没有主动说话的记录。'),
            h('div', { style: { ...S.dim, marginTop: 4 } }, `上一次检查：${ts.lastWhy || '—'}${ts.lastMode ? ' · ' + ts.lastMode : ''}`),
            ts.lastSkipReason ? h('div', { style: { ...S.dim, marginTop: 3 } }, `上一次决定不说：${ts.lastSkipReason}`) : null)),

        h('div', { style: S.card },
          h('div', { style: S.h }, '心潮', h('span', { style: S.dim }, '助手自己的情感账 · 不评分，会随时间退潮')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 8px', cursor: 'pointer', flexWrap: 'wrap' } },
            h('input', { type: 'checkbox', checked: Boolean(cfgNow.emotion), onChange: (e) => upd('emotion', e.target.checked) }),
            h('span', { style: { fontWeight: 600 } }, '心潮开关'),
            h('span', { style: S.dim }, '关掉后不记新的，也不写进心跳、唤醒卡和时间块；已经记下的还留着。')),
          !Boolean(cfgNow.emotion) ? h('div', { style: { ...S.dim, marginBottom: 8 } }, '现在关着。') : null,
          Array.isArray(em.current) && em.current.length
            ? h('div', null, ...em.current.slice().reverse().map((e, i) => h('div', { key: e.id || i, style: { ...S.quote, marginBottom: 8 } },
              h('div', { style: { fontWeight: 600 } }, e.feeling),
              e.why ? h('div', { style: S.dim }, '因为：' + e.why) : null,
              e.want ? h('div', { style: S.dim }, '想：' + e.want) : null,
              h('div', { style: { ...S.dim, marginTop: 2 } }, `${e.ageText}前记下 · ${e.ebbAt ? '约 ' + e.ebbInText + '后自然退潮' : '不设期限'}`))))
            : h('div', { style: S.dim }, '水面平着，没有正在起潮的心情。'),
          Array.isArray(em.recent) && em.recent.length
            ? h('details', { style: S.details },
              h('summary', { style: S.summary }, '已经退潮的最近几笔'),
              ...em.recent.slice(0, 5).map((e, i) => h('div', { key: e.id || i, style: { ...S.line, marginTop: 6 } }, `${e.feeling}${e.ebbNote ? ' · ' + e.ebbNote : ''}`)))
            : null),

        h('div', { style: S.card },
          h('div', { style: S.h }, '想说话的规则', h('span', { style: S.dim }, '改完点保存，下一次检查就生效，不用重启')),
          h('div', { style: S.grid },
            h(Group, { text: '多久想起用户' }),
            h(Field, { label: '想念阈值（分钟）', hint: '用户安静满这么久，才叫助手起来。' }, h('input', { type: 'number', min: 1, max: 10080, value: cfgNow.miss, onChange: (e) => upd('miss', e.target.value), style: S.input })),
            h(Field, { label: '每天最多（次）', hint: '助手真正发出去才算一次。' }, h('input', { type: 'number', min: 1, max: 20, value: cfgNow.dailyMax, onChange: (e) => upd('dailyMax', e.target.value), style: S.input })),
            h(Field, { label: '刚说过话等（分钟）', hint: '用户刚说完话，这一轮先不插嘴。' }, h('input', { type: 'number', min: 0, max: 1440, value: cfgNow.waitAfterSpoke, onChange: (e) => upd('waitAfterSpoke', e.target.value), style: S.input })),
            h(Field, { label: '两次主动至少隔（分钟）', hint: '用户回了之后，下一次主动至少隔这么久。' }, h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.minGap, onChange: (e) => upd('minGap', e.target.value), style: S.input })),
            h(Group, { text: '没回时怎么追' }),
            h(Field, { label: '连发上限（条）', hint: '用户没回时一串最多几条，含第一条。' }, h('input', { type: 'number', min: 1, max: 10, value: cfgNow.burstMax, onChange: (e) => upd('burstMax', e.target.value), style: S.input })),
            h(Field, { label: '连发间隔（分钟）', hint: '上一条没回，隔这么久再叫助手看要不要追。' }, h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.burstGap, onChange: (e) => upd('burstGap', e.target.value), style: S.input })),
            h(Field, { label: '最后一条后等待（小时）', hint: '发满连发上限还没回，从最后一条起等这么久。' }, h('input', { type: 'number', min: 0.1, max: 72, step: 0.5, value: cfgNow.unrepliedHours, onChange: (e) => upd('unrepliedHours', e.target.value), style: S.input })),
            h(Field, { label: 'skip 后等待（分钟）', hint: '助手决定不说，就在这个范围里随机多睡一会儿。' },
              h('div', { style: { display: 'flex', gap: 6 } },
                h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.skipMin, placeholder: '最短', 'aria-label': 'skip 后等待最短分钟', onChange: (e) => upd('skipMin', e.target.value), style: S.input }),
                h('span', { style: { alignSelf: 'center', opacity: .5 } }, '–'),
                h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.skipMax, placeholder: '最长', 'aria-label': 'skip 后等待最长分钟', onChange: (e) => upd('skipMax', e.target.value), style: S.input }))),
            h(Group, { text: '别打扰用户的时段' }),
            h(Field, { label: '安静时段（开始 / 结束）', hint: '跨零点也行；这段时间不叫、不发。' },
              h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                h('input', { type: 'time', value: cfgNow.quietStart, 'aria-label': '安静时段开始', onChange: (e) => upd('quietStart', e.target.value), style: S.input }),
                h('span', { style: { opacity: .5 } }, '–'),
                h('input', { type: 'time', value: cfgNow.quietEnd, 'aria-label': '安静时段结束', onChange: (e) => upd('quietEnd', e.target.value), style: S.input })))),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0 2px', cursor: 'pointer' } },
            h('input', { type: 'checkbox', checked: Boolean(cfgNow.enabled), onChange: (e) => upd('enabled', e.target.checked) }),
            h('span', { style: { fontWeight: 600 } }, '想说话总开关'),
            h('span', { style: S.dim }, '关掉后只记心跳、不叫助手；时间提示照常。')),
          h('details', { style: S.details },
            h('summary', { style: S.summary }, '会话与 QQ（高级）'),
            h('div', { style: { ...S.grid, marginTop: 8 } },
              h(Field, { label: '目标会话', hint: '助手被叫起来、决定发消息时用的会话。' }, h('input', { value: cfgNow.target, onChange: (e) => upd('target', e.target.value), style: S.input })),
              h(Field, { label: '回退会话', hint: '目标会话不在或叫不醒时退回这里；可留空。' }, h('input', { value: cfgNow.fallback, onChange: (e) => upd('fallback', e.target.value), style: S.input })),
              h(Field, { label: '对方 QQ', hint: 'heartbeat_say 发到的 QQ 号。' }, h('input', { value: cfgNow.qq, onChange: (e) => upd('qq', e.target.value), style: S.input })),
              h(Field, { label: '兜底唤醒间隔（分钟）', hint: '被叫起来但没调 say/skip 时的下一拍。' },
                h('div', { style: { display: 'flex', gap: 6 } },
                  h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.wakeMin, onChange: (e) => upd('wakeMin', e.target.value), style: S.input }),
                  h('span', { style: { alignSelf: 'center', opacity: .5 } }, '–'),
                  h('input', { type: 'number', min: 1, max: 1440, value: cfgNow.wakeMax, onChange: (e) => upd('wakeMax', e.target.value), style: S.input }))))),
          h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' } },
            h('button', { style: { ...S.btn, opacity: busy ? 0.6 : 1 }, disabled: busy, onClick: save }, busy ? '保存中…' : '保存设置'),
            h('button', { style: { ...S.ghost, opacity: busy ? 0.6 : 1 }, disabled: busy, onClick: reload }, '重新读取'),
            dirty ? h('span', { style: S.dim }, '有未保存的改动') : null),
          msg ? h('div', { role: msgKind === 'bad' ? 'alert' : 'status', 'aria-live': 'polite', style: { ...S.feedback, ...(msgKind === 'bad' ? S.bad : S.ok) } }, msg) : null),

        h('div', { style: S.card },
          h('div', { style: S.h }, '时间感'),
          h('div', null, '每轮消息末尾会带上：这次对话开了多久、你真正离开了多久；不改系统提示前段。'),
          h('div', { style: { ...S.dim, marginTop: 4 } }, `时间投影：${st.timeSense.key} · 刷新间隔 ${Math.round((Number(st.timeSense.refreshIntervalMs) || 0) / 60000)} 分钟 · 时区 ${st.timeSense.timeZone || '本机时区'}`),
          h('div', { style: { ...S.dim, marginTop: 2 } }, '用户安静多久、哪些消息算真人，心跳这边用的是同一套时间投影，外加跨会话的最后一条真人消息。')),

        h('div', { style: S.card },
          h('div', { style: S.h }, '最近的心跳', h('span', { style: S.dim }, hb.log)),
          Array.isArray(st.recentBeats) && st.recentBeats.length
            ? h('div', null, ...st.recentBeats.slice().reverse().map((line, i) => h('div', { key: i, style: S.line }, line)))
            : h('div', { style: S.dim }, '还没有心跳行。')))
    }

    function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      // 挂到「设置」的导航里（settings.section），不用每次去插件页点开。
      slots.inject('settings.section', () => slots.register(
        { name: 'settings.section', id: 'dsh-tide', order: 65, label: () => '心跳与时间' },
        () => h(Root),
      ))
    }

    module.exports.apply = apply
    module.exports.inject = ['slots']
    return module.exports
  },
})
