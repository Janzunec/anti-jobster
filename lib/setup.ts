import { z } from 'zod'
import { asSeeker, Conflict } from './store'
import { profileSchema } from './changes'
import {
  answersSchema,
  emptyAnswers,
  preferencesSchema,
  setupMutation,
  type Answers,
  type SetupMutation,
} from '../app/onboarding/data'

export { emptyAnswers, setupMutation, type Answers, type SetupMutation }
export type SetupData = Answers & {
  shouldOnboard: boolean
  completed: boolean
  step: number
  version: number
  revision: number
  draft: Answers | null
}

export const defaultSetup: SetupData = {
  ...emptyAnswers,
  shouldOnboard: true,
  completed: false,
  step: 0,
  version: 0,
  revision: 0,
  draft: null,
}

const draftSchema = z.strictObject({ answers: answersSchema, base: profileSchema })
type Row = {
  headline: string
  skills: string[]
  revision: number
  step: number | null
  version: number | null
  draft: unknown
  preferences: unknown
}
function unpack(row: Row): SetupData {
  const { headline, skills, revision } = row
  const completed = row.preferences != null
  // Pre-onboarding accounts have a revision from their last normal write.
  // Draft-only accounts keep revision zero and resume before the deck.
  const shouldOnboard = !completed && revision === 0
  const saved = row.draft == null ? null : draftSchema.parse(row.draft)
  const draft = saved?.answers ?? null
  if (draft && saved) {
    // A profile edit in the main app after a draft wins over stale fields.
    if (saved.base.headline !== headline) draft.headline = headline
    if (JSON.stringify(saved.base.skills) !== JSON.stringify(skills)) draft.skills = skills
  }
  return {
    ...emptyAnswers,
    ...(completed ? preferencesSchema.parse(row.preferences) : {}),
    headline,
    skills,
    revision,
    completed,
    shouldOnboard,
    version: row.version ?? 0,
    step: row.step ?? (shouldOnboard ? 0 : 1),
    draft,
  }
}

export function loadSetup(userId: string): Promise<SetupData> {
  return asSeeker(userId, async (tx) => {
    const [row] = await tx.$queryRaw<Row[]>`
      SELECT s."headline", s."skills", s."revision", o."step", o."version", o."draft", o."preferences"
      FROM "Seeker" s LEFT JOIN "SeekerSetup" o ON o."userId" = s."userId"
      WHERE s."userId" = ${userId}`
    return row ? unpack(row) : defaultSetup
  })
}

export function saveSetup(userId: string, input: SetupMutation): Promise<SetupData> {
  const { answers, step, complete, revision, version } = setupMutation.parse(input)
  const { headline, skills, ...preferences } = answers
  return asSeeker(userId, async (tx) => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended(${'card:' + userId},0))`
    // Serialize all setup/state writers on their own seeker row, even the
    // initial two requests from different tabs of a brand new account.
    if (!version && !revision) await tx.seeker.createMany({ data: [{ userId }], skipDuplicates: true })
    const [owner] = await tx.$queryRaw<Pick<Row, 'headline' | 'skills' | 'revision'>[]>`
      SELECT headline, skills, revision FROM "Seeker" WHERE "userId"=${userId} FOR UPDATE`
    if (!owner || owner.revision !== revision) throw new Conflict()
    const { headline: oldTitle, skills: oldSkills } = owner
    const base = { headline: oldTitle, skills: oldSkills }
    const draft = complete ? null : JSON.stringify({ answers, base })
    const payload = complete ? JSON.stringify(preferences) : null
    const [setup] = await tx.$queryRaw<Pick<Row, 'version' | 'step' | 'draft' | 'preferences'>[]>`
      INSERT INTO "SeekerSetup" ("userId","version","step","draft","preferences")
      SELECT ${userId}, 1, ${step}::smallint, ${draft}::jsonb, ${payload}::jsonb
      WHERE ${version} = 0 OR EXISTS (SELECT 1 FROM "SeekerSetup" WHERE "userId"=${userId})
      ON CONFLICT ("userId") DO UPDATE SET
        "version" = "SeekerSetup"."version" + 1,
        "step" = EXCLUDED."step",
        "draft" = EXCLUDED."draft",
        "preferences" = COALESCE(EXCLUDED."preferences", "SeekerSetup"."preferences"),
        "updatedAt" = now()
      WHERE "SeekerSetup"."version" = ${version}
      RETURNING "version","step","draft","preferences"`
    if (!setup) throw new Conflict()
    if (!complete) return unpack({ ...owner, ...setup })
    const updated = await tx.seeker.update({
      where: { userId },
      data: { headline, skills, revision: { increment: 1 }, lastRequest: null },
      select: { headline: true, skills: true, revision: true },
    })
    return unpack({ ...updated, ...setup })
  })
}
