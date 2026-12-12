-- Taxonomy deletion detaches problems from a deleted source instead of
-- refusing it (the problem stays, "manbasiz"). Only the NOT NULL is
-- dropped: no row changes, the FK (ON DELETE RESTRICT) stays.
ALTER TABLE "problems" ALTER COLUMN "source_id" DROP NOT NULL;
