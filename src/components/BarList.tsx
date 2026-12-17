import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface BarDatum { label: string; value: number }

/**
 * Single-series horizontal bar chart (one hue: magnitude only, no color identity).
 * Values are direct-labelled; a visually hidden table gives screen readers the numbers.
 */
export function BarList({ data, title, onSelect }: { data: BarDatum[]; title: string; onSelect?: (label: string) => void }) {
  const height = Math.max(120, data.length * 34 + 16);
  return (
    <figure>
      <div style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart accessibilityLayer={false} data={data} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 4 }} barCategoryGap={6}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis type="category" dataKey="label" width={120} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'currentColor' }} />
            <Tooltip cursor={{ fill: 'rgba(100,116,139,0.12)' }} formatter={(v) => [String(v), 'Apps']} contentStyle={{ fontSize: 12 }} />
            <Bar
              dataKey="value"
              fill="#2a78d6"
              radius={[0, 4, 4, 0]}
              maxBarSize={22}
              onClick={onSelect ? (d) => onSelect(String((d as unknown as BarDatum).label)) : undefined}
              cursor={onSelect ? 'pointer' : undefined}
            >
              <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: 'currentColor' }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
