import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { ArgumentInvalidError } from '../../../shared/errors';
import { CatalogName } from '../domain/catalog-name';
import { ProductNotFoundError } from '../domain/errors';
import { CatalogRepository } from '../domain/ports/catalog-repository.port';
import { toAgentView, type AgentView } from './agent-view';
import { CatalogEntryCreator } from './catalog-entry-creator';

export interface CreateAgentInput {
    name: string;
    productIds: readonly string[];
}

@Injectable()
export class CreateAgentUseCase {
    constructor(
        private readonly catalog: CatalogRepository,
        private readonly creator: CatalogEntryCreator,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    async execute(input: CreateAgentInput): Promise<AgentView> {
        const name = CatalogName.of(input.name);
        const productIds = [...new Set(input.productIds)];
        if (productIds.length === 0) {
            throw new ArgumentInvalidError('Agent needs at least one product');
        }
        return this.transactions.run(async () => {
            const products = await this.catalog.findProductsByIds(productIds);
            const foundIds = new Set(products.map((product) => product.id));
            const missing = productIds.find((id) => !foundIds.has(id));
            if (missing !== undefined) throw new ProductNotFoundError(missing);
            const agent = await this.creator.createAgent(name, productIds);
            return toAgentView(agent, products);
        });
    }
}
