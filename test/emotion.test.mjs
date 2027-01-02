import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createTideStore } from '../lib/emotion.js'

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tide-'))
  return { store: createTideStore(path.join(dir, '心潮.json')), dir }
}

test('心潮：记一笔之后读得到，时间感/心跳能看见它', () => {
  const { store, dir } = tmpStore()
  try {
    const now = 1_800_000_000_000
    const r = store.feel({ feeling: '被戳到，有点软', why: '对方记得早上说过的话', want: '想靠近一点', linger: '半天' }, now)
    assert.equal(r.ok, true)
    assert.equal(r.entry.feeling, '被戳到，有点软')
    assert.equal(r.current.length, 1)
    const v = store.view(now + 10 * 60 * 1000)
    assert.equal(v.current[0].feeling, '被戳到，有点软')
    assert.equal(v.current[0].ebbInText, '5 小时 50 分')
    assert.match(store.prompt(now), /被戳到，有点软/)
    assert.match(store.prompt(now), /不是用户的要求/)
    assert.match(store.beatLine(now), /心潮：被戳到，有点软/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('心潮：ebb 后进入退潮记录，不再出现在当前', () => {
  const { store, dir } = tmpStore()
  try {
    const now = 1_800_000_000_000
    store.feel({ feeling: '有点委屈', why: '被凶了一句' }, now)
    const r = store.ebb({ note: '说开了，不气了' }, now + 60000)
    assert.equal(r.ok, true)
    assert.equal(r.current.length, 0)
    assert.equal(r.recent[0].feeling, '有点委屈')
    assert.equal(r.recent[0].ebbNote, '说开了，不气了')
    assert.equal(store.prompt(now + 60000), '')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('心潮：时间到了自己退潮，不设限的不会自己走', () => {
  const { store, dir } = tmpStore()
  try {
    const now = 1_800_000_000_000
    store.feel({ feeling: '轻轻的高兴', linger: '一会儿' }, now)
    store.feel({ feeling: '一直记着的事', linger: '不设限' }, now)
    const later = now + 61 * 60 * 1000
    const v = store.view(later)
    assert.equal(v.current.length, 1)
    assert.equal(v.current[0].feeling, '一直记着的事')
    assert.equal(v.recent[0].feeling, '轻轻的高兴')
    assert.match(v.recent[0].ebbNote, /时间到了/)
    assert.match(store.beatLine(later), /一直记着的事/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('心潮：空着的时候不催，也不往提示里写', () => {
  const { store, dir } = tmpStore()
  try {
    const now = 1_800_000_000_000
    assert.equal(store.prompt(now), '')
    assert.equal(store.beatLine(now), '')
    assert.equal(store.ebb({}, now).ok, false)
    assert.equal(store.feel({}, now).ok, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
