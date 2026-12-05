const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const typescript = require('typescript')

function compile(relativePath, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', relativePath), 'utf8')
  const { outputText } = typescript.transpileModule(source, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(name => imports[name], exports)
  return exports
}

const api = compile('api/errors.ts')

test('maps FastAPI body errors to named fields without exposing technical details', async () => {
  const error = await api.readApiError(new Response(JSON.stringify({
    detail: [
      { loc: ['body', 'context', 'workspace_id'], msg: 'Value error, Choose a Workspace.' },
      { loc: ['body', 'entries', 0, 'description'], msg: 'Traceback from SQLAlchemy' },
    ],
  }), { status: 422 }))

  assert.ok(error instanceof api.ApiError)
  assert.deepEqual(error.fields, [
    { field: 'workspace_id', message: 'Choose a Workspace.' },
    { field: 'description', message: 'Check this value and try again.' },
  ])
})

test('hides server details and preserves the expired-session status', async () => {
  const failed = await api.readApiError(new Response('postgresql://real-user:password@example.com', { status: 500 }))
  assert.doesNotMatch(failed.message, /postgresql|password/)
  const unauthenticated = await api.readApiError(new Response(null, { status: 401 }))
  assert.equal(unauthenticated.status, 401)
  assert.match(unauthenticated.message, /sign in/)
})
