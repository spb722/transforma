import { addDays, dateInZone } from './dates.js';
import { relationshipDaySummary } from './day-summary.js';

const FROM = 9, UNTIL = 21, MOST_NAMES = 5;
const hourIn = (date, timeZone) => Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(date));

/** One message a day for each trainer, in the daytime there, when a client missed yesterday's workout. It counts the last
    seven days, as long as a missed workout can still be done. `told`: { trainerId: date }, kept over a restart. */
export function missedService(store, { trainerIds, told, save, notify, now = () => new Date() }) {
  function clientsOf(trainerId, at) {
    return store.db.prepare("SELECT * FROM client_relationships WHERE trainer_id=? AND status='active' ORDER BY started_at,id").all(trainerId).flatMap(row => {
      if (!store.identities.isEnabled(row.client_id)) return [];
      const today = dateInZone(at, row.time_zone), yesterday = addDays(today, -1);
      const missed = relationshipDaySummary(store, row, at).missedWorkouts.filter(day => day.date >= addDays(today, -7));
      return missed.some(day => day.date === yesterday) ? [{ client: row.id, name: store.identities.findUser(row.client_id)?.name || 'Client', count: missed.length }] : [];
    });
  }
  function check() {
    const at = now();
    for (const trainerId of trainerIds) try {
      const profile = store.db.prepare('SELECT business_time_zone FROM trainer_profiles WHERE user_id=?').get(trainerId);
      if (!profile || !store.identities.isEnabled(trainerId)) continue;
      const hour = hourIn(at, profile.business_time_zone), today = dateInZone(at, profile.business_time_zone);
      if (hour < FROM || hour >= UNTIL || told[trainerId] === today) continue;
      const clients = clientsOf(trainerId, at);
      if (!clients.length) continue;
      told[trainerId] = today; save();        // first, so that trouble with sending never repeats it all day
      const names = clients.slice(0, MOST_NAMES).map(({ name, count }) => `${name} (${count})`).join(', ');
      notify(trainerId, 'missed', { names: clients.length > MOST_NAMES ? `${names}, +${clients.length - MOST_NAMES}` : names, ...(clients.length === 1 && { client: clients[0].client }) });
    } catch (error) { console.error('missed workouts: check failed', error.name); }
  }
  return { check };
}
