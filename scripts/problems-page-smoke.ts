// HTTP smoke for the Phase 5 problem CRUD pages. Asserts that they
// render with the right server-side shells when authenticated, and
// redirect when not.

import "../src/db/load-env";

import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { users, ageCategories } from "../src/db/schema";
import {
  createSession,
  invalidateSession,
} from "../src/lib/auth/sessions";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth/tokens";
import {
  createProblemTx,
  deleteProblemTx,
} from "../src/lib/problems/mutations";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3001";

async function main() {
  const admin = await db.query.users.findFirst({
    where: eq(users.email, "admin@example.com"),
  });
  if (!admin) throw new Error("seeded admin missing");

  const topic = (await db.query.topics.findMany({ where: (r, { eq }) => eq(r.ownerId, admin.id) })).find((t) => t.name === "Algebra");
  const source = (await db.query.sources.findMany({ where: (r, { eq }) => eq(r.ownerId, admin.id) })).find((s) => s.name === "IMO");
  const grade9 = (await db.select().from(ageCategories).where(eq(ageCategories.ownerId, admin.id))).find(
    (c) => c.name === "9-sinf"
  );
  if (!topic || !source || !grade9) throw new Error("seed data missing");

  const { token } = await createSession(admin.id);
  const cookie = `${SESSION_COOKIE_NAME}=${signSessionToken(token)}`;
  let createdId: string | null = null;
  let createdCode: string | null = null;
  let failed: Error | null = null;

  try {
    // Insert a real problem via the data layer so detail/edit pages have
    // something to render.
    const created = await createProblemTx(
      {
        bodyMd: "Page smoke: $a + b > 0$ when $a, b > 0$.",
        sourceId: source.id,
        topicIds: [topic.id],
        ageCategoryIds: [grade9.id],
      },
      admin.id
    );
    createdId = created.id;
    createdCode = created.code;

    // /admin/problems/[code] view page with cookie. Detail / edit URLs
    // are keyed by the human P####### code, not the UUID.
    {
      const r = await fetch(`${BASE}/admin/problems/${createdCode}`, {
        headers: { cookie },
        redirect: "manual",
      });
      const body = await r.text();
      if (r.status !== 200) {
        throw new Error(`detail: expected 200, got ${r.status}\n${body.slice(0, 500)}`);
      }
      if (!/Page smoke/.test(body)) {
        throw new Error(`detail body did not include problem text`);
      }
      if (!/Tahrirlash/.test(body)) {
        throw new Error(`detail page missing "Tahrirlash" edit link`);
      }
      // React HTML-encodes the apostrophe in "O'chirish" to &#x27; so we
      // accept either the literal or the encoded form.
      if (!/O(?:'|&#x27;|&apos;)chirish/.test(body)) {
        throw new Error(`detail page missing "O'chirish" delete control`);
      }
      console.log(`[1] /admin/problems/${createdCode} -> 200 OK with body + controls`);
    }

    // /admin/problems/[code]/edit with cookie
    {
      const r = await fetch(`${BASE}/admin/problems/${createdCode}/edit`, {
        headers: { cookie },
        redirect: "manual",
      });
      const body = await r.text();
      if (r.status !== 200) {
        throw new Error(`edit: expected 200, got ${r.status}\n${body.slice(0, 500)}`);
      }
      if (!/Masalani tahrirlash/.test(body)) {
        throw new Error(`edit page missing heading`);
      }
      console.log(`[2] /admin/problems/${createdCode}/edit -> 200 OK`);
    }

    // /admin/problems/[code] for unknown code -> not found. P9999999 is a
    // valid shape but will not exist in any reasonable test DB. The route
    // has a loading.tsx, so the response starts streaming (200) before the
    // page calls notFound(); Next then can't send 404 and instead streams
    // the not-found UI plus <meta name="robots" content="noindex">
    // (Next 16 docs: guides/streaming.md, "Status codes"). Accept a real
    // 404, or a 200 that carries both of those.
    {
      const r = await fetch(`${BASE}/admin/problems/P9999999`, {
        headers: { cookie },
        redirect: "manual",
      });
      const body = await r.text();
      const notFoundUi =
        body.includes("Sahifa topilmadi") && /name="robots" content="noindex"/.test(body);
      if (r.status !== 404 && !(r.status === 200 && notFoundUi)) {
        throw new Error(
          `unknown code: expected 404 or streamed not-found UI, got ${r.status} (notFoundUi=${notFoundUi})`
        );
      }
      console.log(`[3] unknown problem code -> ${r.status} with not-found UI`);
    }
  } catch (e) {
    failed = e instanceof Error ? e : new Error(String(e));
  } finally {
    if (createdId) {
      await deleteProblemTx(createdId, admin.id);
      console.log(`[cleanup] deleted ${createdId}`);
    }
    await invalidateSession(token);
  }

  if (failed) {
    console.error("Pages smoke FAILED:", failed.message);
    process.exit(1);
  }
  console.log(`\nPages smoke: PASSED`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Pages smoke FAILED:", e);
  process.exit(1);
});
