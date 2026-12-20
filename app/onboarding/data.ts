import { z } from 'zod'
import { modes, profileSchema, types } from '../../lib/changes'

export const situations = [
  'Employed',
  'Unemployed',
  'Student',
  'First job',
  'Changing careers',
  'Returning to work',
] as const
export const levels = ['Getting started', 'Some experience', 'Experienced', 'Team leadership'] as const
export const availability = ['Daytime', 'Evenings', 'Nights', 'Weekends'] as const
const list = (n: number) => z.array(z.string().trim().min(1).max(80)).max(n)
const unique = (values: string[]) => new Set(values.map((v) => v.toLowerCase())).size === values.length

export const preferencesSchema = z.strictObject({
  currentTitle: z.string().trim().max(100),
  situation: z.enum(['', ...situations]),
  education: z.string().trim().max(100),
  experience: z.enum(['', ...levels]),
  roles: list(3).refine(unique),
  locations: list(4).refine(unique),
  modes: z.array(z.enum(modes)).max(modes.length).refine(unique),
  types: z.array(z.enum(types)).max(types.length).refine(unique),
  availability: z.array(z.enum(availability)).max(availability.length).refine(unique),
  preferPay: z.boolean(),
})
export const answersSchema = preferencesSchema.extend(profileSchema.shape)
export type Answers = z.infer<typeof answersSchema>
export const emptyAnswers: Answers = {
  currentTitle: '',
  situation: '',
  education: '',
  experience: '',
  headline: '',
  roles: [],
  skills: [],
  locations: [],
  modes: [],
  types: [],
  availability: [],
  preferPay: false,
}

const counter = z.int().min(0).max(2147483646)
export const setupMutation = z
  .strictObject({
    version: counter,
    revision: counter,
    step: z.int().min(0).max(4),
    complete: z.boolean(),
    answers: answersSchema,
  })
  .refine((data) => !data.complete || data.step === 4)
export type SetupMutation = z.infer<typeof setupMutation>
