import { Injectable } from '@nestjs/common';
import { SkillQuery } from '../domain/ports/skill-query.port';
import { toSkillView, type SkillAgentGroupView } from './skill-view';

export type { SkillAgentGroupView } from './skill-view';

/** Все видимые навыки, сгруппированные по агентам; порядок групп и навыков задаёт запрос. */
@Injectable()
export class ListSkillsByAgentUseCase {
    constructor(private readonly query: SkillQuery) {}

    async execute(): Promise<{ groups: SkillAgentGroupView[]; total: number }> {
        const rows = await this.query.listAll();
        const groups = new Map<string, SkillAgentGroupView>();
        for (const row of rows) {
            let group = groups.get(row.agent.id);
            if (group === undefined) {
                group = {
                    agent: { id: row.agent.id, name: row.agent.name },
                    products: row.products,
                    skills: [],
                };
                groups.set(row.agent.id, group);
            }
            group.skills.push(toSkillView(row));
        }
        return { groups: [...groups.values()], total: rows.length };
    }
}
