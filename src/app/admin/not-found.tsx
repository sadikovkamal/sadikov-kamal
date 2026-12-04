import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusView } from "@/components/status-view";

/**
 * Shown when notFound() is thrown inside any /admin/* route segment
 * (e.g. a problem code that no longer exists).
 */
export default function AdminNotFound() {
  return (
    <StatusView
      glyph="∄"
      title="Sahifa topilmadi"
      text="Siz qidirayotgan sahifa mavjud emas yoki o'chirilgan."
    >
      <Button nativeButton={false} render={<Link href="/admin" />}>
        Dashboard&apos;ga qaytish
      </Button>
    </StatusView>
  );
}
