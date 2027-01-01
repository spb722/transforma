import { afterEach, expect, it } from 'vitest'
import { unitWord } from './format.js'
import { setLang } from './i18n.js'

afterEach(() => setLang('en'))
it('gives the word beside a number the form the number asks for', async () => {
  expect([unitWord(1, 'day'), unitWord(3, 'day'), unitWord(45, 'minute')]).toEqual(['day', 'days', 'minutes'])
  await setLang('ru'); expect([2, 5].map(n => unitWord(n, 'day'))).toEqual(['дня', 'дней'])
  await setLang('zh'); expect(unitWord(12, 'week')).toBe('周')
})
