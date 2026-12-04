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
          textAlign: "center",
          padding: 24,
        }}
      >
        <title>Xatolik yuz berdi</title>
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>Xatolik yuz berdi</h1>
          <p style={{ color: "#666", margin: "0 0 20px" }}>
            Sahifa yuklanmadi. Qayta urinib ko&apos;ring yoki keyinroq qayting.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: "none",
              background: "#111",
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
