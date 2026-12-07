import type { Metadata } from "next";
import { AuthShell } from "../login/auth-shell";
import { SetPasswordGate } from "./set-password-gate";

export const metadata: Metadata = {
  title: "Parol o'rnatish — Sadikov Kamal",
  // The link carries a secret token: keep it out of indexes and referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SetPasswordPage() {
  return (
    <AuthShell>
      <SetPasswordGate />
    </AuthShell>
  );
}
