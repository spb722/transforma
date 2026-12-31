import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.mock('../store/useStore.js', () => ({ useStore: { getState: () => ({ user: { id: 'a' } }) } }))
const { bindPage } = await import('./request.js')
bindPage({ whose: () => ({ id: 'a' }), lost: () => {} })
const { enablePush } = await import('./push.js')
const { LANGS, setLang } = await import('./i18n.js')

let held, answer
const reply = (status, body) => new Response(JSON.stringify(body), { status })
beforeEach(() => {
  held = null
  const pushManager = { getSubscription: async () => held, subscribe: async () => (held = { toJSON: () => ({ endpoint: 'x' }), unsubscribe: async () => { held = null; return true } }) }
  vi.stubGlobal('navigator', { userAgent: '', serviceWorker: { ready: Promise.resolve({ pushManager }) } })
  vi.stubGlobal('window', { PushManager: 1, Notification: 1 })
  vi.stubGlobal('Notification', { requestPermission: async () => 'granted' })
  vi.stubGlobal('fetch', async path => (path === '/api/push/public-key' ? reply(200, { key: 'AAAA' }) : reply(...answer)))
})
afterEach(async () => { await setLang('en'); vi.unstubAllGlobals() })

it('says that this browser is not supported when the server refuses its push service, and leaves alerts off', async () => {
  answer = [422, { error: 'push service not supported', code: 'PUSH_SERVICE_NOT_SUPPORTED' }]
  await expect(enablePush()).rejects.toThrow('Notifications from this app are not supported in this browser.')
  expect(held).toBe(null)
  const texts = new Set()
  for (const lang of Object.keys(LANGS)) { await setLang(lang); texts.add(await enablePush().catch(e => e.message)) }
  expect(texts.size).toBe(12)
}, 30_000)   // loads all languages, which takes its time on a busy computer

it('keeps the subscription when the server takes it', async () => {
  answer = [200, { ok: true }]
  await enablePush()
  expect(held).not.toBe(null)
})

it('passes any other failure on as it is', async () => {
  answer = [500, { error: 'not saved' }]
  await expect(enablePush()).rejects.toThrow('not saved')
})
