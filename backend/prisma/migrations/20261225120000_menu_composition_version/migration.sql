-- Version of the composition of a menu (C-76): its sections and its items, with their order,
-- section and visibility. The column is added, no row is removed and no other value changes.
-- AlterTable
ALTER TABLE "Menu" ADD COLUMN "compositionVersion" TEXT NOT NULL DEFAULT 'initial';

-- Each existing menu gets a version of its own: a version read from this database must never
-- match the one of another copy of it, such as an older backup restored later.
UPDATE "Menu" SET "compositionVersion" = lower(hex(randomblob(16)));
