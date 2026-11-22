import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CallSectionsSpec } from './call-sections-spec.value-object';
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
    it('defaults: window 2, mode full when sections has transcript', () => {
        const s = CallSectionsSpec.create({ sections: ['transcript'] });
        expect(s.transcript).toEqual({ mode: 'full', window: 2 });
        expect(s.sections).toEqual(['transcript']);
    });

    it('around_metric requires metricId', () => {
        const bad = (): CallSectionsSpec =>
            CallSectionsSpec.create({
                sections: ['transcript'],
                transcript: { mode: 'around_metric' },
            });
        expect(bad).toThrow(ArgumentInvalidError);
        const s = CallSectionsSpec.create({
            sections: ['transcript'],
            transcript: { mode: 'around_metric', metricId: 'm1', window: 3 },
        });
        expect(s.transcript.metricId).toBe('m1');
        expect(s.transcript.window).toBe(3);
    });

    it('around_query requires non-empty query', () => {
        expect(() =>
            CallSectionsSpec.create({
                sections: ['transcript'],
                transcript: { mode: 'around_query', query: '  ' },
            }),
        ).toThrow(ArgumentInvalidError);
        expect(
            CallSectionsSpec.create({
                sections: ['transcript'],
                transcript: { mode: 'around_query', query: 'цена' },
            }).transcript.query,
        ).toBe('цена');
    });

    it('window 0..10 integer', () => {
        const mk = (window: number) => () =>
            CallSectionsSpec.create({
                sections: ['transcript'],
                transcript: { mode: 'full', window },
            });
        expect(mk(0)).not.toThrow();
        expect(mk(10)).not.toThrow();
        expect(mk(11)).toThrow(ArgumentInvalidError);
        expect(mk(-1)).toThrow(ArgumentInvalidError);
        expect(mk(1.5)).toThrow(ArgumentInvalidError);
    });

    it('rejects unknown sections, dedups, defaults to main fields', () => {
        expect(() => CallSectionsSpec.create({ sections: ['foo' as never] })).toThrow(
            ArgumentInvalidError,
        );
        expect(CallSectionsSpec.create({ sections: ['tags', 'tags'] }).sections).toEqual(['tags']);
        expect(CallSectionsSpec.create({}).sections).toEqual(['main']);
    });
});
