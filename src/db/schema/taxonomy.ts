import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  index,
  unique,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * Every taxonomy row belongs to one teacher. Codes are unique per owner
 * (each teacher's numbering starts at 000001), so code lookups must
 * always be narrowed by `owner_id`.
 */
const ownerId = () =>
  uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /**
     * Human-readable stable code, format `T######` (six digits zero-padded).
     * Sequential per owner — never reused, never re-assigned. Admins
     * use this in conversation ("masalan, T000042"); the code stays stable
     * even if the name is renamed. Width supports up to 999,999 topics
     * before the digits naturally overflow.
     */
    ownerId: ownerId(),
    code: text("code").notNull(),
    /**
     * Display name. Not globally unique — generic labels like "Boshqa"
     * are allowed to appear under multiple parents. The case-insensitive
     * lookup at import time still works because we narrow by parent or
     * accept any match for free-form rows; for stable lookups, code is
     * the authoritative handle.
     */
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => topics.id, {
      onDelete: "set null",
    }),
    description: text("description"),
    /**
     * Optional teacher-chosen handle (import v3, migration 0034), e.g.
     * `N1.5` or `M3781`. Letters, digits, `.`, `-`, `_`; unique per owner,
     * case-insensitively. Imports accept it wherever a code is accepted.
     */
    slug: text("slug"),
    /** Import run that created this row (FK in migration 0035, ON DELETE SET NULL). */
    importBatchId: uuid("import_batch_id"),
  },
  (t) => [
    unique("topics_owner_code_unique").on(t.ownerId, t.code),
    index("topics_code_idx").on(t.code),
    uniqueIndex("topics_owner_slug_idx")
      .on(t.ownerId, sql`lower(${t.slug})`)
      .where(sql`${t.slug} IS NOT NULL`),
    index("topics_parent_id_idx").on(t.parentId),
    index("topics_name_lower_idx").on(sql`lower(${t.name})`),
  ]
);

/**
 * Methods — `yechish metodi`. Parallel of `topics`: stable `M######` code,
 * display name, optional self-referencing parent for grouping. A problem
 * has zero or more methods (vs. topics which require ≥ 1); the metadata
 * is added later by the admin, not at import time.
 */
export const methods = pgTable(
  "methods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: ownerId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => methods.id, {
      onDelete: "set null",
    }),
    description: text("description"),
  },
  (t) => [
    unique("methods_owner_code_unique").on(t.ownerId, t.code),
    index("methods_code_idx").on(t.code),
    index("methods_parent_id_idx").on(t.parentId),
    index("methods_name_lower_idx").on(sql`lower(${t.name})`),
  ]
);

/**
 * Sources — olympiads, books, courses, etc. Same nested taxonomy shape
 * as `topics`: stable `S######` code + display `name` + self-referencing
 * `parent_id` so admins can group like
 *
 *   Olimpiadalar / IMO / IMO 2025
 *   Kitoblar     / Skanavi
 *
 * `kind` and `country` were dropped — those are now expressed by which
 * parent a source sits under. ON DELETE SET NULL on the FK matches
 * topics so deleting a parent orphans children rather than cascading.
 */
export const sources = pgTable(
  "sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: ownerId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => sources.id, {
      onDelete: "set null",
    }),
    /**
     * Optional R2 object key (e.g. `sources/<uuid>/logo.png`). When set,
     * the explorer renders this image; when null, it falls back to a
     * deterministic abbreviation card.
     */
    logoStorageKey: text("logo_storage_key"),
    /**
     * Optional free-form admin notes — links, scope hints, anything
     * useful. Not shown on the explorer card itself; surfaced in the
     * info modal on demand to keep the grid scannable.
     */
    description: text("description"),
    /**
     * Optional teacher-chosen handle (import v3, migration 0034), e.g.
     * `N1.5` or `M3781`. Letters, digits, `.`, `-`, `_`; unique per owner,
     * case-insensitively. Imports accept it wherever a code is accepted.
     */
    slug: text("slug"),
    /** Import run that created this row (FK in migration 0035, ON DELETE SET NULL). */
    importBatchId: uuid("import_batch_id"),
  },
  (t) => [
    unique("sources_owner_code_unique").on(t.ownerId, t.code),
    index("sources_code_idx").on(t.code),
    uniqueIndex("sources_owner_slug_idx")
      .on(t.ownerId, sql`lower(${t.slug})`)
      .where(sql`${t.slug} IS NOT NULL`),
    index("sources_parent_id_idx").on(t.parentId),
    index("sources_name_lower_idx").on(sql`lower(${t.name})`),
  ]
);

/**
 * Age categories — flat taxonomy that replaces the old integer
 * `class_number` (5..11). The set is admin-editable: seed ships with
 * 1-sinf … 11-sinf + "Talaba", but admins can add new buckets
 * ("Professional", "Havaskor", …) without a migration.
 *
 * - `code` is the stable A###### handle (mirrors topics.code). Display
 *   order across the app sorts by `code`, so the seeded ladder appears
 *   in natural reading order and new entries land at the end. We don't
 *   carry an explicit sort_order column — admins reorder by renaming
 *   if they care; the auto-incrementing code keeps things stable.
 * - `name` is the display label ("9-sinf", "Talaba"). NOT unique because
 *   we want the same convenience as topics (e.g. multiple "Boshqa"
 *   variants in the future).
 */
export const ageCategories = pgTable(
  "age_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: ownerId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /**
     * Optional teacher-chosen handle (import v3, migration 0034), e.g.
     * `N1.5` or `M3781`. Letters, digits, `.`, `-`, `_`; unique per owner,
     * case-insensitively. Imports accept it wherever a code is accepted.
     */
    slug: text("slug"),
    /** Import run that created this row (FK in migration 0035, ON DELETE SET NULL). */
    importBatchId: uuid("import_batch_id"),
  },
  (t) => [
    unique("age_categories_owner_code_unique").on(t.ownerId, t.code),
    index("age_categories_code_idx").on(t.code),
    uniqueIndex("age_categories_owner_slug_idx")
      .on(t.ownerId, sql`lower(${t.slug})`)
      .where(sql`${t.slug} IS NOT NULL`),
  ]
);

export type Topic = typeof topics.$inferSelect;
export type NewTopic = typeof topics.$inferInsert;
export type Source = typeof sources.$inferSelect;
export type NewSource = typeof sources.$inferInsert;
export type AgeCategory = typeof ageCategories.$inferSelect;
export type NewAgeCategory = typeof ageCategories.$inferInsert;
export type Method = typeof methods.$inferSelect;
export type NewMethod = typeof methods.$inferInsert;
