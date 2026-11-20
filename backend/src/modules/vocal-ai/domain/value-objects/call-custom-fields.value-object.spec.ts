import { describe, expect, it } from 'vitest';
import { CallCustomFields } from './call-custom-fields.value-object';

describe('CallCustomFields', () => {
    it('stores fields, ai field, additional fields and metadata', () => {
        const fields = new CallCustomFields({
            field1: 'a',
            field2: null,
            field3: null,
            field4: null,
            field5: null,
            field6: 'f6',
            fieldAi: 'ai',
            additionalFields: { x: 1 },
            callMetadata: { y: 'z' },
        });

        expect(fields.field1).toBe('a');
        expect(fields.field6).toBe('f6');
        expect(fields.fieldAi).toBe('ai');
        expect(fields.additionalFields).toEqual({ x: 1 });
        expect(fields.callMetadata).toEqual({ y: 'z' });
    });

    it('defaults everything to null / empty', () => {
        const fields = CallCustomFields.empty();

        expect(fields.field1).toBeNull();
        expect(fields.fieldAi).toBeNull();
        expect(fields.additionalFields).toBeNull();
        expect(fields.callMetadata).toBeNull();
    });

    it('does not expose mutable internals', () => {
        const source = { x: 1 };
        const fields = new CallCustomFields({ additionalFields: source });
        source.x = 2;

        expect(fields.additionalFields).toEqual({ x: 1 });
    });
});
