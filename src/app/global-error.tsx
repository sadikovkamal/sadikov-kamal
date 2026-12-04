"use client";

import { useEffect } from "react";

/**
 * Replaces the root layout when it (or this boundary's tree) fails, so it
 * renders its own document and gets no global CSS: inline styles only.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[app] global boundary caught:", error);
  }, [error]);

  return (
    <html lang="uz">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "#faf7f0",
          color: "#161b2e",
          textAlign: "center",
          padding: 24,
        }}
      >
        <title>Xatolik yuz berdi</title>
        <div style={{ maxWidth: 420 }}>
          <p aria-hidden style={{ fontFamily: "Georgia, serif", fontSize: 72, lineHeight: 1, margin: "0 0 16px", color: "#1e3a6e" }}>÷0</p>
          <h1 style={{ fontFamily: "Georgia, serif", fontWeight: 400, fontSize: 34, margin: "0 0 12px" }}>Nimadir noto&apos;g&apos;ri ketdi</h1>
          <p style={{ color: "#585e70", margin: "0 0 20px" }}>
            Sahifa yuklanmadi. Qayta urinib ko&apos;ring yoki keyinroq qayting.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "12px 22px",
              borderRadius: 12,
              border: "none",
              background: "#1e3a6e",
              color: "#fff",
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Qayta urinish
          </button>
        </div>
      </body>
    </html>
  );
}
