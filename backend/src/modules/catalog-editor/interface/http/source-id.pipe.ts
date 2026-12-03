import { Injectable, type PipeTransform } from '@nestjs/common';
import { CatalogIdInvalidError } from '../../../price-policy-rag/domain/errors';
import { CatalogIdFormatError, parseCatalogId } from '../../../price-policy-rag/domain/catalog-id';

/** `ПРГ-NNNN` / `КРС-NNNN`; иначе 400 `CATALOG_ID_INVALID`. */
@Injectable()
export class SourceIdPipe implements PipeTransform<string, string> {
    transform(raw: string): string {
        try {
            return parseCatalogId(raw).sourceId;
        } catch (error) {
            if (error instanceof CatalogIdFormatError) throw new CatalogIdInvalidError(raw);
            throw error;
        }
    }
}
