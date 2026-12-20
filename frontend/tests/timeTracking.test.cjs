const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const typescript = require('typescript')
const jsxRuntime = require('react/jsx-runtime')

function load(filename, imports) {
  const source = fs.readFileSync(path.join(__dirname, '../src/features/time-tracking', filename), 'utf8')
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: { jsx: typescript.JsxEmit.ReactJSX, module: typescript.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(name => imports[name] ?? (() => null), exports)
  return exports
}

function find(tree, predicate) {
  if (Array.isArray(tree)) return tree.map(child => find(child, predicate)).find(Boolean)
  if (tree?.props) return predicate(tree) ? tree : find(tree.props.children, predicate)
}

function harness(initial, failure) {
  const states = []
  const refs = []
  const pending = []
  const listeners = new Map()
  let stateIndex = 0
  let refIndex = 0
  let first = true
  const apiCalls = []
  const notifications = []
  const events = []
  const api = load('api.ts', {})
  const react = {
    useState(initialValue) {
      const key = stateIndex++
      if (!(key in states)) states[key] = initialValue
      return [states[key], value => { states[key] = typeof value === 'function' ? value(states[key]) : value }]
    },
    useRef(value) {
      const key = refIndex++
      refs[key] ??= { current: value }
      return refs[key]
    },
    useCallback(callback) { return callback },
    useEffect(effect) { if (first) pending.push(effect) },
  }
  const WorkTimer = load('WorkTimer.tsx', {
    react,
    'react/jsx-runtime': jsxRuntime,
    '../../components/feedback/Notifications': { useNotify: () => notification => notifications.push(notification) },
    '../../api/errors': { ApiError: class ApiError extends Error {} },
    './api': {
      ...api,
      getTimer: async () => ({ ...initial }),
      changeTimer: async (token, action, payload) => {
        apiCalls.push({ token, action, payload })
        if (failure) throw new Error('Rejected by server')
        initial = { ...initial, status: 'paused', version: initial.version + 1 }
        return initial
      },
    },
  }).default

  const savedWindow = global.window
  const savedChannel = global.BroadcastChannel
  global.window = {
    setInterval() { return 1 },
    clearInterval() {},
    dispatchEvent(event) { events.push(event.type); return true },
    addEventListener(name, callback) { listeners.set(name, callback) },
    removeEventListener() {},
  }
  global.BroadcastChannel = undefined
  const cleanup = []
  return {
    apiCalls,
    notifications,
    events,
    changedEvent: api.timeTrackingChangedEvent,
    focus() { listeners.get('focus')() },
    render() {
      stateIndex = 0; refIndex = 0
      const tree = WorkTimer({ token: 'authorized', workspaces: [] })
      if (first) pending.forEach(effect => { cleanup.push(effect()) })
      first = false
      return tree
    },
    close() {
      cleanup.forEach(clean => clean?.())
      global.window = savedWindow
      global.BroadcastChannel = savedChannel
    },
  }
}

const running = { status: 'running', session_id: 42, version: 3, working_seconds: 90, context: null }
const sweep = () => new Promise(setImmediate)
const control = tree => find(tree, node => node.type === 'button' && node.props.className?.startsWith('timer-toggle'))

test('restores a running timer and uses the server session version when pausing', async () => {
  const app = harness(running)
  try {
    assert.equal(control(app.render()).props.disabled, true)
    await sweep()
    assert.equal(control(app.render()).props['aria-label'], 'Pause work timer')
    control(app.render()).props.onClick()
    await sweep()
    assert.deepEqual(app.apiCalls, [{ token: 'authorized', action: 'pause', payload: { session_id: 42, version: 3 } }])
    assert.deepEqual(app.events, [app.changedEvent])
    assert.equal(control(app.render()).props['aria-label'], 'Resume work timer')
    app.focus()
    await sweep()
    assert.equal(control(app.render()).props['aria-label'], 'Resume work timer')
  } finally { app.close() }
})

test('a rejected pause leaves the server state running and displays an attention indicator', async () => {
  const app = harness(running, true)
  try {
    app.render()
    await sweep()
    control(app.render()).props.onClick()
    await sweep()
    const tree = app.render()
    assert.equal(control(tree).props['aria-label'], 'Pause work timer')
    assert.ok(find(tree, node => node.props['aria-label'] === 'Timer needs attention'))
    assert.equal(app.notifications[0].title, 'Unable to pause timer')
  } finally { app.close() }
})

test('requests a personal time summary with the authenticated token and local day range', async () => {
  const calls = []
  const api = load('api.ts', {
    '../../api/users': {
      request: async (...args) => { calls.push(args); return { working_seconds: 900 } },
    },
  })
  const controller = new AbortController()
  const result = await api.getTimeSummary('user-token', '2026-12-20T00:00:00.000Z', '2026-12-21T00:00:00.000Z', controller.signal)

  assert.equal(result.working_seconds, 900)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1], 'user-token')
  assert.equal(calls[0][2].signal, controller.signal)
  const requestUrl = new URL(calls[0][0], 'http://localhost')
  assert.equal(requestUrl.pathname, '/api/time-tracking/summary')
  assert.equal(requestUrl.searchParams.get('scope'), 'personal')
  assert.equal(requestUrl.searchParams.get('start'), '2026-12-20T00:00:00.000Z')
  assert.equal(requestUrl.searchParams.get('end'), '2026-12-21T00:00:00.000Z')
})

test('refreshes today’s summary when the timer reports a change', async () => {
  const requests = []
  const listeners = new Map()
  const savedWindow = global.window
  const states = []
  let stateIndex = 0
  let effects = []
  global.window = {
    addEventListener(name, callback) { listeners.set(name, callback) },
    removeEventListener(name) { listeners.delete(name) },
    dispatchEvent(event) { listeners.get(event.type)?.(); return true },
  }
  const react = {
    useState(initial) {
      const index = stateIndex++
      if (!(index in states)) states[index] = initial
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useEffect(effect) { effects.push(effect) },
  }
  try {
    const api = load('api.ts', {
      '../../api/users': {
        request: async (...args) => {
          requests.push(args)
          if (requests.length === 3) return { working_seconds: 0 }
          if (requests.length === 4) throw new Error('Summary unavailable')
          return { working_seconds: requests.length * 60 }
        },
      },
    })
    const summary = load('DashboardTimeSummary.tsx', {
      react,
      'react/jsx-runtime': jsxRuntime,
      '../../components/feedback/Notifications': { Feedback: () => null },
      './api': api,
    })
    const renderHook = () => {
      stateIndex = 0
      effects = []
      const result = summary.useTodayTimeSummary('user-token')
      return { result, effects: [...effects] }
    }
    const initial = renderHook()
    const cleanup = initial.effects.map(effect => effect()).filter(Boolean)
    assert.deepEqual(initial.result.state, { status: 'loading' })
    await sweep()
    assert.deepEqual(renderHook().result.state, { status: 'ready', workingSeconds: 60 })
    assert.equal(requests.length, 1)

    api.notifyTimeTrackingChanged()
    await sweep()
    assert.deepEqual(renderHook().result.state, { status: 'ready', workingSeconds: 120 })
    assert.equal(requests.length, 2)

    api.notifyTimeTrackingChanged()
    await sweep()
    assert.deepEqual(renderHook().result.state, { status: 'empty' })
    api.notifyTimeTrackingChanged()
    await sweep()
    assert.deepEqual(renderHook().result.state, { status: 'error', message: 'Summary unavailable' })

    cleanup.forEach(dispose => dispose())
  } finally {
    global.window = savedWindow
  }
})
