import { createLift } from './lift.js'
import { play } from './player.js'

export const mount = (exercise, options) => play(stage => createLift(exercise, stage), exercise, options)
