import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import { TagValue } from './tag-value.entity';
import { Tag } from './tag.entity';

function value(tagValueId: string, tagId = 't1'): TagValue {
    return TagValue.create({
        tagValueId,
        tagId,
        value: `v${tagValueId}`,
        description: null,
        color: null,
        position: 0,
        isActive: true,
    });
}

function tag(values: TagValue[]): Tag {
    return Tag.create({
        tagId: 't1',
        projectId: 'p1',
        title: 'Тема',
        type: 'single',
        prompt: null,
        isActive: true,
        isVisibleToManager: true,
        createdAt: null,
        updatedAt: null,
        values,
    });
}

describe('Tag', () => {
    it('keeps its values', () => {
        const created = tag([value('1'), value('2')]);

        expect(created.values.map((entry) => entry.tagValueId)).toEqual(['1', '2']);
    });

    it('rejects a value of another tag', () => {
        expect(() => tag([value('1', 'other')])).toThrow(ArgumentInvalidError);
    });

    it('rejects duplicate value ids', () => {
        expect(() => tag([value('1'), value('1')])).toThrow(ArgumentInvalidError);
    });

    it('rejects a blank title', () => {
        expect(() =>
            Tag.create({
                tagId: 't1',
                projectId: 'p1',
                title: '',
                type: null,
                prompt: null,
                isActive: true,
                isVisibleToManager: true,
                createdAt: null,
                updatedAt: null,
                values: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });
});
