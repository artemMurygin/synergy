import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DocumentSkills } from '../../../interface/agent/document-skills';

function findSkillFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return findSkillFiles(path);
        return entry.name === 'SKILL.md' ? [path] : [];
    });
}

function frontmatterLines(text: string): string[] {
    const match = /^---\n([\s\S]*?)\n---/.exec(text);
    return match?.[1]?.split('\n') ?? [];
}

const QUOTED_VALUE = /^(".*"|'.*')$/;

describe('frontmatter скиллов', () => {
    const skillFiles = findSkillFiles(DocumentSkills.ROOT_DIR);

    it.each(skillFiles.map((file) => [relative(DocumentSkills.ROOT_DIR, file), file]))(
        '%s: name и description — однострочные значения без неэкранированного «: »',
        (_name, file) => {
            const lines = frontmatterLines(readFileSync(file, 'utf8'));
            const valueByKey = new Map(
                lines.map((line) => {
                    const separator = line.indexOf(': ');
                    return [line.slice(0, separator), line.slice(separator + 2)] as const;
                }),
            );
            for (const key of ['name', 'description']) {
                const value = valueByKey.get(key);
                expect(value, `нет ${key}`).toBeTruthy();
                if (value !== undefined && !QUOTED_VALUE.test(value)) {
                    expect(
                        value,
                        `${key}: двоеточие с пробелом нужно взять в кавычки`,
                    ).not.toContain(': ');
                }
            }
        },
    );
});
