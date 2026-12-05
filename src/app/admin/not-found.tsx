import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Shown when notFound() is thrown inside any /admin/* route segment
 * (e.g. a problem code that no longer exists). Grafit 404: formula glyph
 * over a faded coordinate grid.
 */
export default function AdminNotFound() {
  return (
    <div className="relative flex min-h-[60dvh] items-center justify-center overflow-hidden px-2 py-12">
      <div
        aria-hidden
        className="gridpaper pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(circle_at_50%_45%,black,transparent_70%)]"
      />
      <div className="relative flex max-w-md flex-col items-center gap-3 text-center">
        <p className="math rise text-[56px] leading-none text-acc-ink sm:text-[64px]" aria-hidden>
          x ∉ ℝ
        </p>
        <h1 className="disp text-[22px] text-ink sm:text-[26px]">Bu sahifa mavjud emas</h1>
        <p className="muted max-w-[300px] text-[13.5px]">
          Havola eskirgan yoki ma&apos;lumot o&apos;chirilgan bo&apos;lishi mumkin.
        </p>
        <div className="mt-1 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Button className="h-11 sm:h-9" nativeButton={false} render={<Link href="/admin" />}>
            Bosh sahifa
          </Button>
        </div>
        <p className="subtle hidden text-[12px] sm:block">
          yoki <span className="kbd">⌘K</span> bilan qidiring
        </p>
      </div>
    </div>
  );
}
