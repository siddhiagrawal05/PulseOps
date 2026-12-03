const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { Incident } = require('../src/models');

function parseArgs(argv) {
  return argv.reduce((acc, arg) => {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (match) acc[match[1]] = match[2];
    return acc;
  }, {});
}

const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const minutesBetween = (start, end) => (start && end ? ((end - start) / 60000).toFixed(1) : '');

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const days = Math.max(1, parseInt(args.days, 10) || 30);
  const outDir = path.join(__dirname, '..', 'reports');
  const outFile = args.out ? path.resolve(args.out) : path.join(outDir, `incidents-last-${days}-days.csv`);

  await connectDB();
  const incidents = await Incident.find({ triggeredAt: { $gte: new Date(Date.now() - days * 86400000) } })
    .populate('service', 'name')
    .populate('acknowledgedBy', 'name')
    .populate('resolvedBy', 'name')
    .sort({ triggeredAt: 1 });

  const header = [
    'code',
    'title',
    'service',
    'severity',
    'source',
    'status',
    'triggeredAt',
    'minutesToAcknowledge',
    'minutesToResolve',
    'resolution',
    'acknowledgedBy',
    'resolvedBy',
  ];
  const rows = incidents.map((i) => [
    i.code,
    i.title,
    i.service ? i.service.name : '',
    i.severity,
    i.source,
    i.status,
    i.triggeredAt,
    minutesBetween(i.triggeredAt, i.acknowledgedAt),
    minutesBetween(i.triggeredAt, i.resolvedAt),
    i.resolution || '',
    i.acknowledgedBy ? i.acknowledgedBy.name : '',
    i.resolvedBy ? i.resolvedBy.name : '',
  ]);

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n'));
  console.log(`Exported ${incidents.length} incidents from the last ${days} days to ${outFile}`);
  await mongoose.connection.close();
}

run().catch(async (err) => {
  console.error('Export failed:', err.message);
  await mongoose.connection.close();
  process.exit(1);
});
