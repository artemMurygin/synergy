import { Injectable } from '@nestjs/common';
import { SkillNotFoundError } from '../domain/errors';
import { RequestQuery } from '../domain/ports/request-query.port';
import { SkillQuery } from '../domain/ports/skill-query.port';
import { toSkillDetailView, type SkillDetailView } from './skill-view';

export interface GetSkillInput {
    skillId: string;
    roles: readonly string[];
}

/** Карточка навыка: заявки видит только `developer`, решение принимается здесь, а не на клиенте. */
@Injectable()
export class GetSkillUseCase {
    constructor(
        private readonly skillQuery: SkillQuery,
        private readonly requestQuery: RequestQuery,
    ) {}

    async execute(input: GetSkillInput): Promise<SkillDetailView> {
        const row = await this.skillQuery.findVisibleView(input.skillId);
        if (row === null) throw new SkillNotFoundError(input.skillId);
        const requests = input.roles.includes('developer')
            ? await this.requestQuery.listLinkedToSkill(row.id)
            : null;
        return toSkillDetailView(row, requests);
    }
}
