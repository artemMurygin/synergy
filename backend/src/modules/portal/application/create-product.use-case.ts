import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { CatalogName } from '../domain/catalog-name';
import { CatalogEntryCreator } from './catalog-entry-creator';
import { toProductView, type ProductView } from './product-view';

export interface CreateProductInput {
    name: string;
}

@Injectable()
export class CreateProductUseCase {
    constructor(
        private readonly creator: CatalogEntryCreator,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    async execute(input: CreateProductInput): Promise<ProductView> {
        const name = CatalogName.of(input.name);
        const product = await this.transactions.run(() => this.creator.createProduct(name));
        return toProductView(product);
    }
}
