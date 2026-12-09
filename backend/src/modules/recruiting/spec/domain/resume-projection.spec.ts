import { describe, expect, it } from 'vitest';
import { ResumeProjection } from '../../domain/resume-projection';
import { parseSearchResumeItem } from '../../infrastructure/hh/search-resume-item.schema';
import fixture from '../support/search-item.fixture.json';

describe('ResumeProjection', () => {
    const item = parseSearchResumeItem(fixture);

    it('parses id and alternateUrl', () => {
        expect(item.id).toBe('a1b2c3d4e5f6');
        expect(item.alternateUrl).toBe('https://hh.ru/resume/a1b2c3d4e5f6');
    });

    it('builds the projection from the allowed fields', () => {
        const projection = ResumeProjection.fromSearchItem(item, 'r3');
        expect(projection).toEqual({
            key: 'r3',
            title: 'Менеджер по ВЭД',
            age: 34,
            area: 'Москва',
            salary: { amount: 200000, currency: 'RUR' },
            totalExperienceMonths: 96,
            experience: [
                {
                    company: 'ООО Ромашка',
                    position: 'Менеджер ВЭД',
                    start: '2018-03-01',
                    end: null,
                    area: 'Москва',
                },
                {
                    company: 'АО Вектор',
                    position: 'Логист',
                    start: '2015-01-01',
                    end: '2018-02-01',
                    area: null,
                },
            ],
            education: {
                level: 'Высшее',
                primary: [
                    {
                        name: 'МГУ',
                        organization: 'Экономический факультет',
                        result: 'Экономист',
                        year: 2012,
                    },
                ],
            },
            citizenship: ['Россия'],
        });
    });

    it('contains no personal data or identifiers', () => {
        const serialized = JSON.stringify(ResumeProjection.fromSearchItem(item, 'r3'));
        for (const forbidden of [
            'a1b2c3d4e5f6',
            'hh.ru',
            '999000111',
            '+7999',
            'img.hh.ru',
            'photo',
            'owner',
            'contact',
        ]) {
            expect(serialized).not.toContain(forbidden);
        }
    });

    it('tolerates missing optional fields', () => {
        const minimal = parseSearchResumeItem({
            id: 'x',
            alternate_url: 'https://hh.ru/resume/x',
        });
        expect(ResumeProjection.fromSearchItem(minimal, 'r0')).toEqual({
            key: 'r0',
            title: null,
            age: null,
            area: null,
            salary: null,
            totalExperienceMonths: null,
            experience: [],
            education: { level: null, primary: [] },
            citizenship: [],
        });
    });
});
