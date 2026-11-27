import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { Agent } from './agent';
import { CatalogName } from './catalog-name';
import { AgentArchivedError } from './errors';

const T0 = new Date('2026-01-01T10:00:00Z');
const T1 = new Date('2026-01-02T10:00:00Z');
const T2 = new Date('2026-01-03T10:00:00Z');

function newAgent(): Agent {
    return Agent.create({
        id: 'a1',
        slug: 'assistant',
        name: 'Ассистент',
        productIds: ['p1', 'p2'],
        now: T0,
    });
}

describe('Agent', () => {
    it('is created active with product ids', () => {
        const agent = newAgent();
        expect(agent.slug).toBe('assistant');
        expect(agent.name).toBe('Ассистент');
        expect(agent.productIds).toEqual(['p1', 'p2']);
        expect(agent.archivedAt).toBeNull();
        expect(agent.createdAt).toEqual(T0);
    });

    it('rejects an empty product list', () => {
        expect(() =>
            Agent.create({ id: 'a1', slug: 's', name: 'N', productIds: [], now: T0 }),
        ).toThrow(ArgumentInvalidError);
        expect(() =>
            Agent.restore({
                id: 'a1',
                slug: 's',
                name: 'N',
                productIds: [],
                archivedAt: null,
                createdAt: T0,
                updatedAt: T0,
            }),
        ).toThrow(ArgumentInvalidError);
    });

    it('archive and restore are idempotent', () => {
        const agent = newAgent();
        expect(agent.restore()).toBe(false);
        expect(agent.archive(T1)).toBe(true);
        expect(agent.archivedAt).toEqual(T1);
        expect(agent.archive(T2)).toBe(false);
        expect(agent.archivedAt).toEqual(T1);
        expect(agent.restore()).toBe(true);
        expect(agent.archivedAt).toBeNull();
        expect(agent.restore()).toBe(false);
    });

    it('ensureActive throws only for an archived agent', () => {
        const agent = newAgent();
        expect(() => {
            agent.ensureActive();
        }).not.toThrow();
        agent.archive(T1);
        expect(() => {
            agent.ensureActive();
        }).toThrow(AgentArchivedError);
    });

    it('restores from storage', () => {
        const agent = Agent.restore({
            id: 'a1',
            slug: 's',
            name: 'N',
            productIds: ['p1'],
            archivedAt: T1,
            createdAt: T0,
            updatedAt: T1,
        });
        expect(agent.archivedAt).toEqual(T1);
        expect(agent.productIds).toEqual(['p1']);
    });
});

function storedAgent(name: string): Agent {
    return Agent.restore({
        id: 'a1',
        slug: 's',
        name,
        productIds: ['p1'],
        archivedAt: null,
        createdAt: T0,
        updatedAt: T0,
    });
}

describe('Agent.rename', () => {
    it('changes the name, keeps slug and archivedAt, and reports the change', () => {
        const agent = newAgent();
        expect(agent.rename(CatalogName.of('  Новый '))).toBe(true);
        expect(agent.name).toBe('Новый');
        expect(agent.slug).toBe('assistant');
        expect(agent.archivedAt).toBeNull();
    });

    it('reports no change for the same name and does not touch', () => {
        const agent = storedAgent('Ассистент');
        expect(agent.rename(CatalogName.of('Ассистент'))).toBe(false);
        expect(agent.updatedAt).toEqual(T0);
    });

    it('touches on change', () => {
        const agent = storedAgent('A');
        agent.rename(CatalogName.of('B'));
        expect(agent.updatedAt.getTime()).toBeGreaterThan(T0.getTime());
    });

    it('throws for an archived agent', () => {
        const agent = newAgent();
        agent.archive(T1);
        expect(() => agent.rename(CatalogName.of('X'))).toThrow(AgentArchivedError);
    });
});

describe('Agent.replaceProducts', () => {
    it('replaces products collapsing duplicates', () => {
        const agent = newAgent();
        expect(agent.replaceProducts(['p3', 'p3', 'p1'])).toBe(true);
        expect([...agent.productIds].sort()).toEqual(['p1', 'p3']);
        expect(agent.slug).toBe('assistant');
    });

    it('reports no change for the same set in another order', () => {
        const agent = storedAgent('A');
        expect(agent.replaceProducts(['p1', 'p1'])).toBe(false);
        expect(agent.updatedAt).toEqual(T0);
        const two = newAgent();
        expect(two.replaceProducts(['p2', 'p1', 'p2'])).toBe(false);
    });

    it('rejects an empty set', () => {
        const agent = newAgent();
        expect(() => agent.replaceProducts([])).toThrow(ArgumentInvalidError);
        expect(agent.productIds).toEqual(['p1', 'p2']);
    });

    it('throws for an archived agent', () => {
        const agent = newAgent();
        agent.archive(T1);
        expect(() => agent.replaceProducts(['p9'])).toThrow(AgentArchivedError);
    });
});
