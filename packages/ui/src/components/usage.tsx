import { semanticPart } from './semantic-part';

/** The daily chart's plot baseline and height in view box units. */
const base = 143;

const height = 133;

/** Data-free accounting layout and chart primitives, shared by browser and desktop. */
export const Usage = {
  Root: semanticPart('div', 'usage'),
  Toolbar: semanticPart('div', 'usage-toolbar'),
  Overview: semanticPart('div', 'usage-overview'),
  Summary: semanticPart('div', 'usage-summary'),
  Value: semanticPart('p', 'usage-value'),
  Caption: semanticPart('p', 'usage-caption'),
  Totals: semanticPart('dl', 'usage-totals'),
  Heading: semanticPart('div', 'usage-heading'),
  Table: semanticPart('table', 'usage-table'),
  Scroll: semanticPart('div', 'usage-table-scroll'),
  Note: semanticPart('p', 'usage-note')
};

export function UsageChart({
  title,
  points,
  format
}: {
  title: string;
  points: readonly { label: string; value: number }[];
  format: (value: number) => string;
}) {
  const peak = Math.max(1, ...points.map((point) => point.value));
  const x = (i: number) => 48 + (i * 640) / Math.max(1, points.length - 1);
  const y = (value: number) => base - (value / peak) * height;
  const coordinates = points.map((point, i) => `${x(i)},${y(point.value)}`);
  const line = coordinates.join(' ');

  return (
    <figure className="usage-chart">
      <figcaption>{title}</figcaption>
      <svg viewBox="0 0 700 172" role="img" aria-label={title}>
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="48"
              x2="688"
              y1={y(peak * fraction)}
              y2={y(peak * fraction)}
              className="usage-grid"
            />
            <text x="40" y={y(peak * fraction) + 4} textAnchor="end">
              {format(peak * fraction)}
            </text>
          </g>
        ))}
        <polygon points={`48,${base} ${line} 688,${base}`} className="usage-area" />
        <polyline points={line} className="usage-line" />
        {points.map((point, i) => (
          <circle key={point.label} cx={x(i)} cy={y(point.value)} r="3" className="usage-point">
            <title>
              {point.label}: {format(point.value)}
            </title>
          </circle>
        ))}
        <text x="48" y="166">
          {points[0]?.label}
        </text>
        <text x="688" y="166" textAnchor="end">
          {points.at(-1)?.label}
        </text>
      </svg>
    </figure>
  );
}
