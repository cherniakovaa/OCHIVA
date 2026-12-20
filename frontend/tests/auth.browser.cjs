const assert = require('node:assert/strict')
const { before, after, test } = require('node:test')
const { chromium } = require('playwright')

// Use a Playwright Chromium install, or set OCHIVA_TEST_BROWSER_CHANNEL=chrome for system Chrome.
let vite
let browser
let origin

before(async () => {
  const { createServer } = await import('vite')
  vite = await createServer({
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('') },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  await vite.listen()
  origin = `http://127.0.0.1:${vite.httpServer.address().port}`
  browser = await chromium.launch({ channel: process.env.OCHIVA_TEST_BROWSER_CHANNEL })
})

after(async () => {
  await browser?.close()
  await vite?.close()
})

const invitedEmail = 'invited@example.com'
const invitation = {
  workspace_id: 42, workspace_name: 'Invited Workspace', email: invitedEmail,
  role: 'PM', qualification: null, status: 'Pending', expires_at: '2099-01-01',
}
const oldUser = {
  id: 1, username: 'admin', first_name: 'Workspace', last_name: 'Admin',
  email: 'admin@example.com', onboarding_required: false, onboarding_completed: true,
}
const invitedUser = { ...oldUser, id: 2, username: 'invited', first_name: 'Invited', email: invitedEmail }
const pendingUser = { ...invitedUser, onboarding_required: true, onboarding_completed: false }

function membership(id, name, role = 'Admin') {
  return { workspace: { id, name, project_creation_policy: 'default' }, role, qualification: null }
}

function deferred() {
  let resolve
  const promise = new Promise((complete) => { resolve = complete })
  return { promise, resolve }
}

async function openPage(t, options = {}) {
  const page = await browser.newPage()
  page.on('pageerror', (error) => t.diagnostic(error.message))
  t.after(() => page.close())
  const calls = []
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const token = request.headers().authorization?.replace('Bearer ', '')
    const method = request.method()
    const json = method === 'POST' || method === 'PUT' ? request.postDataJSON() : undefined
    calls.push({ path, token, method, json })

    switch (path) {
      case '/api/invitations/invite-token':
        await options.validation?.promise
        return route.fulfill({ json: { ...invitation, account_exists: options.existing ?? true } })
      case '/api/invitations/invite-token/accept':
        assert.ok(token === 'invited-token' || token === 'verified-token')
        return route.fulfill({ json: { message: 'Invitation accepted' } })
      case '/api/auth/login':
        assert.equal(json.identifier, invitedEmail)
        return route.fulfill({ json: { access_token: 'invited-token' } })
      case '/api/auth/register-with-invitation':
        assert.equal(json.token, 'invite-token')
        assert.equal(json.email, invitedEmail)
        return route.fulfill({ json: { email: invitedEmail, email_sent: true, resend_after_seconds: 60 } })
      case '/api/auth/verify-email-code':
        assert.deepEqual(json, { email: invitedEmail, code: '123456' })
        return route.fulfill({ json: { access_token: 'verified-token' } })
      case '/api/users/me':
        await options.initialSession?.promise
        if (token === 'old-token') return route.fulfill({ json: oldUser })
        if (token === 'invited-token') return route.fulfill({ json: invitedUser })
        if (token === 'verified-token') return route.fulfill({ json: pendingUser })
        return route.fulfill({ status: 401, json: { detail: 'Expired token' } })
      case '/api/users/me/workspaces':
        return route.fulfill({ json: token === 'old-token'
          ? [membership(10, 'Old Workspace'), membership(20, 'Saved Workspace')]
          : [membership(30, 'Personal Workspace'), membership(42, 'Invited Workspace', 'PM')] })
      case '/api/users/me/onboarding':
        return route.fulfill({ json: {
          ...pendingUser, onboarding_completed: Boolean(json?.complete),
          purposes: [], workspace: { id: 30, name: 'Personal Workspace' },
        } })
      case '/api/me/testing-context':
        return route.fulfill({ json: { can_use_testing_hub: false, projects: [] } })
      default:
        return route.fulfill({ json: [] })
    }
  })
  return { page, calls }
}

async function checkForm(page, pathname, emailTestId) {
  await page.waitForURL(`${origin}${pathname}?invitationToken=invite-token`)
  const email = page.getByTestId(emailTestId)
  await email.waitFor()
  assert.equal(await email.inputValue(), invitedEmail)
  assert.equal(await email.isEditable(), false)
}

async function seedSession(page, token = 'old-token') {
  await page.goto(origin)
  await page.evaluate((accessToken) => {
    localStorage.setItem('access_token', accessToken)
    localStorage.setItem('ochiva_active_workspace', 'Old Workspace')
    localStorage.setItem('ochiva_workspaces', '[{"id":10,"name":"Old Workspace"}]')
    localStorage.setItem('ochiva_active_workspace_id_1', '20')
  }, token)
}

test('a first visit waits for validation, opens Registration for a new invitee, and survives refresh', async (t) => {
  const validation = deferred()
  const { page } = await openPage(t, { existing: false, validation })
  t.after(() => validation.resolve())
  await page.goto(`${origin}/invite/invite-token`)
  await page.getByRole('status').filter({ hasText: 'Checking invitation' }).waitFor()
  assert.equal(await page.getByTestId('login-email').count(), 0)
  assert.equal(await page.getByTestId('register-email').count(), 0)
  validation.resolve()
  await checkForm(page, '/register', 'register-email')
  await page.reload()
  await checkForm(page, '/register', 'register-email')
})

test('an existing invitee opens Login and both form links retain the token and locked email', async (t) => {
  const { page, calls } = await openPage(t)
  await page.goto(`${origin}/invite/invite-token`)
  await checkForm(page, '/login', 'login-email')
  await page.getByTestId('login-register-link').click()
  await checkForm(page, '/register', 'register-email')
  await page.getByTestId('register-login-link').click()
  await checkForm(page, '/login', 'login-email')
  await page.getByTestId('login-password').fill('ValidPassword1!')
  await page.getByTestId('login-submit').click()
  await page.waitForURL(`${origin}/dashboard`)
  await page.locator('.workspace-picker-name').filter({ hasText: 'Invited Workspace' }).waitFor()
  assert.equal(calls.filter(({ path }) => path.endsWith('/accept')).length, 1)
})

test('invitation registration keeps the token through verification and enters onboarding', async (t) => {
  const { page } = await openPage(t, { existing: false })
  await page.goto(`${origin}/invite/invite-token`)
  await checkForm(page, '/register', 'register-email')
  await page.getByLabel('First name').fill('New')
  await page.getByLabel('Last name').fill('Invitee')
  await page.getByLabel('Username').fill('new-invitee')
  await page.getByTestId('register-password').fill('ValidPassword1!')
  await page.getByTestId('register-submit').click()
  await page.waitForURL(/\/verify-email\?.*invitationToken=invite-token/)
  await page.getByText(invitedEmail, { exact: true }).waitFor()
  await page.getByLabel('Six-digit verification code').fill('123456')
  await page.getByRole('button', { name: 'Verify Email' }).click()
  await page.waitForURL(`${origin}/onboarding`)
  assert.equal(await page.evaluate(() => history.state.usr.workspaceId), 42)
  for (const action of ['Next', 'Skip', 'Skip', 'Skip', 'Skip', 'Skip', 'Next', 'Skip', 'Finish']) {
    await page.getByRole('button', { name: action, exact: true }).click()
  }
  await page.waitForURL(`${origin}/dashboard`)
  await page.locator('.workspace-picker-name').filter({ hasText: 'Invited Workspace' }).waitFor()
})

test('a different signed-in account must switch before the invitation can be accepted', async (t) => {
  const initialSession = deferred()
  const { page, calls } = await openPage(t, { initialSession })
  t.after(() => initialSession.resolve())
  await seedSession(page)
  await page.goto(`${origin}/invite/invite-token`)
  await page.getByRole('status').filter({ hasText: 'Checking invitation' }).waitFor()
  assert.equal(await page.getByTestId('login-email').count(), 0)
  initialSession.resolve()
  await page.getByText(`Switch to ${invitedEmail} to accept this invitation.`).waitFor()
  assert.equal(calls.some(({ path }) => path.endsWith('/accept')), false)
  await page.getByRole('button', { name: 'Switch account' }).click()
  await checkForm(page, '/login', 'login-email')
  assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), null)
  assert.equal(calls.some(({ path }) => path.endsWith('/accept')), false)
})

test('the signed-in invitee can still accept directly from the invitation link', async (t) => {
  const { page, calls } = await openPage(t)
  await seedSession(page, 'invited-token')
  await page.goto(`${origin}/invite/invite-token`)
  await page.getByText('Invitation accepted. You are now a member of this Workspace.').waitFor()
  const acceptance = calls.filter(({ path }) => path.endsWith('/accept'))
  assert.equal(acceptance.length, 1)
  assert.equal(acceptance[0].token, 'invited-token')
  await page.getByRole('link', { name: 'Go to OCHIVA' }).click()
  await page.waitForURL(`${origin}/dashboard`)
  await page.locator('.workspace-picker-name').filter({ hasText: 'Invited Workspace' }).waitFor()
})

test('Switch Account on Users opens Login once and Back or Refresh cannot restore the account', async (t) => {
  const initialSession = deferred()
  const { page, calls } = await openPage(t, { initialSession })
  t.after(() => initialSession.resolve())
  await seedSession(page)
  await page.goto(`${origin}/dashboard`)
  await page.getByRole('status').filter({ hasText: 'Checking your account' }).waitFor()
  assert.equal(await page.locator('.admin-topbar').count(), 0)
  initialSession.resolve()
  await page.locator('.workspace-picker-name').filter({ hasText: 'Saved Workspace' }).waitFor()
  const dashboardEntry = await page.evaluate(() => history.state.idx)
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await page.waitForURL(`${origin}/users`)

  await page.evaluate(() => {
    window.authRedirects = { emptyWorkspace: false, visited: [], popped: [] }
    const replace = history.replaceState.bind(history)
    history.replaceState = (...args) => {
      window.authRedirects.visited.push(args[2])
      return replace(...args)
    }
    window.addEventListener('popstate', (event) => window.authRedirects.popped.push(event.state?.idx), true)
    new MutationObserver(() => {
      if (document.querySelector('.workspace-picker-name')?.textContent === '') {
        window.authRedirects.emptyWorkspace = true
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true })
  })

  await page.getByRole('button', { name: 'Profile options' }).click()
  await page.getByRole('menuitem', { name: 'Switch Account' }).click()
  await page.waitForURL(`${origin}/login`)
  await page.getByTestId('login-email').waitFor()
  const state = await page.evaluate(() => ({
    ...window.authRedirects,
    token: localStorage.getItem('access_token'),
    workspaces: localStorage.getItem('ochiva_workspaces'),
    preference: localStorage.getItem('ochiva_active_workspace_id_1'),
  }))
  assert.deepEqual(state, {
    emptyWorkspace: false, visited: ['/login'], popped: [], token: null, workspaces: null, preference: '20',
  })

  const previousCalls = calls.length
  await page.evaluate(() => history.back())
  await page.waitForFunction(() => window.authRedirects.popped.length > 0)
  assert.deepEqual(await page.evaluate(() => window.authRedirects.popped), [dashboardEntry])
  await page.waitForURL(`${origin}/login`)
  await page.getByTestId('login-email').waitFor()
  await page.reload()
  await page.getByTestId('login-email').waitFor()
  assert.equal(await page.locator('.admin-topbar').count(), 0)
  assert.equal(calls.slice(previousCalls).some(({ path }) => path === '/api/users/me'), false)
})

test('a protected refresh with an expired session clears the token before rendering the app', async (t) => {
  const { page } = await openPage(t)
  await seedSession(page, 'expired-token')
  await page.goto(`${origin}/projects`)
  await page.waitForURL(`${origin}/login`)
  assert.equal(await page.locator('.admin-topbar').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), null)
})
