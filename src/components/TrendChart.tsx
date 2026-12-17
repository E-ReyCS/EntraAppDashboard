import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate } from '../lib/dates';
import type { Snapshot } from '../snapshots/snapshots';

/** Posture score over time: one series, so no legend; crosshair tooltip; hidden table for screen readers. */
export function TrendChart({ snapshots, height = 180 }: { snapshots: Snapshot[]; height?: number }) {
  const data = snapshots.map((s) => ({ date: s.asOf.slice(0, 10), score: s.posture }));
  return (
    <figure>
      <div style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'currentColor' }} tickFormatter={(d: string) => d.slice(5)} minTickGap={24} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'currentColor' }} />
            <Tooltip
              cursor={{ stroke: 'currentColor', strokeOpacity: 0.3 }}
              formatter={(v) => [String(v), 'Posture score']}
              labelFormatter={(d) => fmtDate(String(d))}
              contentStyle={{ fontSize: 12 }}
            />
            <Line type="monotone" dataKey="score" stroke="#2a78d6" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#2a78d6', stroke: 'var(--chart-surface, #fff)' }} activeDot={{ r: 5 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Posture score by date</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Score</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.date}><th scope="row">{d.date}</th><td>{d.score}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

export function TrendNote({ snapshots }: { snapshots: Snapshot[] }) {
  const last = snapshots.at(-1);
  if (!last) return null;
  if (last.source === 'demo') return <p className="text-xs muted">Synthetic weekly history (demo mode).</p>;
  if (snapshots.length < 2) return <p className="text-xs muted">One snapshot so far. The trend builds as you refresh on later days (one point per day, saved in this browser).</p>;
  return <p className="text-xs muted">{snapshots.length} daily snapshots saved in this browser.</p>;
}
