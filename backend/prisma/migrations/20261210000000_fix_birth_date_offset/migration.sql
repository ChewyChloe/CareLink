-- Birthdays were written as Taipei midnight into a DATE column, which kept the UTC day: one day early.
-- Every row came through that path, so all move forward one day.
UPDATE "children" SET "birth_date" = "birth_date" + 1 WHERE "birth_date" IS NOT NULL;
