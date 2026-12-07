import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { problems } from "./problems";

/**
 * Worked solutions of a problem — zero or more, shown in `position`
 * order. Owner scoping goes through the parent problem's `created_by`.
 */
export const problemSolutions = pgTable(
  "problem_solutions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    bodyMd: text("body_md").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("problem_solutions_problem_id_idx").on(t.problemId, t.position)]
);

/**
 * R2 keys (`problems/<problem_id>/…`) a solution body references inline.
 * Kept in sync with the body on every save so the objects can be removed
 * from R2 when the solution or its problem goes away.
 */
export const solutionImages = pgTable(
  "solution_images",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    solutionId: uuid("solution_id")
      .notNull()
      .references(() => problemSolutions.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    altText: text("alt_text"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("solution_images_solution_id_idx").on(t.solutionId),
    index("solution_images_storage_key_idx").on(t.storageKey),
  ]
);

export type ProblemSolution = typeof problemSolutions.$inferSelect;
export type SolutionImage = typeof solutionImages.$inferSelect;
