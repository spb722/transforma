import { useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { EXDB, BODYPARTS, allExercises, equipmentOf, imgSrc } from '../lib/exercises.js'
import { exerciseUse, searchExercises } from '../lib/exercise-search.js'
import { lift3dFor } from '../lib/lifts3d.js'
import { bestWeightFor } from '../lib/history.js'
import { fmtNum } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { useSyncBadge } from '../lib/sync-badge.js'
import { Thumb } from '../components/Media.jsx'
import { exerciseDetailSheet, addToRoutineSheet, customExSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, SearchField, EmptyState, ScreenHeader, Section } from '../components/ui.jsx'

const LESSONS = EXDB.filter(lift3dFor)

export default function Library() {
  const syncLabel = useSyncBadge()
  const S = useStore(s => s.S)
  const [q, setQ] = useState('')
  const [bp, setBp] = useState('')
  const [eq, setEq] = useState('')
  const [shown, setShown] = useState(40)
  const base = useMemo(() => searchExercises(allExercises(S).filter(e => !bp || e.bp === bp), q, exerciseUse(S)), [S, q, bp])
  const eqOpts = equipmentOf(base)
  // Drop the equipment filter if the search narrowed it away, so you never hit a dead end.
  const eqOn = eqOpts.includes(eq) ? eq : ''
  const f = eqOn ? base.filter(e => e.eq === eqOn) : base

  return <div className="narrow">
    <ScreenHeader title={t('Exercises')} subtitle={t('{0} exercises with animations', EXDB.length)} syncLabel={syncLabel} />
    {/* was a one-off <svg>+<input> pair; the shared SearchField also gets a clear
        button for free, which this search bar previously had no way to trigger. */}
    <div style={{ margin: '22px 0 10px' }}>
      <SearchField placeholder={t('Search…')} value={q} onChange={e => { setQ(e.target.value); setShown(40) }} onClear={() => { setQ(''); setShown(40) }} />
    </div>
    <div className="chips" style={{ marginBottom: eqOpts.length > 1 ? 8 : 12 }}>
      <button className={'chip nocap' + (!bp ? ' on' : '')} onClick={() => { setBp(''); setEq(''); setShown(40) }}>{t('All')}</button>
      {BODYPARTS.map(b => <button key={b} className={'chip' + (bp === b ? ' on' : '')} onClick={() => { setBp(b); setEq(''); setShown(40) }}>{t(b)}</button>)}
    </div>
    {eqOpts.length > 1 && <div className="chips" style={{ marginBottom: 12 }}>
      <button className={'chip nocap' + (!eqOn ? ' on' : '')} onClick={() => { setEq(''); setShown(40) }}>{t('Any equipment')}</button>
      {eqOpts.map(x => <button key={x} className={'chip' + (eqOn === x ? ' on' : '')} onClick={() => { setEq(x); setShown(40) }}>{t(x)}</button>)}
    </div>}
    {/* The exercises that have a lesson, first: they are easy to miss among 1300. */}
    {!q.trim() && !bp && !eqOn && <Section title={t('Lessons in 3D')} className="lessons">
      {LESSONS.map(e => <button key={e.id} className="tap" onClick={() => exerciseDetailSheet(e)}><img src={imgSrc(e)} alt="" loading="lazy" decoding="async" /><span className="capitalize">{e.n}</span></button>)}
    </Section>}
    <div className="blocklist exercise-list">
      {f.slice(0, shown).map(e => {
        const best = bestWeightFor(S, e.id)
        const details = [e.tg || e.bp, e.eq].filter(Boolean).map(value => t(value)).join(' · ')
        return <div key={e.id} className="row between tap" onClick={() => exerciseDetailSheet(e)}>
          <Thumb ex={e} />
          <div className="exercise-copy"><div className="tt capitalize">{e.n}</div><div className="ss capitalize">{details} {lift3dFor(e) && <span className="tag acc">3D</span>}</div></div>
          {best > 0 && <span className="tag acc">{fmtNum(best)}</span>}
          <Button size="sm" variant="tinted" icon="plus" onClick={ev => { ev.stopPropagation(); addToRoutineSheet(e) }}>{t('Plan')}</Button>
        </div>
      })}
    </div>
    {f.length === 0 && <div className="bcell" style={{ marginTop: 2 }}><EmptyState icon="magnifier" description={t('No match')} /></div>}
    {f.length > shown && <><div style={{ height: 10 }} /><Button onClick={() => setShown(s => s + 40)}>{t('Show more')}</Button></>}
    <button className="row tap own-exercise" onClick={() => customExSheet(null, ex => exerciseDetailSheet(ex), q.trim())}>
      <span className="thumb thumb-x"><Icon name="sparkles" /></span>
      <span className="grow"><b>{t('Create your own exercise')}</b><small>{t('name + body part, no animation')}</small></span><Icon name="plus" className="chev" />
    </button>
  </div>
}
