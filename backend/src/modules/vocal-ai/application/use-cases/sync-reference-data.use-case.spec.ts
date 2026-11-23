import { describe, expect, it, vi } from 'vitest';
import type { Mock, MockInstance } from 'vitest';
import { PinoLogger } from 'nestjs-pino';
import { ProjectReferenceSnapshot } from '../../domain/entities/reference/project-reference-snapshot';
import { ReferenceCampaign } from '../../domain/entities/reference/reference-campaign.entity';
import { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import { type ReferenceRepositoryPort } from '../../domain/ports/reference-repository.port';
import { type VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';
import { ProjectSettings } from '../../domain/value-objects/project-settings.value-object';
import { SyncReferenceDataUseCase } from './sync-reference-data.use-case';

function createProject(projectId: string, spaceId: number | null = 10): ReferenceProject {
    return ReferenceProject.create({
        projectId,
        spaceId,
        title: `Project ${projectId}`,
        description: null,
        totalCalls: null,
        isActive: true,
        settings: new ProjectSettings({
            isChecklistActive: true,
            connectionId: null,
            connectionTitle: null,
            fieldTitles: {
                field1: null,
                field2: null,
                field3: null,
                field4: null,
                field5: null,
                field6: null,
                fieldAi: null,
            },
            minMetricScore: 0,
            maxMetricScore: 10,
            problemCall: { mode: 'none', threshold: null, unit: 'percent' },
        }),
    });
}

function createSnapshot(projectId: string): ProjectReferenceSnapshot {
    return ProjectReferenceSnapshot.create({
        project: createProject(projectId),
        metricGroups: [],
        metrics: [],
        tags: [],
        summaryTypes: [],
    });
}

interface Fixture {
    gateway: {
        listCampaigns: Mock<VocalAiGatewayPort['listCampaigns']>;
        listSpaces: Mock<VocalAiGatewayPort['listSpaces']>;
        listProjects: Mock<VocalAiGatewayPort['listProjects']>;
        getProjectReference: Mock<VocalAiGatewayPort['getProjectReference']>;
    };
    repository: {
        saveHierarchy: Mock<ReferenceRepositoryPort['saveHierarchy']>;
        saveProjectSnapshot: Mock<ReferenceRepositoryPort['saveProjectSnapshot']>;
        isProjectReferenceSynced: Mock<ReferenceRepositoryPort['isProjectReferenceSynced']>;
    };
    useCase: SyncReferenceDataUseCase;
    warn: MockInstance;
}

function createFixture(): Fixture {
    const campaign = ReferenceCampaign.create({ campaignId: 1, title: 'Campaign' });
    const space = ReferenceSpace.create({
        spaceId: 10,
        campaignId: 1,
        title: 'Space',
        description: null,
        createdAt: null,
        isActive: true,
    });
    const gateway = {
        listCampaigns: vi.fn<VocalAiGatewayPort['listCampaigns']>().mockResolvedValue([campaign]),
        listSpaces: vi.fn<VocalAiGatewayPort['listSpaces']>().mockResolvedValue([space]),
        listProjects: vi
            .fn<VocalAiGatewayPort['listProjects']>()
            .mockResolvedValue([createProject('p1'), createProject('p2')]),
        getProjectReference: vi
            .fn<VocalAiGatewayPort['getProjectReference']>()
            .mockImplementation((projectId) => Promise.resolve(createSnapshot(projectId))),
    };
    const repository = {
        saveHierarchy: vi
            .fn<ReferenceRepositoryPort['saveHierarchy']>()
            .mockResolvedValue(undefined),
        saveProjectSnapshot: vi
            .fn<ReferenceRepositoryPort['saveProjectSnapshot']>()
            .mockResolvedValue(undefined),
        isProjectReferenceSynced: vi.fn<ReferenceRepositoryPort['isProjectReferenceSynced']>(),
    };
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const warn = vi.spyOn(logger, 'warn');
    const useCase = new SyncReferenceDataUseCase(
        gateway as unknown as VocalAiGatewayPort,
        repository,
        logger,
    );
    return { gateway, repository, useCase, warn };
}

describe('SyncReferenceDataUseCase', () => {
    it('saves the hierarchy first, then the snapshot of every project', async () => {
        const { gateway, repository, useCase } = createFixture();

        const result = await useCase.execute(['p1', 'p2']);

        expect(repository.saveHierarchy).toHaveBeenCalledTimes(1);
        const [campaigns, spaces, projects] = repository.saveHierarchy.mock.calls[0];
        expect(campaigns.map((c) => c.campaignId)).toEqual([1]);
        expect(spaces.map((s) => s.spaceId)).toEqual([10]);
        expect(projects.map((p) => p.projectId)).toEqual(['p1', 'p2']);
        expect(gateway.listSpaces).toHaveBeenCalledWith(1);
        expect(gateway.listProjects).toHaveBeenCalledWith(10);
        expect(repository.saveHierarchy.mock.invocationCallOrder[0]).toBeLessThan(
            repository.saveProjectSnapshot.mock.invocationCallOrder[0],
        );
        expect(repository.saveProjectSnapshot).toHaveBeenCalledTimes(2);
        expect(result).toEqual({ syncedProjects: ['p1', 'p2'], failedProjects: [] });
    });

    it('logs a failing project, reports it in failedProjects and continues with the rest', async () => {
        const { gateway, repository, useCase, warn } = createFixture();
        gateway.getProjectReference.mockImplementation((projectId) =>
            projectId === 'p1'
                ? Promise.reject(new Error('boom'))
                : Promise.resolve(createSnapshot(projectId)),
        );

        const result = await useCase.execute(['p1', 'p2']);

        expect(result).toEqual({ syncedProjects: ['p2'], failedProjects: ['p1'] });
        expect(repository.saveProjectSnapshot).toHaveBeenCalledTimes(1);
        expect(repository.saveProjectSnapshot.mock.calls[0][0].project.projectId).toBe('p2');
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('treats a failed snapshot save as a project failure', async () => {
        const { repository, useCase } = createFixture();
        repository.saveProjectSnapshot.mockRejectedValueOnce(new Error('db down'));

        const result = await useCase.execute(['p1', 'p2']);

        expect(result).toEqual({ syncedProjects: ['p2'], failedProjects: ['p1'] });
    });

    it('does nothing for an empty project list besides the hierarchy', async () => {
        const { gateway, useCase } = createFixture();

        const result = await useCase.execute([]);

        expect(gateway.getProjectReference).not.toHaveBeenCalled();
        expect(result).toEqual({ syncedProjects: [], failedProjects: [] });
    });
});
