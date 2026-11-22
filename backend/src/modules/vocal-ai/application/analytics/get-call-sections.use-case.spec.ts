import { describe, expect, it } from 'vitest';
import type { CallSections } from '../../domain/analytics/analytics-results';
import { CallSectionsSpec } from '../../domain/analytics/call-sections-spec.value-object';
import { CallNotFoundError } from '../../domain/errors';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { FakeCallAnalyticsQuery } from './analytics-test-doubles';
import { GetCallSectionsUseCase } from './get-call-sections.use-case';

describe('GetCallSectionsUseCase', () => {
    it('бросает CallNotFoundError для неизвестного звонка', async () => {
        const query = new FakeCallAnalyticsQuery();
        query.getSections.mockResolvedValue(null);
        const useCase = new GetCallSectionsUseCase(query);
        await expect(
            useCase.execute(new CallId(5), CallSectionsSpec.create({})),
        ).rejects.toBeInstanceOf(CallNotFoundError);
    });

    it('возвращает карточку с transcript not_loaded', async () => {
        const query = new FakeCallAnalyticsQuery();
        const sections: CallSections = {
            callId: '5',
            sections: { main: {} },
            transcript: 'not_loaded',
        };
        query.getSections.mockResolvedValue(sections);
        const useCase = new GetCallSectionsUseCase(query);
        const spec = CallSectionsSpec.create({ sections: ['main', 'transcript'] });
        const res = await useCase.execute(new CallId(5), spec);
        expect(res.transcript).toBe('not_loaded');
        expect(query.getSections).toHaveBeenCalledWith(new CallId(5), spec);
    });
});
