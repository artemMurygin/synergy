import { describe, expect, it } from 'vitest';

import { createSequentialIdGenerator } from './test-doubles';
import { OrganisationRegistry } from './organisation-registry';

function createRegistry(): OrganisationRegistry {
    return new OrganisationRegistry(createSequentialIdGenerator());
}

describe('OrganisationRegistry', () => {
    it('одно имя из двух листов даёт одну организацию', () => {
        const registry = createRegistry();
        const fromPrograms = registry.idOf('Синергия');
        const fromCourses = registry.idOf('  Синергия ');
        expect(fromPrograms).not.toBeNull();
        expect(fromCourses).toBe(fromPrograms);
        expect(registry.rows()).toHaveLength(1);
    });

    it('пустое имя даёт null', () => {
        const registry = createRegistry();
        expect(registry.idOf('   ')).toBeNull();
        expect(registry.rows()).toEqual([]);
    });

    it('строки идут в порядке появления', () => {
        const registry = createRegistry();
        registry.idOf('Б');
        registry.idOf('А');
        registry.idOf('Б');
        expect(registry.rows().map((row) => row.name)).toEqual(['Б', 'А']);
    });

    it('setNotes хранит первый текст, одинаковый повтор не даёт предупреждений', () => {
        const registry = createRegistry();
        registry.setNotes('Синергия', 'О вузе');
        registry.setNotes('Синергия', 'О вузе');
        expect(registry.rows()[0]?.notes).toBe('О вузе');
        expect(registry.warnings()).toEqual([]);
    });

    it('разные «О вузе»: первый текст и предупреждение org_about', () => {
        const registry = createRegistry();
        registry.setNotes('Синергия', 'Первый');
        registry.setNotes('Синергия', 'Второй');
        expect(registry.rows()[0]?.notes).toBe('Первый');
        expect(registry.warnings()).toEqual([
            { kind: 'org_about', value: 'Синергия', sourceIds: [] },
        ]);
    });

    it('setNotes создаёт организацию и игнорирует пустой текст', () => {
        const registry = createRegistry();
        registry.setNotes('Синергия', '  ');
        const rows = registry.rows();
        expect(rows).toHaveLength(1);
        expect(rows[0]?.name).toBe('Синергия');
        expect(rows[0]?.notes).toBeNull();
    });
});
