import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertSkillsPresent } from '../../../../../shared/agent-skills';
import { DocumentSkills } from '../../../interface/agent/document-skills';

describe('DocumentSkills', () => {
    it('корень скиллов лежит рядом с модулем: interface/agent/skills', () => {
        expect(DocumentSkills.ROOT_DIR).toBe(join(__dirname, '../../../interface/agent/skills'));
        expect(existsSync(DocumentSkills.ROOT_DIR)).toBe(true);
    });

    it('files: источники /files и /scripts при включённом запуске', () => {
        expect(DocumentSkills.sourcesFor('files', true)).toEqual(['/files', '/scripts']);
    });

    it('presentations: источники /presentations и /scripts при включённом запуске', () => {
        expect(DocumentSkills.sourcesFor('presentations', true)).toEqual([
            '/presentations',
            '/scripts',
        ]);
    });

    it('без /scripts при выключенном запуске', () => {
        expect(DocumentSkills.sourcesFor('files', false)).toEqual(['/files']);
        expect(DocumentSkills.sourcesFor('presentations', false)).toEqual(['/presentations']);
    });

    it('обязательные скиллы присутствуют на диске; список зависит от запуска', () => {
        const withScripts = DocumentSkills.requiredSkills(true);
        expect(withScripts).toEqual(
            expect.arrayContaining([
                'files/spreadsheet-design',
                'files/document-design',
                'presentations/presentation-design',
                'scripts/office-scripts',
            ]),
        );
        expect(() => {
            assertSkillsPresent(DocumentSkills.ROOT_DIR, withScripts);
        }).not.toThrow();
        expect(DocumentSkills.requiredSkills(false).some((p) => p.startsWith('scripts/'))).toBe(
            false,
        );
    });
});
