const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const typescript = require('typescript')

function loadWorkApi(request) {
  const source = fs.readFileSync(path.join(__dirname, '../src/api/work.ts'), 'utf8')
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(name => name === './users' ? { request } : {}, exports)
  return exports
}

test('requests PM Work time summary for the requested workspace and period', async () => {
  const calls = []
  const response = { tasks: [{ project_manager_id: 7, personal_task_id: 13, tracked_seconds: 3661 }] }
  const api = loadWorkApi(async (...args) => { calls.push(args); return response })
  const controller = new AbortController()

  const result = await api.getPMWorkTimeSummary(
    21, 'session-token', '2026-12-20T00:00:00.000Z', '2026-12-21T00:00:00.000Z', controller.signal,
  )

  assert.equal(result, response)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1], 'session-token')
  assert.equal(calls[0][2].signal, controller.signal)
  const url = new URL(calls[0][0], 'http://localhost')
  assert.equal(url.pathname, '/api/workspaces/21/pm-work/time-summary')
  assert.equal(url.searchParams.get('start'), '2026-12-20T00:00:00.000Z')
  assert.equal(url.searchParams.get('end'), '2026-12-21T00:00:00.000Z')
})

test('time summary keys distinguish both project manager and personal task IDs', () => {
  const api = loadWorkApi(async () => ({ tasks: [] }))

  assert.notEqual(api.pmWorkTimeKey(7, 13), api.pmWorkTimeKey(8, 13))
  assert.notEqual(api.pmWorkTimeKey(7, 13), api.pmWorkTimeKey(7, 14))
  assert.equal(api.pmWorkTimeKey(7, 13), '7:13')
})
