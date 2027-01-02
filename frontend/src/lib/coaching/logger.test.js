import { describe,it,expect } from 'vitest'; import { assignedWorkoutFromSnapshot, changedTarget, resultPayload } from './logger.js';
describe('assigned logger adapter',()=>{it('keeps targets separate from actual values and retains skipped exercises',()=>{const snap={unit:'lb',exercises:[{entryId:'entry-a',exerciseId:'a',name:'A',restSec:45,notes:'Controlled',sets:[{weight:10,reps:8}]},{entryId:'entry-b',exerciseId:'b',name:'B',sets:[{weight:20,reps:5}]}]};const active=assignedWorkoutFromSnapshot('s1',snap);active.entries[0].sets[0]={w:12,r:7,done:true};const out=resultPayload(active,'2026-09-07T00:00:00Z');expect(out.actualWorkout.entries[0].sets[0].w).toBe(12);expect(active.assignedPrescription.exercises[0].sets[0].weight).toBe(10);expect(active.assignedPrescription.exercises).toHaveLength(2);expect(active.entries[0]).toMatchObject({id:'a',entryId:'entry-a',target:{restSec:45,notes:'Controlled'}});expect(active.unit).toBe('lb')})});
describe('the target of a set',()=>{
 const of=(mode,set,change={})=>{const exercise={entryId:'e',exerciseId:'e',name:'E',mode,sets:[set]},[entry]=assignedWorkoutFromSnapshot('s',{unit:'kg',exercises:[exercise]}).entries;return changedTarget(entry.target,entry.target.sets[0],{...entry.sets[0],...change},'kg')}
 it('is said only while the row says something else',()=>{
  for(const [mode,set,change,said] of [['reps',{weight:40,reps:8},{w:42.5},'40 kg × 8 reps'],['reps',{weight:40,reps:8},{r:6},'40 kg × 8 reps'],['time',{seconds:45},{sec:38},'45s'],['cardio',{minutes:20,speed:9},{speed:8},'20 min @ 9 km/h']]){expect(of(mode,set)).toBe(null);expect(of(mode,set,change)).toBe(said)}
 })
 it('has no weight where the trainer left it open',()=>{expect(of('reps',{weight:0,reps:8},{w:20})).toBe(null)})
})
