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
    addEventListener(name, callback) { listeners.set(name, callback) },
    removeEventListener() {},
  }
  global.BroadcastChannel = undefined
  const cleanup = []
  return {
    apiCalls,
    notifications,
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
