import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusView } from "@/components/status-view";

export const metadata: Metadata = { title: "Sahifa topilmadi" };

export default function NotFound() {
  return (
    <main className="paper-grid flex flex-1 items-center">
      <StatusView
        glyph="∄"
        title="Bunday sahifa mavjud emas"
        text="Havola eskirgan yoki noto'g'ri yozilgan bo'lishi mumkin."
      >
        <Button size="lg" nativeButton={false} render={<Link href="/" />}>
          Bosh sahifaga qaytish
        </Button>
      </StatusView>
    </main>
  );
}
