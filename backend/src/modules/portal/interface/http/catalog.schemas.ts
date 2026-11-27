import { z } from 'zod';
import { MAX_CATALOG_NAME_LENGTH } from '../../domain/catalog-name';
import { MAX_PRODUCT_DEPARTMENTS } from '../../domain/product-access';

/** Id отдела — текст, не UUID. */
export const setProductDepartmentsSchema = z.object({
    departmentIds: z.array(z.string().trim().min(1).max(100)).max(MAX_PRODUCT_DEPARTMENTS),
});
export type SetProductDepartmentsBody = z.infer<typeof setProductDepartmentsSchema>;

const catalogName = z.string().trim().min(1).max(MAX_CATALOG_NAME_LENGTH);
const productIds = z.array(z.uuid()).min(1);

export const productNameSchema = z.object({ name: catalogName });
export type ProductNameBody = z.infer<typeof productNameSchema>;

export const createAgentSchema = z.object({ name: catalogName, productIds });
export type CreateAgentBody = z.infer<typeof createAgentSchema>;

export const updateAgentSchema = z
    .object({ name: catalogName.optional(), productIds: productIds.optional() })
    .refine((body) => body.name !== undefined || body.productIds !== undefined, {
        message: 'Pass name or productIds',
    });
export type UpdateAgentBody = z.infer<typeof updateAgentSchema>;
