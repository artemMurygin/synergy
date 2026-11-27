import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { CatalogName } from '../domain/catalog-name';
import { ProductNameTakenError, ProductNotFoundError } from '../domain/errors';
import { CatalogRepository } from '../domain/ports/catalog-repository.port';
import { toProductView, type ProductView } from './product-view';

export interface UpdateProductInput {
    productId: string;
    name: string;
}

@Injectable()
export class UpdateProductUseCase {
    constructor(
        private readonly catalog: CatalogRepository,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    async execute(input: UpdateProductInput): Promise<ProductView> {
        const name = CatalogName.of(input.name);
        return this.transactions.run(async () => {
            const product = await this.catalog.findProductForUpdate(input.productId);
            if (product === null) throw new ProductNotFoundError(input.productId);
            const holder = await this.catalog.findProductByName(name.key);
            if (holder !== null && holder.id !== product.id) throw new ProductNameTakenError();
            if (product.rename(name)) await this.catalog.saveProduct(product);
            return toProductView(product);
        });
    }
}
