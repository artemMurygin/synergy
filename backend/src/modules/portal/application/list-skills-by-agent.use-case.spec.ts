import { describe, expect, it, vi } from 'vitest';
import { Skill } from '../domain/skill';
import { SkillName } from '../domain/skill-name';
import { ListSkillsByAgentUseCase } from './list-skills-by-agent.use-case';
import type { Agent } from '../domain/agent';
import { createPortalFixture, type PortalFixture } from './test-doubles';

interface Setup extends PortalFixture {
    audit: Agent;
    tasks: Agent;
    add: (id: string, agentId: string, name: string) => Promise<Skill>;
    useCase: ListSkillsByAgentUseCase;
}

function setup(): Setup {
    const fx = createPortalFixture();
    fx.catalog.addProduct('control-center', 'Control Center');
    fx.catalog.addProduct('manager-helper', 'Manager Helper');
    const audit = fx.catalog.addAgent('manager-helper', 'audit', 'Аудит');
    const tasks = fx.catalog.addAgent('control-center', 'tasks', 'Задачи');
    const add = async (id: string, agentId: string, name: string): Promise<Skill> => {
        const skill = Skill.create({
            id,
            agentId,
            name: SkillName.of(name),
            now: fx.clock.now(),
        });
        await fx.skills.save(skill);
        return skill;
    };
    return { ...fx, audit, tasks, add, useCase: new ListSkillsByAgentUseCase(fx.skillQuery) };
}

describe('ListSkillsByAgentUseCase', () => {
    it('пустой набор: пустые группы и total 0', async () => {
        const { useCase } = setup();

        expect(await useCase.execute()).toEqual({ groups: [], total: 0 });
    });

    it('группирует по агентам в серверном порядке, считает total, добавляет nextStatuses', async () => {
        const { useCase, add, audit, tasks, skillQuery } = setup();
        await add('s1', tasks.id, 'Первый');
        await add('s2', audit.id, 'Второй');
        await add('s3', tasks.id, 'Третий');
        const listAll = vi.spyOn(skillQuery, 'listAll');

        const result = await useCase.execute();

        expect(listAll).toHaveBeenCalledTimes(1);
        expect(result.total).toBe(3);
        expect(result.groups.map((group) => group.agent.name)).toEqual(['Аудит', 'Задачи']);
        const group = result.groups[1];
        expect(group.agent).toEqual({ id: tasks.id, name: 'Задачи' });
        expect(group.products.map((product) => product.slug)).toEqual(['control-center']);
        expect(group.skills.map((skill) => skill.id)).toEqual(['s3', 's1']);
        expect(group.skills[0]?.nextStatuses).toEqual(['in_dev']);
    });
});
