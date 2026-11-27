import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { ArgumentInvalidError } from '../../../shared/errors';
import { CatalogName } from '../domain/catalog-name';
import { AgentNameTakenError, AgentNotFoundError, ProductNotFoundError } from '../domain/errors';
import { CatalogRepository } from '../domain/ports/catalog-repository.port';
import { toAgentView, type AgentView } from './agent-view';

export interface UpdateAgentInput {
    agentId: string;
    name?: string;
    productIds?: readonly string[];
}

/** Меняет название и/или набор продуктов агента; навыки, инструкция и архивная отметка не трогаются. */
@Injectable()
export class UpdateAgentUseCase {
    constructor(
        private readonly catalog: CatalogRepository,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    async execute(input: UpdateAgentInput): Promise<AgentView> {
        if (input.name === undefined && input.productIds === undefined) {
            throw new ArgumentInvalidError('Nothing to update: pass name or productIds');
        }
        const name = input.name === undefined ? null : CatalogName.of(input.name);
        const productIds = input.productIds === undefined ? null : [...new Set(input.productIds)];
        if (productIds !== null && productIds.length === 0) {
            throw new ArgumentInvalidError('Agent needs at least one product');
        }
        return this.transactions.run(async () => {
            const agent = await this.catalog.findAgentForUpdate(input.agentId);
            if (agent === null) throw new AgentNotFoundError(input.agentId);
            agent.ensureActive();
            let changed = false;
            if (name !== null) {
                const holder = await this.catalog.findAgentByName(name.key);
                if (holder !== null && holder.id !== agent.id) throw new AgentNameTakenError();
                changed = agent.rename(name) || changed;
            }
            if (productIds !== null) {
                const found = await this.catalog.findProductsByIds(productIds);
                const foundIds = new Set(found.map((product) => product.id));
                const missing = productIds.find((id) => !foundIds.has(id));
                if (missing !== undefined) throw new ProductNotFoundError(missing);
                changed = agent.replaceProducts(productIds) || changed;
            }
            if (changed) await this.catalog.saveAgent(agent);
            const products = await this.catalog.findProductsByIds(agent.productIds);
            return toAgentView(agent, products);
        });
    }
}
