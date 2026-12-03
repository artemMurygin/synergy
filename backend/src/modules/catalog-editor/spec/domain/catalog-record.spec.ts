import { describe, expect, it } from 'vitest';
import {
    nextSourceId,
    PROGRAM_INFO_SECTIONS,
    COURSE_INFO_SECTIONS,
    emptyInfoSections,
    type CatalogRecord,
} from '../../domain/catalog-record';
import { unmarkedEntity } from '../../domain/entity-mark';
import { RecordVersion } from '../../domain/record-version';
import { PriceAmount } from '../../domain/price-amount';
import { createProgramRecord } from './catalog-record.fixtures';

describe('nextSourceId', () => {
    it.each([
        ['program', null, 'ПРГ-0001'],
        ['program', 'ПРГ-0581', 'ПРГ-0582'],
        ['course', 'КРС-0999', 'КРС-1000'],
        ['course', null, 'КРС-0001'],
        ['program', 'ПРГ-9999', 'ПРГ-10000'],
    ] as const)('%s, max %s -> %s', (kind, max, expected) => {
        expect(nextSourceId(kind, max)).toBe(expected);
    });

    it('отклоняет чужой префикс', () => {
        expect(() => nextSourceId('program', 'КРС-0001')).toThrow();
    });
});

describe('CatalogRecord', () => {
    it('разделы описания программы и курса', () => {
        expect(PROGRAM_INFO_SECTIONS).toHaveLength(15);
        expect(COURSE_INFO_SECTIONS).toHaveLength(11);
        expect(Object.keys(emptyInfoSections('course'))).toEqual([...COURSE_INFO_SECTIONS]);
        expect(Object.values(emptyInfoSections('program')).every((v) => v === null)).toBe(true);
    });

    it('агрегат программы с вариантом, ценой и испытанием', () => {
        const record: CatalogRecord = createProgramRecord({
            offers: [
                {
                    id: 'o1',
                    studyFormatCode: 'distance',
                    admissionBaseCode: 'grade11',
                    tariff: null,
                    duration: null,
                    hours: null,
                    notes: null,
                    prices: [
                        {
                            id: 'p1',
                            kind: 'standard',
                            period: 'first_year',
                            amount: PriceAmount.of(100),
                        },
                    ],
                },
            ],
        });
        expect(record.ownerType).toBe('program');
        expect(record.offers[0]?.prices[0]?.amount.rubles).toBe(100);
        expect(record.version).toEqual(RecordVersion.of(1));
        expect(record.mark).toEqual(unmarkedEntity('program', record.sourceId));
    });
});
