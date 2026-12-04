import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sahifa topilmadi" };

export default function NotFound() {
  return (
    <main className="flex-1 px-6 py-16 max-w-md mx-auto text-center space-y-4">
      <p className="text-sm font-mono text-muted-foreground">404</p>
      <h1 className="font-display text-3xl">Sahifa topilmadi</h1>
      <p className="text-muted-foreground">
        Siz qidirgan sahifa mavjud emas yoki ko&apos;chirilgan.
      </p>
      <Link href="/" className="inline-block underline underline-offset-4 hover:text-foreground">
        Bosh sahifaga qaytish
      </Link>
    </main>
  );
}
