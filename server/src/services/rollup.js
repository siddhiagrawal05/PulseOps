const config = require('../config/env');
const { CheckResult, UptimeDaily } = require('../models');

const ROLLUP_EVERY_MS = 10 * 60 * 1000;

let timer = null;

const dayString = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(date);

async function rollup({ days = 2 } = {}) {
  await UptimeDaily.init();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  await CheckResult.aggregate([
    { $match: { checkedAt: { $gte: since } } },
    {
      $group: {
        _id: {
          component: '$component',
          day: { $dateToString: { format: '%Y-%m-%d', date: '$checkedAt', timezone: config.timezone } },
        },
        service: { $first: '$service' },
        checks: { $sum: 1 },
        ok: { $sum: { $cond: ['$ok', 1, 0] } },
        avgResponseMs: { $avg: '$responseTimeMs' },
        maxResponseMs: { $max: '$responseTimeMs' },
      },
    },
    {
      $project: {
        _id: 0,
        component: '$_id.component',
        day: '$_id.day',
        service: 1,
        checks: 1,
        ok: 1,
        avgResponseMs: { $round: ['$avgResponseMs', 0] },
        maxResponseMs: 1,
        updatedAt: '$$NOW',
      },
    },
    { $merge: { into: 'uptimedailies', on: ['component', 'day'], whenMatched: 'merge', whenNotMatched: 'insert' } },
  ]);
}

function start() {
  if (timer) return;
  rollup({ days: 7 }).catch((err) => console.error('Uptime rollup failed:', err.message));
  timer = setInterval(() => rollup({ days: 2 }).catch((err) => console.error('Uptime rollup failed:', err.message)), ROLLUP_EVERY_MS);
  if (timer.unref) timer.unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { rollup, start, stop, dayString };
