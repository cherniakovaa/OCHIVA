const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const jsxRuntime = require('react/jsx-runtime')

function harness(filename, imports) {
  const states = []
  const refs = []
  const pending = []
  const cleanups = []
  let stateIndex = 0
  let refIndex = 0
  let first = true
  const react = {
    useState(initial) {
      const key = stateIndex++
      if (!(key in states)) states[key] = initial
      return [states[key], value => { states[key] = typeof value === 'function' ? value(states[key]) : value }]
    },
    useRef(initial) {
      const key = refIndex++
      refs[key] ??= { current: initial }
      return refs[key]
    },
    useEffect(effect) { if (first) pending.push(effect) },
    useCallback(callback) { return callback },
    useId() { return 'test-id' },
  }
  const source = fs.readFileSync(path.join(__dirname, '../src', filename), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  const dependencies = { react, 'react/jsx-runtime': jsxRuntime, ...imports }
  new Function('require', 'exports', outputText)(name => dependencies[name] ?? (() => null), exports)
  return {
    render(props) {
      stateIndex = 0
      refIndex = 0
      const tree = exports.default(props)
      if (first) pending.forEach(effect => cleanups.push(effect()))
      first = false
      return tree
    },
    close() { cleanups.forEach(cleanup => cleanup?.()) },
  }
}

function findAll(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(node => findAll(node, predicate))
  if (!tree?.props) return []
  return [...(predicate(tree) ? [tree] : []), ...findAll(tree.props.children, predicate)]
}

const sweep = () => new Promise(setImmediate)
const taskPath = '/projects/1/tasks/2'
const timestamp = '2026-12-20T12:00:00Z'

test('comment feed links to the exact return and sends a new comment only once', async () => {
  const calls = []
  const viewed = []
  const ValidatedForm = () => null
  const ordinary = { id: 8, user_id: 3, author: 'Tester', body: 'Ready to test.', created_at: timestamp, kind: 'comment' }
  const returnEntry = id => ({ ...ordinary, id, kind: 'testing_return', status_history_id: id + 100 })
  let resolveSave
  const app = harness('components/TaskComments.tsx', {
    '../api/client': { api: async (target, options) => {
      calls.push({ target, options })
      if (options.method === 'POST') return new Promise(resolve => { resolveSave = resolve })
      return [returnEntry(12), returnEntry(10), ordinary]
    } },
    './feedback/ValidatedForm': { default: ValidatedForm },
    './feedback/Notifications': { useNotify: () => () => {} },
    './memberProfile': { getMemberInitials: () => 'T' },
  })
  const props = { taskPath, status: 'In Testing', onViewFeedback: id => viewed.push(id) }
  app.render(props)
  await sweep()
  const tree = app.render(props)
  const links = findAll(tree, node => node.props.children === 'View testing feedback')
  links.forEach(link => link.props.onClick())
  assert.deepEqual(viewed, [110, 112])
  assert.equal(findAll(tree, node => node.props.className === 'task-comments-day').length, 1)
  assert.equal(findAll(tree, node => node.type === 'time').length, 3)
  assert.equal(findAll(tree, node => node.props['aria-label'] === 'Send comment').length, 1)
  assert.ok(calls[0].target.includes('newest_first=true'))

  const originalFormData = global.FormData
  global.FormData = class { get() { return ' A new comment. ' } }
  try {
    const form = findAll(tree, node => node.type === ValidatedForm)[0]
    const event = { preventDefault() {}, currentTarget: { reset() {} } }
    form.props.onSubmit(event)
    form.props.onSubmit(event)
    const posts = calls.filter(call => call.options.method === 'POST')
    assert.equal(posts.length, 1)
    assert.deepEqual(JSON.parse(posts[0].options.body), { body: 'A new comment.' })
    resolveSave({ ...ordinary, id: 13, body: 'A new comment.', created_at: '2026-12-21T12:00:00Z' })
    await sweep()
    const updated = app.render(props)
    assert.equal(findAll(updated, node => node.props.children === 'A new comment.').length, 1)
    assert.equal(findAll(updated, node => node.props.className === 'task-comments-day').length, 2)
  } finally {
    global.FormData = originalFormData
  }
})

test('testing feedback shows the selected historical report instead of the latest report', async () => {
  const event = (id, reason) => ({
    id, reason, author: 'Tester', created_at: timestamp, new_status: 'Needs Fixes',
    old_status: 'In Testing', testing_session_id: null, attachment_id: null, attachment_name: null,
  })
  const app = harness('features/testing/TaskStatusHistory.tsx', {
    '../../api/client': { api: async target => target.endsWith('/status-history')
      ? [event(112, 'Latest report'), event(110, 'Earlier report')]
      : [] },
    './TestingSessions': { ResultBadge: () => null },
  })
  const props = { taskPath, status: 'In Testing', onViewFeedback() {} }
  app.render(props)
  await sweep()
  const tree = app.render({ ...props, feedbackSelection: { id: 110 } })
  assert.equal(findAll(tree, node => node.props.children === 'Earlier report').length, 1)
  assert.equal(findAll(tree, node => node.props.children === 'Latest report').length, 0)
})

test('live comments reconnect and refresh the feed after reconnecting', () => {
  const old = { WebSocket: global.WebSocket, window: global.window, localStorage: global.localStorage }
  const sockets = []
  const timers = new Map()
  let nextTimer = 0
  let app
  global.localStorage = { getItem: () => 'test-session' }
  global.window = {
    setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer },
    clearTimeout(id) { timers.delete(id) },
  }
  global.WebSocket = class {
    constructor(url) { this.url = url; sockets.push(this) }
    send(data) { this.sent = data }
    close() { this.closed = true }
  }
  function runTimer() {
    const [id, callback] = timers.entries().next().value
    timers.delete(id)
    callback()
  }
  try {
    app = harness('components/useTaskCommentActivity.ts', {
      '../api/client': { apiWebSocketUrl: path => 'ws://example.test/api' + path },
    })
    assert.equal(app.render(taskPath), 0)
    assert.equal(sockets[0].url, 'ws://example.test/api' + taskPath + '/comments/live')
    sockets[0].onopen()
    assert.equal(sockets[0].sent, 'test-session')
    sockets[0].onmessage({ data: 'ready' })
    sockets[0].onmessage({ data: 'comments_changed' })
    assert.equal(timers.size, 1)
    runTimer()
    assert.equal(app.render(taskPath), 1)
    sockets[0].onclose({ code: 1006 })
    runTimer()
    assert.equal(sockets.length, 2)
    sockets[1].onmessage({ data: 'ready' })
    runTimer()
    assert.equal(app.render(taskPath), 2)
    sockets[1].onclose({ code: 1008 })
    assert.equal(timers.size, 0)
  } finally {
    app?.close()
    Object.assign(global, old)
  }
  assert.equal(sockets[1].closed, true)
})
