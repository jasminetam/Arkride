import { useId, useState } from 'react';
import { spikeIndexes, usageTokens, type UsageBucket, type UsageMetric } from '../shared/performance.ts';
import './usageChart.css';

interface Props {
  buckets: UsageBucket[];
  metric: UsageMetric;
  days: 1 | 7 | 30;
  comparison?: { orchestrator: UsageBucket[]; workers: UsageBucket[] };
}

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });

function estimate(b: UsageBucket) {
  if (b.unpriced && !b.cost) return 'Unavailable';
  const amount = b.cost > 0 && b.cost < 0.000001 ? '<$0.000001' : usd.format(b.cost);
  return b.unpriced ? `${amount} (partial)` : amount;
}

function tickSize(peak: number, cost: boolean) {
  const step = Math.max(peak / 4, cost ? 0.000001 : 1);
  const unit = 10 ** Math.floor(Math.log10(step));
  return Math.ceil(step / unit) * unit;
}

export function UsageChart(props: Props) {
  const { buckets, metric, days, comparison } = props;
  const cost = metric === 'cost';
  const series = (
    comparison
      ? [
          { name: 'Orchestrator', data: comparison.orchestrator },
          { name: 'Workers', data: comparison.workers },
          { name: 'Overall', data: buckets },
        ]
      : [{ name: '', data: buckets }]
  ).map(({ name, data }) => ({
    name,
    primary: data === buckets,
    values: data.map(b => (cost ? b.cost : usageTokens(b))),
    labels: data.map(b => (cost ? estimate(b) : usageTokens(b).toLocaleString())),
  }));
  return <Plot key={`${metric}-${days}-${buckets[0].at}`} {...props} series={series} />;
}

function Plot({
  buckets,
  metric,
  days,
  comparison,
  series,
}: Props & {
  series: { name: string; primary: boolean; values: number[]; labels: string[] }[];
}) {
  const group = useId();
  const [selected, setSelected] = useState<number>();
  const [hover, setHover] = useState<number>();
  const cost = metric === 'cost';
  const label = cost ? 'Estimated cost (USD)' : 'Tokens';
  const duration = (days === 1 ? 1 : 24) * 3_600_000;
  const values = series[series.length - 1].values;
  const peak = Math.max(...values);
  const spikes = spikeIndexes(buckets, metric);
  const step = tickSize(peak, cost);
  const chosen =
    selected ??
    (peak
      ? values.indexOf(peak)
      : Math.max(
          0,
          buckets.findLastIndex(b => b.requests > 0),
        ));
  const active = hover ?? chosen;
  const bucket = buckets[active];
  const ticks = days === 7 ? [0, 1, 2, 3, 4, 5, 6] : days === 1 ? [0, 4, 8, 12, 16, 20, 23] : [0, 5, 10, 15, 20, 25, 29];

  function range(i: number) {
    const start = buckets[i].at;
    const end = start + duration;
    return `${date.format(start)}, ${time.format(start)} – ${date.format(end)}, ${time.format(end)}${i === buckets.length - 1 ? ' (ongoing)' : ''}`;
  }

  return (
    <section className="usage-chart" aria-label={`${label} over time`}>
      <div className="usage-legend">
        <strong>
          {label} per {days === 1 ? 'hour' : '24 hours'}
        </strong>
        {comparison &&
          series.map(({ name }) => (
            <span key={name} data-series={name}>
              {name}
            </span>
          ))}
        <strong className="usage-spikes">
          {spikes.length} {comparison && 'overall '}
          {spikes.length === 1 ? 'spike' : 'spikes'}
        </strong>
        <span>Local peaks ≥2× the average of other periods, including idle ones.</span>
      </div>
      <div className="usage-plot">
        <div className="usage-grid" aria-hidden="true">
          {[4, 3, 2, 1, 0].map(n => (
            <div key={n}>
              <span>
                {cost && '$'}
                {compact.format(n * step)}
              </span>
            </div>
          ))}
        </div>
        <div className="usage-bars" data-grouped={!!comparison} role="radiogroup" aria-label={label} onMouseLeave={() => setHover(undefined)}>
          {buckets.map((b, i) => (
            <label key={b.at} data-active={active === i} onMouseEnter={() => setHover(i)}>
              <input
                type="radio"
                name={group}
                checked={i === chosen}
                aria-label={`${range(i)}, ${label}: ${series.map(({ name, labels }) => `${name} ${labels[i]}`).join(', ')}${spikes.includes(i) ? ', spike' : ''}`}
                onFocus={() => setHover(undefined)}
                onChange={() => setSelected(i)}
              />
              {series.map(({ name, primary, values }) => {
                const amount = values[i];
                return (
                  <span key={name} className="usage-bar" data-series={name} data-spike={primary && spikes.includes(i)} style={{ height: amount ? `max(2px, ${(amount / (4 * step)) * 100}%)` : 0 }}>
                    {primary && cost && !!b.unpriced && <span className="usage-unknown">?</span>}
                  </span>
                );
              })}
            </label>
          ))}
        </div>
        <div className="usage-axis" aria-hidden="true">
          {ticks.map(i => (
            <span key={i} style={{ left: `${((i + 0.5) / buckets.length) * 100}%` }}>
              {date.format(buckets[i].at)}
              <br />
              {time.format(buckets[i].at)}
            </span>
          ))}
        </div>
      </div>
      {cost && buckets.some(b => b.unpriced) && <p>? Some requests have no price. Bars show only known costs.</p>}
      <div className="usage-detail" aria-live="polite" aria-atomic="true">
        <div>
          <strong>
            {values[active] === peak && peak > 0 ? 'Peak' : 'Selected'} {cost ? 'cost' : 'tokens'}
          </strong>
          {spikes.includes(active) && <strong className="usage-spikes">Spike</strong>}
          <div>{range(active)}</div>
        </div>
        {comparison &&
          series.map(({ name, labels }) => (
            <div key={name}>
              <span data-series={name}>{name}</span>
              <strong>{labels[active]}</strong>
            </div>
          ))}
        <div>
          {comparison && 'Overall '}Requests<strong>{bucket.requests.toLocaleString()}</strong>
        </div>
        {(!comparison || cost) && (
          <div>
            {comparison && 'Overall '}Tokens<strong>{usageTokens(bucket).toLocaleString()}</strong>
          </div>
        )}
        {(!comparison || !cost) && (
          <div>
            {comparison && 'Overall '}Estimated USD<strong>{estimate(bucket)}</strong>
          </div>
        )}
      </div>
    </section>
  );
}
