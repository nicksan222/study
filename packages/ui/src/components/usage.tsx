import { semanticPart } from './semantic-part';

/** The daily chart's view box: a fixed-height plot that stretches to the available width. */
const width = 512;

const top = 4;

const base = 120;

const inset = 8;

/** Data-free accounting layout and chart primitives, shared by browser and desktop. */
export const Usage = {
  Root: semanticPart('div', 'usage'),
  Toolbar: semanticPart('div', 'usage-toolbar'),
  Overview: semanticPart('div', 'usage-overview'),
  Summary: semanticPart('div', 'usage-summary'),
  Value: semanticPart('p', 'usage-value'),
  Caption: semanticPart('p', 'usage-caption'),
  Count: semanticPart('p', 'usage-count'),
  Totals: semanticPart('dl', 'usage-totals'),
  Breakdown: semanticPart('section', 'usage-breakdown'),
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
  const x = (i: number) => inset + (i * (width - inset * 2)) / Math.max(1, points.length - 1);
  const y = (value: number) => base - (value / peak) * (base - top);
  const line = points.map((point, i) => `${x(i)},${y(point.value)}`).join(' ');

  return (
    <figure className="usage-chart">
      <figcaption>{title}</figcaption>
      <div className="usage-chart-plot">
        <div className="usage-chart-axis" aria-hidden="true">
          {(['peak', 'half', 'zero'] as const).map((tick, i) => (
            <span key={tick} data-tick={tick}>
              {format(peak * (1 - i / 2))}
            </span>
          ))}
        </div>
        <div className="usage-chart-body">
          <svg
            viewBox={`0 0 ${width} ${base + top}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={title}
          >
            {[top, (top + base) / 2, base].map((level) => (
              <line key={level} x1="0" x2={width} y1={level} y2={level} className="usage-grid" />
            ))}
            <polygon
              points={`${x(0)},${base} ${line} ${x(points.length - 1)},${base}`}
              className="usage-area"
            />
            <polyline points={line} className="usage-line" />
            {points.map((point, i) => (
              <circle key={point.label} cx={x(i)} cy={y(point.value)} r="3" className="usage-point">
                <title>
                  {point.label}: {format(point.value)}
                </title>
              </circle>
            ))}
          </svg>
          <div className="usage-chart-range" aria-hidden="true">
            <span>{points[0]?.label}</span>
            <span>{points.at(-1)?.label}</span>
          </div>
        </div>
      </div>
    </figure>
  );
}
