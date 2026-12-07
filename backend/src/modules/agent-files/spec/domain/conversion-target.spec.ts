import { describe, expect, it } from 'vitest';
import { ConversionTarget } from '../../domain/conversion-target';
import { WorkspaceError } from '../../domain/errors';

describe('ConversionTarget.for', () => {
    it.each([
        ['xlsx', 'pdf'],
        ['docx', 'pdf'],
        ['doc', 'pdf'],
        ['xls', 'pdf'],
        ['doc', 'docx'],
        ['xls', 'xlsx'],
        ['.XLSX', 'pdf'],
    ])('allows %s -> %s', (source, target) => {
        expect(ConversionTarget.for(source, target).target).toBe(target);
    });

    it.each([
        ['xlsx', 'docx'],
        ['docx', 'xlsx'],
        ['pdf', 'docx'],
        ['xlsx', 'xls'],
    ])('rejects %s -> %s listing the allowed pairs', (source, target) => {
        expect(() => ConversionTarget.for(source, target)).toThrow(WorkspaceError);
        expect(() => ConversionTarget.for(source, target)).toThrow('doc -> docx');
    });
});
