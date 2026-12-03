export default function Sparkline({ points = [], width = 120, height = 28 }) {
  const values = points.map((p) => (p.ok && typeof p.ms === 'number' ? p.ms : null));
  const numeric = values.filter((v) => v !== null);
  if (points.length < 2 || !numeric.length) {
    return <svg className="sparkline" width={width} height={height} aria-hidden="true" />;
  }

  const max = Math.max(...numeric, 1);
  const step = width / (points.length - 1);
  const y = (v) => height - 3 - (v / max) * (height - 6);

  let path = '';
  values.forEach((v, i) => {
    if (v === null) return;
    const prev = values[i - 1];
    path += `${prev === null || prev === undefined || i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${y(v).toFixed(1)} `;
  });

  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) =>
        p.ok ? null : <rect key={i} x={i * step - 1.5} y={0} width={3} height={height} fill="var(--red)" opacity="0.8" rx="1" />
      )}
    </svg>
  );
}
