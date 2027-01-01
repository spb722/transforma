import { expect, it } from 'vitest'
import { opensWith, RINGS } from './opening.js'

it('the opening plays once, on the way to Home, and never in front of a workout or with reduced motion', () => {
  const plays = more => opensWith({ hash: '', seen: false, training: false, reduced: false, ...more })
  expect(['', '#', '#/', '#/home'].map(hash => plays({ hash }))).toEqual([true, true, true, true])
  expect(['#/join/abc', '#/plan', '#/admin', '#/homes'].map(hash => plays({ hash }))).toEqual([false, false, false, false])
  expect([plays({ seen: true }), plays({ training: true }), plays({ reduced: true })]).toEqual([false, false, false])
})

it('every piece of the plate comes once and is there before the plate lights up', () => {
  for (const { order, start, apart } of RINGS) {
    expect([...order].sort()).toEqual(order.map((_, i) => i))
    expect(start + (order.length - 1) * apart + 270).toBeLessThanOrEqual(1510)
  }
})
