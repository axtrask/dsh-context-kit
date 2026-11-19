import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const times = readFileSync(new URL('./../src/times.mjs', import.meta.url), 'utf8')
const instrumented = times +
  '\nexport { syncExecution, kidResize, chipped, cellRects, morphRuns, motionAllowed, morphCooldownActive, note, startBirth, readMotionConfig, MOTION, MOTION_DEFAULTS };\n'
const internals = await import('data:text/javascript;base64,' + Buffer.from(instrumented).toString('base64'))

const RESTING = { marginTop: '16px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' }

function chatWindow(extra) {
  return Object.assign({
    clearTimeout() {},
    setTimeout() { return 1 },
    requestAnimationFrame() { return 2 },
    cancelAnimationFrame() {},
    matchMedia() { return { matches: false } },
    getComputedStyle() { return RESTING },
  }, extra)
}

function keyedCell(key, height) {
  const attrs = new Map([
    ['data-chat-flow-kind', 'tool-call'],
    ['data-chat-flow-key', key],
  ])
  return {
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    attrs: attrs,
    style: { removeProperty() {} },
    get offsetHeight() { return height },
    getBoundingClientRect() { return { width: 229, height: height, top: 0, left: 0, bottom: height } },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null },
    setAttribute(name, value) { attrs.set(name, String(value)) },
    removeAttribute(name) { attrs.delete(name) },
    closest() { return null },
    addEventListener() {},
    removeEventListener() {},
    animate() { return { cancel() {} } },
    querySelector(selector) {
      if (selector === '[data-disclosure-row]') return { getAttribute() { return 'false' } }
      if (selector === '[class*="markdown"]') return null
      if (selector === '[data-state="running"]') return null
      if (selector.indexOf('[data-state="ok"]') >= 0) return {}
      return null
    },
  }
}

function runningCell(key) {
  const attrs = new Map([
    ['data-chat-flow-kind', 'tool-call'],
    ['data-chat-flow-key', key],
  ])
  return {
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    attrs: attrs,
    style: { removeProperty() {} },
    getBoundingClientRect() { return { width: 688, height: 54, top: 0, left: 0, bottom: 54 } },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null },
    setAttribute(name, value) { attrs.set(name, String(value)) },
    removeAttribute(name) { attrs.delete(name) },
    querySelector(selector) {
      if (selector === '[data-disclosure-row]') return { getAttribute() { return 'false' } }
      if (selector === '[class*="markdown"]') return null
      if (selector === '[data-state="running"]') return {}
      return null
    },
  }
}

function withWindow(run) {
  const previousWindow = globalThis.window
  globalThis.window = chatWindow()
  try {
    run()
  } finally {
    internals.cellRects.clear()
    internals.morphRuns.clear()
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
}

test('a streaming batch re-reads only the cells it touched', () => {
  withWindow(() => {
    const a = runningCell('call:a')
    const b = runningCell('call:b')
    const flow = { children: [a, b] }
    internals.syncExecution(flow, false, [a])
    assert.equal(a.attrs.get('data-dsu-exec'), 'current')
    assert.equal(b.attrs.has('data-dsu-exec'), false, 'an untouched sibling is not rescanned')
    internals.syncExecution(flow, false)
    assert.equal(b.attrs.get('data-dsu-exec'), 'current', 'the whole-flow pass still covers every cell')
  })
})

test('the motion preference is queried once per platform hook', () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const listeners = []
  let calls = 0
  globalThis.window = {
    matchMedia() {
      calls += 1
      return {
        matches: false,
        addEventListener(name, fn) { listeners.push(fn) },
      }
    },
  }
  globalThis.document = { documentElement: { hasAttribute() { return false } } }
  try {
    assert.equal(internals.motionAllowed(), true)
    assert.equal(internals.motionAllowed(), true)
    assert.equal(calls, 1, 'the MediaQueryList is reused instead of rebuilt per cell')
    listeners[0]({ matches: true })
    assert.equal(internals.motionAllowed(), false, 'the change event keeps the cached answer live')
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
})

test('a resize caused by our own morph cannot restart the same transition', () => {
  withWindow(() => {
    const cell = keyedCell('call:fold', 24)
    internals.cellRects.set('call:fold', { h: 120, m: 10, chip: true, x: 0, y: 0 })
    assert.equal(internals.morphCooldownActive('call:fold'), false, 'the first request is allowed')
    internals.kidResize([{ target: cell }])
    assert.equal(cell.attrs.has('data-dsu-morph'), false, 'the cooldown keeps the geometry off the animation lane')
    assert.equal(internals.cellRects.get('call:fold').h, 24, 'the new rest height is remembered instead')

    const fresh = keyedCell('call:fresh', 24)
    internals.cellRects.set('call:fresh', { h: 120, m: 10, chip: true, x: 0, y: 0 })
    internals.kidResize([{ target: fresh }])
    assert.equal(fresh.attrs.get('data-dsu-morph'), 'fold', 'a first fold still animates')
    assert.equal(internals.morphRuns.size, 1)
  })
})

test('the concurrent cap stops a burst from opening unbounded transitions', () => {
  withWindow(() => {
    for (let i = 0; i < 12; i++) internals.morphRuns.set('busy:' + i, { cell: keyedCell('busy:' + i, 1), timer: 0, token: i, onEnd: null, frame: 0 })
    const cell = runningCell('call:capped')
    cell.getAttribute = name => (name === 'data-dsu-exec' ? 'current' : cell.attrs.get(name) || null)
    internals.kidResize([{ target: cell }])
    assert.equal(cell.attrs.has('data-dsu-morph'), false, 'no birth is staged past the cap')
    assert.equal(internals.cellRects.get('call:capped').h, 54, 'the cell still records its rest geometry')
  })
})

test('diagnostic attributes stay off unless a debugger opts in', () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const rootAttrs = new Map()
  globalThis.document = {
    documentElement: {
      setAttribute(name, value) { rootAttrs.set(name, String(value)) },
    },
  }
  globalThis.window = {}
  try {
    internals.note('data-dsu-diag', 'tick:1')
    assert.equal(rootAttrs.size, 0, 'no <html> attribute is written by default')
    globalThis.window = { __DSU_DIAG: true }
    internals.note('data-dsu-diag', 'tick:2')
    assert.equal(rootAttrs.get('data-dsu-diag'), 'tick:2')
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
})

test('motion tunables come from the host config and are clamped', () => {
  const previousWindow = globalThis.window
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const setStorage = value => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true })
  try {
    globalThis.window = { __CDSH_CONFIG__: { motion: { morphCooldownMs: 900, morphMaxConcurrent: 0, syncMs: 5, largeFlowCells: 40 } } }
    const host = internals.readMotionConfig()
    assert.equal(host.morphCooldownMs, 900, 'a host row value is honoured')
    assert.equal(host.morphMaxConcurrent, 1, 'a cap below one is clamped up')
    assert.equal(host.syncMs, 16, 'a sub-frame interval is clamped up')
    assert.equal(host.largeFlowCells, 40)

    setStorage({ getItem: () => JSON.stringify({ enabled: false, diagnostics: true }) })
    const local = internals.readMotionConfig()
    assert.equal(local.enabled, false, 'the browser override reaches the master switch')
    assert.equal(local.diagnostics, true)
    assert.equal(local.morphCooldownMs, 900, 'unrelated host values survive the local override')

    setStorage({ getItem: () => '{not json' })
    assert.equal(internals.readMotionConfig().morphCooldownMs, 900, 'a broken local override is ignored')

    globalThis.window = {}
    setStorage(undefined)
    assert.deepEqual(internals.readMotionConfig(), internals.MOTION_DEFAULTS, 'no config leaves the shipped defaults')
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage
    else Object.defineProperty(globalThis, 'localStorage', previousStorage)
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})

test('the master switch turns the geometry layer off without removing the plugin', () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  globalThis.window = { matchMedia() { return { matches: false } } }
  globalThis.document = { documentElement: { hasAttribute() { return false } } }
  try {
    assert.equal(internals.motionAllowed(), true)
    internals.MOTION.enabled = false
    assert.equal(internals.motionAllowed(), false, 'disabled means no animation lane at all')
  } finally {
    internals.MOTION.enabled = true
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
})
