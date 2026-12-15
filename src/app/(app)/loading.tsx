export default function Loading() {
  return (<div className="max-w-4xl space-y-4"><div className="skeleton h-8 w-48" /><div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}</div><div className="skeleton h-64" /></div>);
}
