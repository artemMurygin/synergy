import { describe, expect, it, vi } from 'vitest';
import { SkillNotFoundError } from '../domain/errors';
import { EffortHours } from '../domain/effort-hours';
import { Frequency } from '../domain/frequency';
import { IdeaRequest } from '../domain/idea-request';
import { RequestTitle } from '../domain/request-title';
import { Skill } from '../domain/skill';
import { SkillName } from '../domain/skill-name';
import { GetSkillUseCase } from './get-skill.use-case';
import type { Agent } from '../domain/agent';
import { createPortalFixture, sampleIdeaFields, type PortalFixture } from './test-doubles';

interface Setup extends PortalFixture {
    agent: Agent;
    skill: Skill;
    useCase: GetSkillUseCase;
}

async function setup(): Promise<Setup> {
    const fx = createPortalFixture();
    fx.catalog.addProduct('control-center', 'Control Center');
    const agent = fx.catalog.addAgent('control-center', 'tasks', 'Задачи');
    const skill = Skill.create({
        id: 'skill-1',
        agentId: agent.id,
        name: SkillName.of('Напоминания'),
        now: fx.clock.now(),
    });
    await fx.skills.save(skill);
    for (const [id, minutes] of [
        ['r1', 1],
        ['r2', 2],
    ] as const) {
        const request = IdeaRequest.create({
            id,
            authorId: 'u',
            title: RequestTitle.of(`Заявка ${id}`),
            ...sampleIdeaFields(),
            frequency: Frequency.of(1, 'day'),
            minutesPerRun: 1,
            peopleCount: 1,
            now: new Date(Date.UTC(2026, 0, minutes)),
        });
        request.take('dev', new Date());
        request.accept(skill.id, EffortHours.of(8), 'dev', new Date());
        await fx.requests.save(request);
    }
    const useCase = new GetSkillUseCase(fx.skillQuery, fx.requestQuery);
    return { ...fx, agent, skill, useCase };
}

describe('GetSkillUseCase', () => {
    it('сотруднику: requests null, счётчик заявок есть, listLinkedToSkill не вызывается', async () => {
        const { useCase, skill, requestQuery } = await setup();
        const spy = vi.spyOn(requestQuery, 'listLinkedToSkill');

        const view = await useCase.execute({ skillId: skill.id, roles: ['employee'] });

        expect(view.requests).toBeNull();
        expect(view.linkedRequestCount).toBe(2);
        expect(view.nextStatuses).toEqual(['in_dev']);
        expect(spy).not.toHaveBeenCalled();
    });

    it('разработчику: обе привязанные заявки, новые первыми', async () => {
        const { useCase, skill } = await setup();

        const view = await useCase.execute({ skillId: skill.id, roles: ['employee', 'developer'] });

        expect(view.requests?.map((request) => request.id)).toEqual(['r2', 'r1']);
        expect(view.linkedRequestCount).toBe(2);
    });

    it('архивный навык: SkillNotFoundError', async () => {
        const { useCase, skill, skills, clock } = await setup();
        skill.archive(clock.now());
        await skills.save(skill);

        await expect(
            useCase.execute({ skillId: skill.id, roles: ['developer'] }),
        ).rejects.toBeInstanceOf(SkillNotFoundError);
    });

    it('несуществующий навык: SkillNotFoundError', async () => {
        const { useCase } = await setup();

        await expect(useCase.execute({ skillId: 'nope', roles: [] })).rejects.toBeInstanceOf(
            SkillNotFoundError,
        );
    });
});
