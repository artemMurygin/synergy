import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { submitRequestSchema } from './requests.schemas';

const valid = {
    title: 'Сводка по сделкам',
    currentProcess: 'Каждый понедельник собираю сводку вручную',
    desiredOutcome: 'Сводка собирается сама',
    dataSources: 'CRM и 1С',
    companyBenefit: 'Экономия времени менеджеров',
    priorUsage: { used: false },
    frequency: { count: 1, period: 'week' },
    minutesPerRun: 45,
    peopleCount: 3,
};

describe('submitRequestSchema', () => {
    it('принимает валидное тело без вложений и обрезает пробелы', () => {
        const result = submitRequestSchema.safeParse({ ...valid, title: '  Сводка  ' });
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.title).toBe('Сводка');
            expect(result.data.attachmentFileIds).toBeUndefined();
        }
    });

    it('принимает «да» с уточнением и вложения', () => {
        const ids = [randomUUID(), randomUUID()];
        const result = submitRequestSchema.safeParse({
            ...valid,
            priorUsage: { used: true, details: 'Пробовали ChatGPT' },
            attachmentFileIds: ids,
        });
        expect(result.success).toBe(true);
    });

    it('прежнее тело с description отвергается', () => {
        const { currentProcess: _c, ...rest } = valid;
        expect(submitRequestSchema.safeParse({ ...rest, description: 'Описание' }).success).toBe(
            false,
        );
        expect(submitRequestSchema.safeParse({ ...valid, description: 'Описание' }).success).toBe(
            false,
        );
    });

    it('«да» без уточнения отвергается', () => {
        expect(
            submitRequestSchema.safeParse({ ...valid, priorUsage: { used: true } }).success,
        ).toBe(false);
    });

    it('«нет» с уточнением отвергается', () => {
        expect(
            submitRequestSchema.safeParse({ ...valid, priorUsage: { used: false, details: 'x' } })
                .success,
        ).toBe(false);
    });

    it('без priorUsage отвергается', () => {
        const { priorUsage: _p, ...rest } = valid;
        expect(submitRequestSchema.safeParse(rest).success).toBe(false);
    });

    it('11 файлов отвергаются, 10 проходят', () => {
        const ids = Array.from({ length: 11 }, () => randomUUID());
        expect(submitRequestSchema.safeParse({ ...valid, attachmentFileIds: ids }).success).toBe(
            false,
        );
        expect(
            submitRequestSchema.safeParse({ ...valid, attachmentFileIds: ids.slice(0, 10) })
                .success,
        ).toBe(true);
    });

    it('повтор файла отвергается', () => {
        const id = randomUUID();
        expect(
            submitRequestSchema.safeParse({ ...valid, attachmentFileIds: [id, id] }).success,
        ).toBe(false);
    });

    it('не-uuid отвергается', () => {
        expect(
            submitRequestSchema.safeParse({ ...valid, attachmentFileIds: ['abc'] }).success,
        ).toBe(false);
    });

    it('пределы: 10000 для процесса и результата, 2000 для источников, пользы и уточнения', () => {
        const ok = {
            ...valid,
            currentProcess: 'a'.repeat(10000),
            desiredOutcome: 'a'.repeat(10000),
            dataSources: 'a'.repeat(2000),
            companyBenefit: 'a'.repeat(2000),
            priorUsage: { used: true, details: 'a'.repeat(2000) },
        };
        expect(submitRequestSchema.safeParse(ok).success).toBe(true);
        for (const patch of [
            { currentProcess: 'a'.repeat(10001) },
            { desiredOutcome: 'a'.repeat(10001) },
            { dataSources: 'a'.repeat(2001) },
            { companyBenefit: 'a'.repeat(2001) },
            { priorUsage: { used: true, details: 'a'.repeat(2001) } },
            { currentProcess: '   ' },
        ]) {
            expect(submitRequestSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
        }
    });
});
