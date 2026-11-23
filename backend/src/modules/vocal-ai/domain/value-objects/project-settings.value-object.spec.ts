import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { ProjectSettings, type ProjectSettingsProps } from './project-settings.value-object';

function buildProps(overrides: Partial<ProjectSettingsProps> = {}): ProjectSettingsProps {
    return {
        isChecklistActive: true,
        connectionId: 7,
        connectionTitle: 'CRM',
        fieldTitles: {
            field1: 'Источник',
            field2: null,
            field3: null,
            field4: null,
            field5: null,
            field6: 'Телефон',
            fieldAi: 'AI-поле',
        },
        minMetricScore: 0,
        maxMetricScore: 10,
        problemCall: { mode: 'percent', threshold: 60, unit: '%' },
        ...overrides,
    };
}

describe('ProjectSettings', () => {
    it('exposes field titles and the problem call rule', () => {
        const settings = new ProjectSettings(buildProps());

        expect(settings.fieldTitles.field1).toBe('Источник');
        expect(settings.fieldTitles.fieldAi).toBe('AI-поле');
        expect(settings.problemCall).toEqual({ mode: 'percent', threshold: 60, unit: '%' });
        expect(settings.minMetricScore).toBe(0);
        expect(settings.maxMetricScore).toBe(10);
    });

    it('allows a null problem call threshold', () => {
        const settings = new ProjectSettings(
            buildProps({ problemCall: { mode: 'none', threshold: null, unit: '%' } }),
        );

        expect(settings.problemCall.threshold).toBeNull();
    });

    it('rejects minMetricScore greater than maxMetricScore', () => {
        expect(
            () => new ProjectSettings(buildProps({ minMetricScore: 11, maxMetricScore: 10 })),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects a non-finite threshold', () => {
        expect(
            () =>
                new ProjectSettings(
                    buildProps({
                        problemCall: { mode: 'percent', threshold: Number.NaN, unit: '%' },
                    }),
                ),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects blank problem call mode or unit', () => {
        expect(
            () =>
                new ProjectSettings(
                    buildProps({ problemCall: { mode: ' ', threshold: null, unit: '%' } }),
                ),
        ).toThrow(ArgumentInvalidError);
    });
});
