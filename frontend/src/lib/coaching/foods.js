import { coachingApi } from './api.js'

let foods = null
// The food list only changes with a new version of the app, so it is loaded once.
export const loadFoods = () => foods ||= coachingApi('/foods').then(answer => answer.foods).catch(error => { foods = null; throw error })
