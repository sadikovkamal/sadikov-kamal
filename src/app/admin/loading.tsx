/**
 * Top-level skeleton for /admin/*: shown immediately while server
 * components wait on Postgres. Shimmer comes from the `skeleton` utility.
 */
export default function AdminLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Yuklanmoqda">
      <div className="space-y-2">
        <div className="skeleton h-10 w-64" />
        <div className="skeleton h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-28 rounded-2xl" />
        ))}
      </div>
      <div className="skeleton h-64 rounded-2xl" />
    </div>
  );
}
