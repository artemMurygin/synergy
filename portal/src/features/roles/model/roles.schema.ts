import { z } from 'zod'
import { permissionGrantSchema, permissionSchema, type PermissionGrant } from '@/lib/schemas'

export const roleSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullish().transform((v) => v ?? ''),
  system: z.boolean(),
  grants: z.array(permissionGrantSchema),
  employeeCount: z.number().int()
})
export type Role = z.infer<typeof roleSchema>

export const rolesAnswerSchema = z.array(roleSchema)

export const permissionCatalogItemSchema = z.object({
  permission: permissionSchema,
  description: z.string(),
  scoped: z.boolean()
})
export type PermissionCatalogItem = z.infer<typeof permissionCatalogItemSchema>

export const permissionsCatalogSchema = z.array(permissionCatalogItemSchema)

export interface RoleInput {
  name: string
  description: string
  grants: PermissionGrant[]
}
