-- Drafts do not change discovery preferences until the seeker confirms the review.
-- The live target role and skills remain on "Seeker".
CREATE TABLE "SeekerSetup" (
  "userId" VARCHAR(128) PRIMARY KEY REFERENCES "Seeker"("userId") ON UPDATE CASCADE ON DELETE CASCADE,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "step" SMALLINT NOT NULL CHECK ("step" BETWEEN 0 AND 4),
  "draft" JSONB CHECK (jsonb_typeof("draft") = 'object'),
  "preferences" JSONB CHECK (jsonb_typeof("preferences") = 'object'),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ("draft" IS NOT NULL OR ("preferences" IS NOT NULL AND "step" = 4))
);

REVOKE ALL ON "SeekerSetup" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SeekerSetup" TO anti_jobster_member;
ALTER TABLE "SeekerSetup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SeekerSetup" FORCE ROW LEVEL SECURITY;
CREATE POLICY individual ON "SeekerSetup" TO anti_jobster_member
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''))
  WITH CHECK ("userId" = NULLIF(current_setting('app.user_id', true), ''));
