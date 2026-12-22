"use client";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/confirm-dialog";
import { useAction } from "@/components/use-action";
import type { OrderMethod, OrderStatus } from "@/db/schema";
import { orderAction } from "../_actions/sales";

/** Confirm / reject a card transfer, refund a paid order. */
export function OrderActions({
  id,
  number,
  status,
  method,
}: {
  id: string;
  number: number;
  status: OrderStatus;
  method: OrderMethod;
}) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  const cls = "max-sm:h-11";

  async function ask(
    action: "confirm" | "cancel" | "refund",
    title: string,
    description: string,
    confirmLabel: string,
    done: string
  ) {
    if (await confirm({ title, description, confirmLabel })) run(() => orderAction({ id, action }), null, done);
  }

  return (
    <>
      {status === "pending" && method === "manual" && (
        <Button
          size="sm"
          className={cls}
          disabled={isPending}
          onClick={() =>
            void ask(
              "confirm",
              `№${number} buyurtma to'landimi?`,
              "Kurs o'quvchiga darhol ochiladi va unga xabar boradi.",
              "Ha, kursni ochish",
              "Kurs ochildi"
            )
          }
        >
          Tasdiqlash
        </Button>
      )}
      {status === "pending" && (
        <Button
          size="sm"
          variant="ghost"
          className={cls}
          disabled={isPending}
          onClick={() =>
            void ask(
              "cancel",
              `№${number} buyurtma rad etilsinmi?`,
              method === "manual" ? "O'quvchiga bot orqali xabar boradi." : "Ochilgan to'lov oynasi endi ishlamaydi.",
              "Rad etish",
              "Buyurtma bekor qilindi"
            )
          }
        >
          Rad etish
        </Button>
      )}
      {status === "paid" && method !== "free" && (
        <Button
          size="sm"
          variant="ghost"
          className={cls}
          disabled={isPending}
          onClick={() =>
            void ask(
              "refund",
              `№${number} buyurtma puli qaytarilsinmi?`,
              method === "stars"
                ? "Stars Telegram orqali darhol qaytadi, kurs o'quvchiga yopiladi."
                : "Pulni o'zingiz qaytargan bo'lishingiz kerak (karta yoki Click/Payme kabineti). Kurs o'quvchiga yopiladi.",
              method === "stars" ? "Qaytarish" : "Pul qaytarildi",
              "To'lov qaytarildi, kurs yopildi"
            )
          }
        >
          Qaytarish
        </Button>
      )}
      {error && (
        <span role="alert" className="basis-full text-[12.5px] text-err sm:text-right">
          {error}
        </span>
      )}
      {confirmDialog}
    </>
  );
}
