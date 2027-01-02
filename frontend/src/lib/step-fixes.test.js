import { expect, it } from 'vitest'
import { EXDB } from './exercises-data.js'
import { INSTR_LANGS } from './i18n.js'
import { fixSteps } from './step-fixes.js'

const packs = import.meta.glob('../instr/*.js')

it.each(INSTR_LANGS)('the steps in %s have no empty sentence, keep the corrections, and none is missing', async lang => {
  const pack = lang === 'en' ? Object.fromEntries(EXDB.map(e => [e.id, e.st])) : (await packs[`../instr/${lang}.js`]()).default
  const wrong = EXDB.filter(({ id }) => !pack[id]?.length || fixSteps(lang, id, pack[id]).join('\n') !== pack[id].join('\n'))
  expect(wrong.map(e => e.id)).toEqual([])
})

it('takes out the sentence that says nothing and keeps the one that says to switch sides', () => {
  expect(fixSteps('en', '0001', ['Sit up.', 'Repeat for the desired number of repetitions.'])).toEqual(['Sit up.'])
  const sides = ['Repeat for the desired number of repetitions, then switch sides.']
  expect(fixSteps('en', '0002', sides)).toEqual(sides)
})
