// The opening: it plays once, waits for the app, lands on Home's plate, and stands in nobody's way.
import { asGuest, BASE, launch, ok, seedGuest } from './lib.mjs'
const browser = await launch()
const plan = { unit: 'kg', routines: [{ id: 'r1', name: 'Full body', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60, mode: 'reps' }] }], week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(day => [day, 'r1'])) }
const open = async (options, state) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options }), page = await context.newPage(), wrong = []
  page.on('pageerror', e => wrong.push(e.message))
  if (state) { await page.goto(BASE + '/#/start'); await asGuest(page); await seedGuest(page, state); await page.evaluate(() => sessionStorage.clear()) }
  return { page, wrong, context }
}
const there = page => page.locator('#opening').count()
const gone = (page, timeout = 6000) => page.locator('#opening').waitFor({ state: 'detached', timeout }).then(() => true, () => false)

{ // somebody with a plan: it plays, and the plate is on Home afterwards
  const { page, wrong } = await open({}, plan)
  await page.goto(BASE + '/'); await page.waitForSelector('.opening-panel', { state: 'attached' }); const t = Date.now()
  ok('it plays', await page.locator('.opening-panel').count() === 14)
  ok('it goes by itself', await gone(page)); const took = Date.now() - t
  ok('in about two seconds', took > 1700 && took < 4000, took + ' ms')
  ok('Home and its plate are there', await page.locator('.home .plate').evaluate(el => getComputedStyle(el).visibility) === 'visible')
  await page.route('**/main*', route => new Promise(go => setTimeout(go, 800)).then(() => route.continue()))
  await page.reload({ waitUntil: 'commit' }); await page.waitForSelector('#root', { state: 'attached' })
  ok('a reload does not even show its first picture', await there(page) === 0)
  await page.waitForSelector('.home')
  ok('not again after a reload', await there(page) === 0)
  ok('nothing went wrong', !wrong.length, wrong.join())
}
{ // a tap ends it
  const { page } = await open({}, plan)
  await page.goto(BASE + '/'); await page.waitForSelector('.opening-panel', { state: 'attached' }); const t = Date.now()
  await page.mouse.click(200, 700); await gone(page)
  ok('a tap ends it', Date.now() - t < 1500, Date.now() - t + ' ms'); ok('and presses nothing behind it', await page.locator('.home').count() === 1)
}
{ // somebody new lands on the welcome page
  const { page, wrong } = await open({})
  await page.goto(BASE + '/'); await gone(page)
  ok('the welcome page follows', await page.getByRole('button', { name: 'Get started' }).isVisible()); ok('nothing went wrong', !wrong.length, wrong.join())
}
{ // a slow server: it waits, and a picture that never comes does not keep anybody out
  const { page } = await open({})
  await page.route('**/api/config', async route => { await new Promise(go => setTimeout(go, 3500)); await route.continue() })
  await page.goto(BASE + '/', { waitUntil: 'commit' }); await page.waitForTimeout(3000)
  ok('it waits for the app', await there(page) === 1); ok('and goes when it is there', await gone(page))
  const two = await open({}, plan)
  await two.page.route('**/front*.webp', route => route.abort())
  await two.page.goto(BASE + '/'); ok('no picture, no opening, but the app', await gone(two.page, 3000) && await two.page.locator('.home').count() === 1)
}
{ // the plate flies to Home whatever the day is
  const day = new Date().getDay(), lift = { id: 'w', d: new Date().toLocaleDateString('sv'), start: Date.now() - 36e5, end: Date.now() - 18e5, routineId: 'r1', name: 'Full body', entries: [{ id: '0025', target: { sets: 3, reps: 8, mode: 'reps' }, sets: [1, 2, 3].map(() => ({ w: 60, r: 8, done: true })) }] }
  for (const [name, state, lit] of [['a workout', plan, 0], ['a rest day', { ...plan, week: Object.fromEntries(Object.entries(plan.week).filter(([d]) => +d !== day)) }, 0], ['a workout that is done', { ...plan, workouts: [lift] }, 3]]) for (const width of [390, 320]) {
    const { page, wrong } = await open({ viewport: { width, height: 844 } }, state)
    await page.addInitScript(() => new MutationObserver(() => { if (document.querySelector('.opening-ground')) window.flew = true }).observe(document, { childList: true, subtree: true }))
    await page.goto('about:blank'); await page.goto(BASE + '/'); await page.waitForSelector('.opening-panel', { state: 'attached' }); await gone(page)
    ok(`${name}, ${width} px: the plate lands on Home`, await page.evaluate(() => window.flew) === true && await page.locator('.home .plate').evaluate(el => getComputedStyle(el).visibility) === 'visible')
    ok('with its sets', await page.locator('.home .plate circle.lit').count() === lit); ok('nothing went wrong', !wrong.length, wrong.join())
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-${name.replaceAll(' ', '-')}-${width}.png` })
  }
}
for (const [name, options, path] of [['a link', {}, '/#/stats'], ['reduced motion', { reducedMotion: 'reduce' }, '/']]) {
  const { page } = await open(options, plan)
  await page.goto('about:blank'); await page.goto(BASE + path); await page.waitForSelector('#app h1')
  ok(name + ': no opening', await there(page) === 0)
}
await browser.close()
