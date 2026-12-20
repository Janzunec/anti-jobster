import { z } from 'zod'
import type { Change, State, Job } from './types'
export const modes = ['Remote', 'Hybrid', 'On-site'] as const
export const types = ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary'] as const
export const stages = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'] as const
const jobId = z
  .string()
  .regex(/^[a-z0-9]+-[a-zA-Z0-9-]+$/)
  .max(128)
export const filterSchema = z.strictObject({
  query: z.string().trim().max(120),
  location: z.string().trim().max(120),
  modes: z.array(z.enum(modes)).max(3),
  types: z.array(z.enum(types)).max(5),
  exclude: z.string().trim().max(240),
  hasSalary: z.boolean(),
  learn: z.boolean(),
})
export const profileSchema = z.strictObject({
  headline: z.string().trim().max(100),
  skills: z.array(z.string().trim().min(1).max(50)).max(24),
})
export const mutation = z.strictObject({
  requestId: z.uuid().optional(),
  revision: z.number().int().min(0).max(2147483646),
  change: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('choose'), jobId, choice: z.enum(['pass', 'save', 'clear']) }),
    z.strictObject({
      kind: z.literal('track'),
      jobId,
      stage: z.enum([...stages, 'clear']),
      notes: z.string().max(2000),
    }),
    z.strictObject({ kind: z.literal('profile'), profile: profileSchema }),
    z.strictObject({ kind: z.literal('filters'), filters: filterSchema }),
    z.strictObject({ kind: z.literal('resetPasses') }),
  ]),
})

export function reduceChange(old: State, c: Change, job?: Job): State {
  const state = { ...old, revision: old.revision + 1 }
  switch (c.kind) {
    case 'filters':
      state.filters = c.filters
      break
    case 'profile':
      state.profile = c.profile
      break
    case 'resetPasses':
      state.decisions = state.decisions.filter((d) => d.choice !== 'pass')
      break
    case 'choose': {
      state.decisions = old.decisions.filter((d) => d.jobId !== c.jobId)
      if (c.choice !== 'clear')
        state.decisions.unshift({
          jobId: c.jobId,
          choice: c.choice,
          snapshot: c.choice === 'save' ? job! : null,
        })
      break
    }
    case 'track': {
      const current = old.applications.find((a) => a.jobId === c.jobId)
      state.applications = old.applications.filter((a) => a.jobId !== c.jobId)
      if (c.stage !== 'clear')
        state.applications.unshift({
          jobId: c.jobId,
          stage: c.stage,
          notes: c.notes,
          snapshot: job!,
          createdAt: current?.createdAt ?? new Date().toISOString(),
        })
    }
  }
  return state
}
