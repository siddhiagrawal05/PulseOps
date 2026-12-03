const { Service, UptimeDaily } = require('../models');
const { dayString } = require('./rollup');

const round = (value, digits = 3) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));

async function computeSlo({ days = 30, serviceId = null } = {}) {
  const sinceDay = dayString(new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000));
  const match = { day: { $gte: sinceDay } };
  if (serviceId) match.service = serviceId;

  const [services, rows] = await Promise.all([
    Service.find(serviceId ? { _id: serviceId } : {})
      .select('name slug sloTarget status isPublic')
      .sort({ name: 1 }),
    UptimeDaily.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$service',
          checks: { $sum: '$checks' },
          ok: { $sum: '$ok' },
          daysWithData: { $addToSet: '$day' },
        },
      },
    ]),
  ]);

  return services.map((service) => {
    const row = rows.find((r) => String(r._id) === String(service._id));
    const target = service.sloTarget;
    const allowedFailureRatio = 1 - target / 100;
    const base = {
      serviceId: service._id,
      name: service.name,
      slug: service.slug,
      status: service.status,
      target,
      days,
      allowedDowntimeMinutes: round(days * 1440 * allowedFailureRatio, 1),
    };
    if (!row || !row.checks) {
      return { ...base, availability: null, errorBudgetRemaining: null, burnRate: null, budgetStatus: 'no_data', checks: 0 };
    }
    const failures = row.checks - row.ok;
    const allowedFailures = row.checks * allowedFailureRatio;
    const availability = (row.ok / row.checks) * 100;
    const errorBudgetRemaining = allowedFailures > 0 ? (1 - failures / allowedFailures) * 100 : failures ? -100 : 100;
    const burnRate = allowedFailureRatio > 0 ? failures / row.checks / allowedFailureRatio : 0;
    let budgetStatus = 'healthy';
    if (errorBudgetRemaining <= 0) budgetStatus = 'exhausted';
    else if (errorBudgetRemaining < 25) budgetStatus = 'at_risk';
    return {
      ...base,
      checks: row.checks,
      failedChecks: failures,
      availability: round(availability),
      errorBudgetRemaining: round(Math.max(-999, errorBudgetRemaining), 1),
      burnRate: round(burnRate, 2),
      estimatedDowntimeMinutes: round(days * 1440 * (failures / row.checks), 1),
      budgetStatus,
      daysWithData: row.daysWithData.length,
    };
  });
}

module.exports = { computeSlo };
