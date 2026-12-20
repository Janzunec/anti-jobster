-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Choice" AS ENUM ('save', 'pass');

-- CreateEnum
CREATE TYPE "Stage" AS ENUM ('applied', 'interviewing', 'offer', 'rejected', 'withdrawn');

-- CreateTable
CREATE TABLE "Seeker" (
    "userId" VARCHAR(128) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "headline" VARCHAR(100) NOT NULL DEFAULT '',
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Seeker_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Decision" (
    "userId" VARCHAR(128) NOT NULL,
    "jobId" VARCHAR(128) NOT NULL,
    "choice" "Choice" NOT NULL,
    "snapshot" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Decision_pkey" PRIMARY KEY ("userId","jobId")
);

-- CreateTable
CREATE TABLE "Application" (
    "userId" VARCHAR(128) NOT NULL,
    "jobId" VARCHAR(128) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "stage" "Stage" NOT NULL,
    "notes" VARCHAR(2000) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("userId","jobId")
);

-- CreateIndex
CREATE INDEX "Decision_userId_updatedAt_idx" ON "Decision"("userId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "Application_userId_updatedAt_idx" ON "Application"("userId", "updatedAt" DESC);

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Seeker"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Seeker"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Seeker" ALTER COLUMN skills SET NOT NULL,
  ADD CONSTRAINT positive_revision CHECK (revision >= 0),
  ADD CONSTRAINT valid_skills CHECK (cardinality(skills) <= 24),
  ADD CONSTRAINT valid_preferences CHECK (jsonb_typeof(preferences) = 'object');

-- The migration role owns the schema, never the web application.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anti_jobster_member') THEN
    CREATE ROLE anti_jobster_member NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anti_jobster_member;
REVOKE ALL ON "Seeker", "Decision", "Application" FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Seeker", "Decision", "Application" TO anti_jobster_member;

DO $$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['Seeker','Decision','Application'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
    EXECUTE format(
      'CREATE POLICY individual ON %I TO anti_jobster_member
         USING ("userId" = NULLIF(current_setting(''app.user_id'', true), ''''))
         WITH CHECK ("userId" = NULLIF(current_setting(''app.user_id'', true), ''''))', rel);
  END LOOP;
END $$;
