import { describe, expect, it } from 'vitest';
import { FORMAT_GROUP_CODES } from './format-groups';
import { FORMAT_GROUP_LABELS } from './short-formats';

describe('FORMAT_GROUP_CODES (D7)', () => {
    it('содержит четыре группы', () => {
        expect([...FORMAT_GROUP_CODES].sort()).toEqual(
            ['distance', 'evening_weekend', 'offline', 'part_time'].sort(),
        );
    });

    it('у каждой группы есть подпись', () => {
        expect(Object.keys(FORMAT_GROUP_LABELS).sort()).toEqual([...FORMAT_GROUP_CODES].sort());
    });
});
