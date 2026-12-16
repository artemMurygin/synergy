import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
        expect(DocumentSkills.sourcesFor('files', true)).toEqual(['/files', '/brand', '/scripts']);
    });

    it('presentations: источники /presentations и /scripts при включённом запуске', () => {
        expect(DocumentSkills.sourcesFor('presentations', true)).toEqual([
            '/presentations',
            '/brand',
            '/scripts',
        ]);
    });

    it('без /scripts при выключенном запуске', () => {
        expect(DocumentSkills.sourcesFor('files', false)).toEqual(['/files', '/brand']);
        expect(DocumentSkills.sourcesFor('presentations', false)).toEqual([
            '/presentations',
            '/brand',
        ]);
    });

    it('brand/brand-style обязателен и при выключенных скриптах; без него падает с именем скилла', () => {
        expect(DocumentSkills.requiredSkills(false)).toContain('brand/brand-style');
        expect(DocumentSkills.requiredSkills(true)).toContain('brand/brand-style');
        const dir = mkdtempSync(join(tmpdir(), 'skills-'));
        try {
            cpSync(DocumentSkills.ROOT_DIR, dir, { recursive: true });
            rmSync(join(dir, 'brand'), { recursive: true, force: true });
            expect(() => {
                assertSkillsPresent(dir, DocumentSkills.requiredSkills(false));
            }).toThrow(/brand\/brand-style/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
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
