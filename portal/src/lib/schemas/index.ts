import { z } from 'zod'

export const roleSchema = z.enum(['developer', 'admin'])
export type Role = z.infer<typeof roleSchema>

export const skillStatusSchema = z.enum(['planned', 'in_dev', 'testing', 'launched', 'rework'])
export type SkillStatus = z.infer<typeof skillStatusSchema>

export const requestStatusCodeSchema = z.enum(['new', 'under_review', 'rejected', ...skillStatusSchema.options])
export type RequestStatusCode = z.infer<typeof requestStatusCodeSchema>

export const frequencyPeriodSchema = z.enum(['day', 'week', 'month'])
export type FrequencyPeriod = z.infer<typeof frequencyPeriodSchema>

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int(),
    limit: z.number().int(),
    page: z.number().int()
  })
}

export const requestAttachmentSchema = z.object({
  fileId: z.string(),
  name: z.string(),
  mediaType: z.string(),
  kind: z.enum(['document', 'image']),
  sizeBytes: z.number().int(),
  status: z.enum(['active', 'deleted'])
})
export type RequestAttachment = z.infer<typeof requestAttachmentSchema>

/** One-time link to download an attachment of a request. */
export const downloadLinkSchema = z.object({ url: z.string(), expiresAt: z.string() })
export type DownloadLink = z.infer<typeof downloadLinkSchema>

/** Answer of `POST /files`; extra fields of the backend are ignored. */
export const storedFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  mediaType: z.string(),
  kind: z.enum(['recording', 'document', 'image']),
  sizeBytes: z.number().int()
})
export type StoredFile = z.infer<typeof storedFileSchema>

export const requestSchema = z.object({
  id: z.string(),
  title: z.string(),
  currentProcess: z.string(),
  desiredOutcome: z.string().nullable(),
  dataSources: z.string().nullable(),
  companyBenefit: z.string().nullable(),
  priorUsage: z.object({ used: z.boolean(), details: z.string().nullable() }).nullable(),
  attachments: z.array(requestAttachmentSchema),
  frequency: z.object({ count: z.number().int(), period: frequencyPeriodSchema }),
  minutesPerRun: z.number().int(),
  peopleCount: z.number().int(),
  status: z.object({ code: requestStatusCodeSchema, label: z.string() }),
  author: z.object({ id: z.string(), login: z.string(), fullName: z.string() }),
  reviewer: z.object({ id: z.string(), login: z.string(), fullName: z.string() }).nullable(),
  takenAt: z.string().nullable(),
  effortHours: z.number().nullable(),
  rejectReason: z.string().nullable(),
  skill: z.object({ id: z.string(), name: z.string(), description: z.string() }).nullable(),
  createdAt: z.string()
})
export type IdeaRequest = z.infer<typeof requestSchema>

export const productRefSchema = z.object({ id: z.string(), slug: z.string(), name: z.string() })
export type ProductRef = z.infer<typeof productRefSchema>

export const agentSchema = z.object({
  id: z.string(),
  name: z.string(),
  products: z.array(productRefSchema)
})
export type Agent = z.infer<typeof agentSchema>

export const skillSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  status: skillStatusSchema,
  agent: z.object({ id: z.string(), name: z.string() }),
  requestsCount: z.number().int(),
  createdAt: z.string(),
  statusChangedAt: z.string(),
  products: z.array(productRefSchema),
  nextStatuses: z.array(skillStatusSchema),
  archivedAt: z.string().nullable()
})
export type Skill = z.infer<typeof skillSchema>

export const linkedRequestSchema = z.object({
  id: z.string(),
  title: z.string(),
  author: z.object({ id: z.string(), login: z.string(), fullName: z.string() }),
  createdAt: z.string().datetime()
})
export type LinkedRequest = z.infer<typeof linkedRequestSchema>

/** `requests` is null for non-developers; the portal renders by `requests !== null`. */
export const skillDetailSchema = skillSchema.extend({ requests: z.array(linkedRequestSchema).nullable() })
export type SkillDetail = z.infer<typeof skillDetailSchema>

export const skillAgentGroupSchema = z.object({
  agent: z.object({ id: z.string(), name: z.string() }),
  products: z.array(productRefSchema),
  skills: z.array(skillSchema)
})
export type SkillAgentGroup = z.infer<typeof skillAgentGroupSchema>

export const skillsByAgentSchema = z.object({ groups: z.array(skillAgentGroupSchema), total: z.number().int() })
export type SkillsByAgent = z.infer<typeof skillsByAgentSchema>

export const agentStatusCodeSchema = z.enum(['working', 'in_development'])
export type AgentStatusCode = z.infer<typeof agentStatusCodeSchema>

export const departmentRefSchema = z.object({ id: z.string(), name: z.string() })
export type DepartmentRef = z.infer<typeof departmentRefSchema>

/** Catalog-only product reference: carries the departments the product is available to (reference label, not access control). */
export const catalogProductRefSchema = productRefSchema.extend({ departments: z.array(departmentRefSchema) })
export type CatalogProductRef = z.infer<typeof catalogProductRefSchema>

export const catalogSkillSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  status: skillStatusSchema,
  statusChangedAt: z.string(),
  nextStatuses: z.array(skillStatusSchema)
})
export type CatalogSkill = z.infer<typeof catalogSkillSchema>

export const catalogAgentSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: z.object({ code: agentStatusCodeSchema, label: z.string() }),
  products: z.array(catalogProductRefSchema),
  skills: z.array(catalogSkillSchema)
})
export type CatalogAgent = z.infer<typeof catalogAgentSchema>

export const catalogSchema = z.object({
  products: z.array(catalogProductRefSchema.extend({ agents: z.array(catalogAgentSchema) }))
})
export type Catalog = z.infer<typeof catalogSchema>
export type CatalogProduct = Catalog['products'][number]

export const archiveSchema = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      products: z.array(productRefSchema),
      skillsCount: z.number().int(),
      archivedAt: z.string()
    })
  ),
  skills: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      agent: z.object({ id: z.string(), name: z.string() }),
      products: z.array(productRefSchema),
      status: skillStatusSchema,
      archivedAt: z.string()
    })
  )
})
export type Archive = z.infer<typeof archiveSchema>

export const permissionSchema = z.enum([
  'tasks.read',
  'tasks.update',
  'tasks.delete',
  'tasks.create',
  'transcripts.read',
  'transcripts.update',
  'site_monitor.read',
  'catalog.edit'
])
export type Permission = z.infer<typeof permissionSchema>

export const permissionScopeSchema = z.enum(['own', 'department', 'subordinates', 'all'])
export type PermissionScope = z.infer<typeof permissionScopeSchema>

/** A permission with its scope; the scope is absent for permissions without one (tasks.create). */
export const permissionGrantSchema = z.object({
  permission: permissionSchema,
  scope: z.preprocess((v) => v ?? undefined, permissionScopeSchema.optional())
})
export type PermissionGrant = z.infer<typeof permissionGrantSchema>

/** The catalog grows on the backend: grants this build does not know are dropped instead of breaking /auth/me. */
const knownGrantsSchema = z.array(z.unknown()).transform((items) =>
  items.flatMap((item) => {
    const parsed = permissionGrantSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
)

export const profileSchema = z.object({
  id: z.string(),
  login: z.string(),
  mustChangePassword: z.boolean(),
  roles: z.array(roleSchema),
  fullName: z.string(),
  lastName: z.string().nullable(),
  firstName: z.string().nullable(),
  middleName: z.string().nullable(),
  position: z.string().nullable(),
  department: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** Effective permissions at the moment of the request; only for hiding actions, the backend decides. */
  permissions: knownGrantsSchema.optional()
})
export type Profile = z.infer<typeof profileSchema>
