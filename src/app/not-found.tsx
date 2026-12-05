import type { Metadata } from "next";
import Link from "next/link";
import { BackButton } from "./_public/back-button";

export const metadata: Metadata = { title: "Sahifa topilmadi" };

export default function NotFound() {
  return (
    <main className="relative flex min-h-dvh flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-6 py-16 text-center">
      <div
        className="gridpaper pointer-events-none absolute inset-0 opacity-50"
        style={{
          maskImage: "radial-gradient(circle at 50% 45%, black, transparent 70%)",
          WebkitMaskImage: "radial-gradient(circle at 50% 45%, black, transparent 70%)",
        }}
        aria-hidden
      />
      <p className="cap relative">404 · Sahifa topilmadi</p>
      <p className="math rise relative text-[56px] leading-none text-acc-ink sm:text-[64px]" aria-hidden>
        x ∉ ℝ
      </p>
      <h1 className="disp relative text-[22px] sm:text-[26px]">Bu sahifa mavjud emas</h1>
      <p className="muted relative max-w-[300px] text-[13.5px]">
        Havola eskirgan yoki sahifa ko&apos;chirilgan.
      </p>
      <div className="relative mt-1 flex w-full max-w-[320px] flex-col-reverse gap-2 sm:w-auto sm:max-w-none sm:flex-row">
        <BackButton className="btn max-sm:h-11" />
        <Link href="/" className="btn p max-sm:h-11">
          Bosh sahifa
        </Link>
      </div>
    </main>
  );
}
