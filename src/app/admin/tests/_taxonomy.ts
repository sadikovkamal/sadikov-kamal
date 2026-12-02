import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { topics, ageCategories } from "@/db/schema";

/** The owner's topics + age categories for the test form and filters. */
export async function loadTestTaxonomy(ownerId: string) {
  const [topicsAvailable, ageCategoriesAvailable] = await Promise.all([
    db.select().from(topics).where(eq(topics.ownerId, ownerId)).orderBy(topics.name),
    db
      .select()
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
  ]);
  return { topicsAvailable, ageCategoriesAvailable };
}
