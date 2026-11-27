import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { ArgumentInvalidError } from '../../../shared/errors';
import { AgentNotFoundError, SkillNotFoundError } from '../domain/errors';
import { CatalogRepository } from '../domain/ports/catalog-repository.port';
import { SkillQuery } from '../domain/ports/skill-query.port';
import { SkillRepository } from '../domain/ports/skill-repository.port';
import { SkillName } from '../domain/skill-name';
import { toSkillView, type SkillView } from './skill-view';

export interface UpdateSkillInput {
    skillId: string;
    name?: string;
    description?: string;
}

/** Меняет название и/или описание навыка; статус и `launchedAt` не трогаются. */
@Injectable()
export class UpdateSkillUseCase {
    constructor(
        private readonly skills: SkillRepository,
        private readonly catalog: CatalogRepository,
        private readonly query: SkillQuery,
        private readonly transactions: TransactionRunnerPort,
    ) {}

    async execute(input: UpdateSkillInput): Promise<SkillView> {
        if (input.name === undefined && input.description === undefined) {
            throw new ArgumentInvalidError('Nothing to update: pass name or description');
        }
        const name = input.name === undefined ? null : SkillName.of(input.name);
        await this.transactions.run(async () => {
            const skill = await this.skills.findForUpdate(input.skillId);
            if (skill === null) throw new SkillNotFoundError(input.skillId);
            skill.ensureEditable();
            const owner = await this.catalog.findAgentForShare(skill.agentId);
            if (owner === null) throw new AgentNotFoundError(skill.agentId);
            owner.ensureActive();
            let changed = false;
            if (name !== null) changed = skill.rename(name) || changed;
            if (input.description !== undefined) {
                changed = skill.describe(input.description) || changed;
            }
            if (changed) await this.skills.saveDetails(skill);
        });
        const view = await this.query.findView(input.skillId);
        if (view === null) throw new Error(`Skill ${input.skillId} disappeared after save`);
        return toSkillView(view);
    }
}
