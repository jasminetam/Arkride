import { useEffect, useState } from 'react';
import { overallUsage, usageRange, usageTokens, usageTotal, type UsageMetric, type UsageReport } from '../shared/performance.ts';
import { errorText } from './store.ts';
import { UsageChart } from './UsageChart.tsx';
import './performance.css';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const ranges = [1, 7, 30] as const;
const scopes = ['Overall', 'Orchestrator', 'Workers'] as const;
type Scope = (typeof scopes)[number];

export function PerformanceHub({ projectId }: { projectId: string }) {
  const [days, setDays] = useState<(typeof ranges)[number]>(7);
  const [scope, setScope] = useState<Scope>('Overall');
  const [metric, setMetric] = useState<UsageMetric>('tokens');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<UsageReport | string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    window.arkride.call('projectPerformance', projectId).then(
      report => {
        if (active) setResult(report);
      },
      error => {
        if (active) setResult(errorText(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, revision]);

  if (!projectId) return <p className="faint">Open a project to see its usage.</p>;
  return (
    <section className="performance-hub" aria-label="Project performance">
      <div className="mission-line">
        <h3>Project usage</h3>
        <div className="mission-nav" role="group" aria-label="Usage scope">
          {scopes.map(name => (
            <button key={name} aria-pressed={scope === name} onClick={() => setScope(name)}>
              {name}
            </button>
          ))}
        </div>
        <div className="mission-nav" role="group" aria-label="Time range">
          {ranges.map(range => (
            <button key={range} aria-pressed={days === range} onClick={() => setDays(range)}>
              {range === 1 ? '24 hours' : `${range} days`}
            </button>
          ))}
        </div>
        <button
          disabled={result === null}
          onClick={() => {
            setResult(null);
            setRevision(n => n + 1);
          }}
        >
          {typeof result === 'string' ? 'Retry' : 'Refresh'}
        </button>
      </div>
      <div className="faint">Saved sessions and workers in this project. Reported costs are estimates, not invoices.</div>
      {result === null ? (
        <div role="status">Loading usage…</div>
      ) : typeof result === 'string' ? (
        <div className="warn-text" role="alert">
          Could not load usage: {result}
        </div>
      ) : (
        <>
          {result.unreadable > 0 && (
            <div className="warn-text" role="status">
              Usage may be incomplete. Unreadable records: {result.unreadable.toLocaleString()}.
            </div>
          )}
          <UsageOverview report={result} days={days} scope={scope} metric={metric} setMetric={setMetric} />
        </>
      )}
    </section>
  );
}

function UsageOverview({
  report,
  days,
  scope,
  metric,
  setMetric,
}: {
  report: UsageReport;
  days: (typeof ranges)[number];
  scope: Scope;
  metric: UsageMetric;
  setMetric: (metric: UsageMetric) => void;
}) {
  const orchestrator = usageRange(report.orchestrator, days);
  const workers = usageRange(report.workers, days);
  const orchestratorTotal = usageTotal(orchestrator);
  const workersTotal = usageTotal(workers);
  const orchestratorTokens = usageTokens(orchestratorTotal);
  const workerTokens = usageTokens(workersTotal);
  const overallTokens = orchestratorTokens + workerTokens;
  const buckets = scope === 'Overall' ? overallUsage(orchestrator, workers) : scope === 'Workers' ? workers : orchestrator;
  const total = scope === 'Overall' ? usageTotal(buckets) : scope === 'Workers' ? workersTotal : orchestratorTotal;
  const tokens = usageTokens(total);
  const input = total.input + total.cacheRead + total.cacheWrite;
  const priced = total.requests - total.unpriced;
  return (
    <>
      <dl className="performance-summary">
        <div>
          <dt>{scope === 'Overall' ? 'Tokens' : scope === 'Workers' ? 'Worker tokens' : 'Orchestrator tokens'}</dt>
          <dd>{tokens.toLocaleString()}</dd>
          <dd>
            {total.requests.toLocaleString()} {total.requests === 1 ? 'request' : 'requests'}
          </dd>
        </div>
        <div>
          <dt>{scope === 'Overall' ? 'Share of tokens' : `Share of ${overallTokens.toLocaleString()} overall tokens`}</dt>
          <dd className="performance-shares">
            <span>
              {overallTokens ? percent.format(orchestratorTokens / overallTokens) : '—'}
              <small>Orchestrator</small>
            </span>
            <span>
              {overallTokens ? percent.format(workerTokens / overallTokens) : '—'}
              <small>Workers</small>
            </span>
          </dd>
        </div>
        <div>
          <dt>Cache reads</dt>
          <dd>{total.cacheRead.toLocaleString()}</dd>
          <dd>{input ? percent.format(total.cacheRead / input) : '—'} hit rate · separate</dd>
        </div>
        <div>
          <dt>Estimated cost (USD)</dt>
          <dd>{!priced ? 'Unavailable' : total.cost < 0.0001 ? '<$0.0001' : money.format(total.cost)}</dd>
          <dd className={total.unpriced ? 'warn-text' : undefined}>
            {!total.requests ? 'No requests' : total.unpriced ? `${total.unpriced.toLocaleString()} of ${total.requests.toLocaleString()} unpriced` : 'All requests priced'}
          </dd>
        </div>
      </dl>
      <div className="performance-breakdown">
        <span>
          Fresh input <b>{total.input.toLocaleString()}</b>
        </span>
        <span>
          Output <b>{total.output.toLocaleString()}</b>
        </span>
        <span>
          Cache writes <b>{total.cacheWrite.toLocaleString()}</b>
        </span>
      </div>
      <div className="mission-nav" role="group" aria-label="Chart metric">
        <button aria-pressed={metric === 'tokens'} onClick={() => setMetric('tokens')}>
          Tokens
        </button>
        <button aria-pressed={metric === 'cost'} onClick={() => setMetric('cost')}>
          Estimated cost
        </button>
      </div>
      {!total.requests ? (
        <div role="status" className="faint">
          No saved usage for this scope and time range.
        </div>
      ) : metric === 'cost' && !priced ? (
        <div role="status" className="faint">
          No cost estimates for this range.
        </div>
      ) : (
        <UsageChart key={`${scope}-${days}`} buckets={buckets} comparison={scope === 'Overall' ? { orchestrator, workers } : undefined} metric={metric} days={days} />
      )}
    </>
  );
}
