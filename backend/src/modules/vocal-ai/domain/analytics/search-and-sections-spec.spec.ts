import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CALL_SECTIONS, CallSectionsSpec } from './call-sections-spec.value-object';
import { SearchSpec } from './search-spec.value-object';

describe('SearchSpec', () => {
    it('defaults: limit 20, offset 0, sort date desc, no includes', () => {
        const s = SearchSpec.create({});
        expect(s.limit).toBe(20);
        expect(s.offset).toBe(0);
        expect(s.include).toEqual([]);
        expect(s.sort).toEqual({ by: 'date', dir: 'desc' });
    });

    it('accepts known includes and sort', () => {
        const s = SearchSpec.create({
            include: ['tags', 'metrics', 'groups', 'summaries'],
            sort: { by: 'score', dir: 'asc' },
            limit: 100,
            offset: 40,
        });
        expect(s.include).toHaveLength(4);
        expect(s.sort.by).toBe('score');
    });

    it('rejects invalid values', () => {
        const bad = (p: unknown): void => {
            expect(() => SearchSpec.create(p as never)).toThrow(ArgumentInvalidError);
        };
        bad({ limit: 101 });
        bad({ limit: 0 });
        bad({ offset: -1 });
        bad({ include: ['transcript'] });
        bad({ sort: { by: 'duration', dir: 'asc' } });
        bad({ sort: { by: 'date', dir: 'up' } });
    });

    it('deduplicates includes', () => {
        expect(SearchSpec.create({ include: ['tags', 'tags'] }).include).toEqual(['tags']);
    });
});

describe('CallSectionsSpec', () => {
    it('раздел transcript не существует: отклоняется с перечнем допустимых', () => {
        expect(() => CallSectionsSpec.create({ sections: ['transcript' as never] })).toThrow(
            /main, metrics, groups, tags, summaries/,
        );
        expect(CALL_SECTIONS).toEqual(['main', 'metrics', 'groups', 'tags', 'summaries']);
    });

    it('спека не содержит объекта transcript', () => {
        expect(CallSectionsSpec.create({ sections: ['main'] })).not.toHaveProperty('transcript');
    });

    it('rejects unknown sections, dedups, defaults to main fields', () => {
        expect(() => CallSectionsSpec.create({ sections: ['foo' as never] })).toThrow(
            ArgumentInvalidError,
        );
        expect(CallSectionsSpec.create({ sections: ['tags', 'tags'] }).sections).toEqual(['tags']);
        expect(CallSectionsSpec.create({}).sections).toEqual(['main']);
    });
});
