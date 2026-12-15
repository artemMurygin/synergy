import { describe, expect, it } from 'vitest';
import { ScriptExecutionLimits } from '../../domain/script-execution-limits';

const valid = {
    timeoutSec: 60,
    timeoutMaxSec: 180,
    memoryMb: 512,
    outputMaxChars: 8000,
    maxConcurrent: 2,
    queueWaitSec: 30,
};

describe('ScriptExecutionLimits', () => {
    it('принимает корректные значения', () => {
        expect(ScriptExecutionLimits.of(valid).timeoutMaxSec).toBe(180);
    });

    it('допускает timeoutSec равный максимуму', () => {
        expect(() => ScriptExecutionLimits.of({ ...valid, timeoutSec: 180 })).not.toThrow();
    });

    it.each([
        'timeoutSec',
        'timeoutMaxSec',
        'memoryMb',
        'outputMaxChars',
        'maxConcurrent',
        'queueWaitSec',
    ])('отклоняет неположительное %s', (field) => {
        expect(() => ScriptExecutionLimits.of({ ...valid, [field]: 0 })).toThrow(field);
    });

    it('отклоняет timeoutSec больше timeoutMaxSec', () => {
        expect(() => ScriptExecutionLimits.of({ ...valid, timeoutSec: 181 })).toThrow(
            'timeoutMaxSec',
        );
    });
});
