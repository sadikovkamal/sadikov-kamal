import "server-only";

import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";

/** Texts the admin edits on /admin/settings. "" = not set. */
export const SETTING_KEYS = ["payment_instructions", "support_contact"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type Settings = Record<SettingKey, string>;

export async function getSettings(): Promise<Settings> {
  const rows = await db
    .select({ key: appSettings.key, value: appSettings.value })
    .from(appSettings)
    .where(inArray(appSettings.key, [...SETTING_KEYS]));
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return {
    payment_instructions: byKey.get("payment_instructions") ?? "",
    support_contact: byKey.get("support_contact") ?? "",
  };
}

export async function saveSettings(input: Settings): Promise<void> {
  await db
    .insert(appSettings)
    .values(SETTING_KEYS.map((key) => ({ key, value: input[key].trim() })))
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: sql`excluded.value`, updatedAt: new Date() },
    });
}
