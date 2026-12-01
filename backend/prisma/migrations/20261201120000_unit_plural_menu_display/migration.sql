-- How the public recipe writes the unit of a quantity (E-69, finding U35): its abbreviation
-- ("2 cl"), its name with the plural ("2 feuilles") or nothing ("½ citron vert"). The columns
-- are added, no row is removed and no existing value changes.
-- AlterTable
ALTER TABLE "Unit" ADD COLUMN "menuDisplay" TEXT NOT NULL DEFAULT 'NAME';
ALTER TABLE "Unit" ADD COLUMN "pluralName" TEXT;
ALTER TABLE "Unit" ADD COLUMN "pluralNameTranslations" TEXT;
ALTER TABLE "Unit" ADD COLUMN "abbreviationTranslations" TEXT;

-- A unit converted to ml (cl, ml, oz, or one the admin created) keeps its abbreviation, as before.
UPDATE "Unit" SET "menuDisplay" = 'ABBREVIATION' WHERE "conversionFactorToMl" IS NOT NULL;

-- The default units (src/bootstrap/defaultUnits.ts) get their plurals, their English
-- abbreviation and the way the menu writes them. A unit counts as a default one when its
-- abbreviation (ignoring the case of ASCII letters) and its name are still the default ones. A
-- plural is only written in a language whose name is still the default one. A unit the admin
-- renamed keeps the defaults above, and an unreadable `nameTranslations` gets no plural
-- translation.
WITH "defaults" ("abbreviation", "name", "pluralName", "enName", "enPluralName", "enAbbreviation", "menuDisplay") AS (
    VALUES
        ('cl', 'Centilitre', 'Centilitres', 'Centiliter', 'Centiliters', NULL, 'ABBREVIATION'),
        ('ml', 'Millilitre', 'Millilitres', 'Milliliter', 'Milliliters', NULL, 'ABBREVIATION'),
        ('oz', 'Once (US)', 'Onces (US)', 'Ounce (US)', 'Ounces (US)', NULL, 'ABBREVIATION'),
        ('pce', 'Pièce', 'Pièces', 'Piece', 'Pieces', 'pc', 'NONE'),
        ('trait', 'Trait', 'Traits', 'Dash', 'Dashes', 'dash', 'NAME'),
        ('cc', 'Cuillère à café', 'Cuillères à café', 'Teaspoon', 'Teaspoons', 'tsp', 'NAME'),
        ('cs', 'Cuillère à soupe', 'Cuillères à soupe', 'Tablespoon', 'Tablespoons', 'tbsp', 'NAME'),
        ('feuille', 'Feuille', 'Feuilles', 'Leaf', 'Leaves', 'leaf', 'NAME'),
        ('tranche', 'Tranche', 'Tranches', 'Slice', 'Slices', 'slice', 'NAME'),
        ('zeste', 'Zeste', 'Zestes', 'Zest', 'Zests', 'zest', 'NAME'),
        ('g', 'Gramme', 'Grammes', 'Gram', 'Grams', NULL, 'NAME'),
        ('goutte', 'Goutte', 'Gouttes', 'Drop', 'Drops', 'drop', 'NAME'),
        ('rondelle', 'Rondelle', 'Rondelles', 'Wheel', 'Wheels', 'wheel', 'NAME'),
        ('pincée', 'Pincée', 'Pincées', 'Pinch', 'Pinches', 'pinch', 'NAME'),
        ('brin', 'Brin', 'Brins', 'Sprig', 'Sprigs', 'sprig', 'NAME'),
        ('branche', 'Branche', 'Branches', 'Branch', 'Branches', 'branch', 'NAME'),
        ('écorce', 'Écorce', 'Écorces', 'Peel', 'Peels', 'peel', 'NAME'),
        ('tasse', 'Tasse', 'Tasses', 'Cup', 'Cups', 'cup', 'NAME')
),
"matches" AS (
    SELECT
        "Unit"."id",
        "defaults".*,
        CASE WHEN json_valid("Unit"."nameTranslations") THEN "Unit"."nameTranslations" ELSE '{}' END AS "names"
    FROM "Unit"
    JOIN "defaults"
        ON lower("Unit"."abbreviation") = "defaults"."abbreviation" AND "Unit"."name" = "defaults"."name"
)
UPDATE "Unit"
SET
    "menuDisplay" = "matches"."menuDisplay",
    "pluralName" = "matches"."pluralName",
    "pluralNameTranslations" = NULLIF(
        json_patch(
            CASE WHEN json_extract("matches"."names", '$.fr') = "matches"."name"
                THEN json_object('fr', "matches"."pluralName") ELSE '{}' END,
            CASE WHEN json_extract("matches"."names", '$.en') = "matches"."enName"
                THEN json_object('en', "matches"."enPluralName") ELSE '{}' END
        ),
        '{}'
    ),
    "abbreviationTranslations" = CASE WHEN "matches"."enAbbreviation" IS NOT NULL
        THEN json_object('en', "matches"."enAbbreviation") END
FROM "matches"
WHERE "Unit"."id" = "matches"."id";
