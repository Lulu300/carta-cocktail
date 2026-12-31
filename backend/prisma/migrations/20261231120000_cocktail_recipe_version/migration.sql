-- Version of a recipe (C-102): the fields and the lists an update of a cocktail can write.
-- The column is added, no row is removed and no other value changes.
-- AlterTable
ALTER TABLE "Cocktail" ADD COLUMN "recipeVersion" TEXT NOT NULL DEFAULT 'initial';

-- Each existing recipe gets a version of its own: a version read from this database must never
-- match the one of another copy of it, such as an older backup restored later.
UPDATE "Cocktail" SET "recipeVersion" = lower(hex(randomblob(16)));
