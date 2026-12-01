import { describe, expect, it } from 'vitest';
import { CHANGE_TAGS, ChangeTag, InvalidChangeTagError } from './change-tag';

describe('ChangeTag', () => {
    it('has five tags in report order', () => {
        expect([...CHANGE_TAGS]).toEqual([
            'новый контент',
            'удалён контент',
            'изменён текст',
            'исправление ссылок',
            'техническое',
        ]);
    });

    it('ranks content 0, links 1, technical 2', () => {
        expect(ChangeTag.parse('новый контент').rank).toBe(0);
        expect(ChangeTag.parse('удалён контент').rank).toBe(0);
        expect(ChangeTag.parse('изменён текст').rank).toBe(0);
        expect(ChangeTag.parse('исправление ссылок').rank).toBe(1);
        expect(ChangeTag.parse('техническое').rank).toBe(2);
    });

    it('marks only the first three as substantive', () => {
        expect(ChangeTag.parse('изменён текст').isSubstantive).toBe(true);
        expect(ChangeTag.parse('исправление ссылок').isSubstantive).toBe(false);
        expect(ChangeTag.parse('техническое').isSubstantive).toBe(false);
    });

    it('rejects an unknown tag', () => {
        expect(() => ChangeTag.parse('прочее')).toThrow(InvalidChangeTagError);
    });
});
