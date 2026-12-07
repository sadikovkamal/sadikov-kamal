/**
 * Top-level skeleton for /admin/*. Mirrors the common page anatomy
 * (header, 4 metric cards, a wide panel) with Grafit .skel shimmer so
 * slow DB round-trips don't flash an empty screen.
 */
export default function AdminLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-live="polite">
      <span className="sr-only">Yuklanmoqda…</span>
      <div className="flex flex-col gap-2" aria-hidden>
        <div className="skel h-3 w-24" />
        <div className="skel h-8 w-56 max-w-full" />
        <div className="skel h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card flex flex-col gap-3 p-4 sm:p-5">
            <div className="skel h-2.5 w-20" />
            <div className="skel h-7 w-16" />
            <div className="skel h-2.5 w-24" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]" aria-hidden>
        <div className="card flex flex-col gap-4 p-4 sm:p-5">
          <div className="skel h-3.5 w-40" />
          <div className="skel h-[180px] w-full" />
        </div>
        <div className="card flex flex-col gap-3 p-4 sm:p-5">
          <div className="skel h-3.5 w-32" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skel h-8 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
