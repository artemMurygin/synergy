import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PlanEntry } from './registry-plan';
import {
    applyUserColumns,
    argSeparatorOf,
    buildRegistryRows,
    existingUserColumns,
    readBatchStates,
    registryCommand,
    registryRequests,
    STATUSES,
    statusOf,
    summaryBlock,
    type BatchState,
    type RegistryGateway,
    type SourceBook,
} from './registry';
import type { SheetGrid } from './sheet-merge';

const batch = (id: string, over: Partial<BatchState> = {}): BatchState => ({ id, merged: false, inProgress: false, ...over });
const batches = new Map<string, BatchState>([
    ['01-spo', batch('01-spo', { sheet: 'СПО', manifestPrograms: 54, merged: true, transferred: 54 })],
    ['10-intl', batch('10-intl', { sheet: 'Международка', manifestPrograms: 12, inProgress: true })],
    ['11-tf-mag', batch('11-tf-mag', { sheet: 'Магистратура', manifestPrograms: 1 })],
]);
const entry = (over: Partial<PlanEntry> = {}): PlanEntry => ({ title: 'x', type: 'прочее', description: 'd', ...over });

describe('statusOf', () => {
    it('скрытый лист и «МБ ПО » с пробелом не переносятся (D11) даже с пачкой', () => {
        expect(statusOf({ title: 'ИПСА', hidden: true }, entry({ batch: '01-spo' }), batches)).toBe(STATUSES.hidden);
        expect(statusOf({ title: 'МБ ПО ', hidden: false }, entry(), batches)).toBe(STATUSES.excluded);
        expect(statusOf({ title: 'МБ ПО', hidden: false }, entry({ batch: '01-spo' }), batches)).toBe(STATUSES.transferred);
    });

    it('статус пачки: слита -> Перенесено, агенты работали -> В работе, иначе Осталось', () => {
        expect(statusOf({ title: 'Международка', hidden: false }, entry({ batch: '10-intl' }), batches)).toBe(STATUSES.inProgress);
        expect(statusOf({ title: 'Магистратура', hidden: false }, entry({ batch: '11-tf-mag' }), batches)).toBe(STATUSES.remaining);
        expect(statusOf({ title: 'Новый', hidden: false }, entry({ batch: '12-new' }), batches)).toBe(STATUSES.remaining);
    });

    it('1б по плану; без плана — Не решено', () => {
        expect(statusOf({ title: 'МВА', hidden: false }, entry({ scope: '1b' }), batches)).toBe(STATUSES.secondRun);
        expect(statusOf({ title: 'Курсы', hidden: false }, entry(), batches)).toBe(STATUSES.undecided);
        expect(statusOf({ title: 'Новый', hidden: false }, undefined, batches)).toBe(STATUSES.undecided);
    });
});

const book: SourceBook = {
    name: 'ЦП',
    spreadsheetId: 'SID',
    sheets: [
        { title: 'МБ СПО', gid: 2, hidden: false, index: 1, values: [['ЦП', 'Факультет'], [], ['ЦП', 'Мед']] },
        { title: 'СПО', gid: 1, hidden: false, index: 0, values: [['КОЛЛЕДЖ'], ['a', 'b']] },
        { title: 'Очная школа', gid: 3, hidden: true, index: 2, values: [] },
        { title: 'Новый лист', gid: 4, hidden: false, index: 3, values: [['', 'Заголовок нового']] },
    ],
};
const plan = {
    ЦП: {
        1: entry({ title: 'СПО', type: 'прайс программ', batch: '01-spo' }),
        2: entry({ title: 'МБ СПО', type: 'МБ (описания)', batch: '01-spo', comment: 'описания к СПО' }),
        3: entry({ title: 'Очная школа' }),
        9: entry({ title: 'Удалённый' }),
    },
};

describe('buildRegistryRows', () => {
    it('порядок листов книги, программы только у листа-источника пачки, предзаполнение «Переносить?»', () => {
        const { rows, warnings } = buildRegistryRows([book], batches, plan);
        expect(rows.map((r) => [r.title, r.status, r.manifestPrograms, r.transferred, r.transfer, r.dataRows])).toEqual([
            ['СПО', STATUSES.transferred, 54, 54, 'Да', 2],
            ['МБ СПО', STATUSES.transferred, undefined, undefined, 'Да', 2],
            ['Очная школа', STATUSES.hidden, undefined, undefined, 'Нет', 0],
            ['Новый лист', STATUSES.undecided, undefined, undefined, 'Не решено', 1],
        ]);
        expect(rows[0].url).toBe('https://docs.google.com/spreadsheets/d/SID/edit#gid=1');
        expect(rows[1].comment).toBe('описания к СПО');
        expect(rows[3].description).toContain('Заголовок нового');
        expect(warnings.join('\n')).toMatch(/Удалённый.*нет в книге/);
        expect(warnings.join('\n')).toMatch(/Новый лист.*не описан/);
    });
});

const grid = (rows: string[][]): SheetGrid => ({ rows: rows.map((r) => r.map((value) => ({ value }))) });
const HEADER = ['Книга', 'Лист', 'gid', 'Переносить?', 'Комментарий', '_авто: Переносить?', '_авто: Комментарий'];

describe('сохранение пользовательских колонок', () => {
    const { rows } = buildRegistryRows([book], batches, plan);

    it('значение, изменённое пользователем, сохраняется по книге + gid; нетронутое — обновляется', () => {
        const existing = existingUserColumns(
            grid([
                HEADER,
                ['ЦП', 'СПО', '1', 'Нет', 'сам решил', 'Да', ''],
                ['ЦП', 'МБ СПО', '2', 'Не решено', 'старый авто', 'Не решено', 'старый авто'],
            ]),
        );
        const merged = applyUserColumns(rows, existing);
        expect([merged[0].transfer, merged[0].comment]).toEqual(['Нет', 'сам решил']);
        // пользователь не менял — новое предзаполнение
        expect([merged[1].transfer, merged[1].comment]).toEqual(['Да', 'описания к СПО']);
        // новых строк в старом листе не было — предзаполнение
        expect(merged[3].transfer).toBe('Не решено');
        expect(merged[0].autoTransfer).toBe('Да');
    });

    it('очищенный пользователем комментарий остаётся пустым; лист без скрытых колонок — непустые значения сохраняются', () => {
        const cleared = applyUserColumns(rows, existingUserColumns(grid([HEADER, ['ЦП', 'МБ СПО', '2', 'Да', '', 'Да', 'описания к СПО']])));
        expect(cleared[1].comment).toBe('');
        const legacy = applyUserColumns(rows, existingUserColumns(grid([['Книга', 'gid', 'Переносить?', 'Комментарий'], ['ЦП', '3', 'Да', '']])));
        expect([legacy[2].transfer, legacy[2].comment]).toEqual(['Да', '']);
    });
});

describe('readBatchStates', () => {
    it('слита — merge.json без dryRun; перенесено из coverage.json; в работе — по chunk-*.output.json', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'registry-'));
        await mkdir(join(dir, '01-spo'));
        await writeFile(join(dir, '01-spo', 'manifest.json'), JSON.stringify({ sheet: 'СПО', programs: [1, 2, 3] }));
        await writeFile(join(dir, '01-spo', 'merge.json'), JSON.stringify({ dryRun: false, assigned: [1, 2, 3] }));
        await writeFile(join(dir, '01-spo', 'coverage.json'), JSON.stringify({ transferred: [1, 2] }));
        await mkdir(join(dir, '10-intl'));
        await writeFile(join(dir, '10-intl', 'chunk-01.output.json'), '{}');
        await writeFile(join(dir, '10-intl', 'merge.json'), JSON.stringify({ dryRun: true, assigned: [1] }));
        await mkdir(join(dir, '11-tf'));
        await writeFile(join(dir, '11-tf', 'chunk-01.input.json'), '{}');
        const states = await readBatchStates(dir);
        expect(states.get('01-spo')).toEqual({ id: '01-spo', sheet: 'СПО', manifestPrograms: 3, merged: true, inProgress: false, extracted: false, transferred: 2 });
        expect(states.get('10-intl')).toMatchObject({ merged: false, inProgress: true, extracted: true });
        expect(states.get('11-tf')).toMatchObject({ merged: false, inProgress: false });
    });
});

describe('registryRequests', () => {
    it('перезапись листа: старые правила и фильтр снимаются, выпадающий список и фильтр по строкам данных', () => {
        const { rows } = buildRegistryRows([book], batches, plan);
        const requests = registryRequests({ sheetId: 7, conditionalFormatCount: 2, hasBasicFilter: true }, rows, ['ЦП'], '2026-11-21 10:00 UTC') as Record<string, any>[];
        expect(requests[0]).toEqual({ clearBasicFilter: { sheetId: 7 } });
        expect(requests.filter((r) => r.deleteConditionalFormatRule)).toHaveLength(2);
        const validation = requests.find((r) => r.setDataValidation)?.setDataValidation;
        expect(validation.range).toMatchObject({ startRowIndex: 1, endRowIndex: 5, startColumnIndex: 11 });
        expect(validation.rule.condition.values.map((v: any) => v.userEnteredValue)).toEqual(['Да', 'Нет', 'Не решено']);
        expect(requests.find((r) => r.setBasicFilter)?.setBasicFilter.filter.range).toMatchObject({ endRowIndex: 5, endColumnIndex: 13 });
        const data = requests.find((r) => r.updateCells?.rows?.[0]?.values?.[0]?.userEnteredValue?.stringValue === 'Книга')?.updateCells;
        expect(data.rows[1].values[1].textFormatRuns[0].format.link.uri).toContain('#gid=1');
    });
});

describe('summaryBlock', () => {
    it('разделитель аргументов формул — по локали таблицы', () => {
        expect(argSeparatorOf('ru_RU')).toBe(';');
        expect(argSeparatorOf('en_US')).toBe(',');
        const formulas = summaryBlock(['ЦП'], 't', ';').flat().map((c) => (c.userEnteredValue as { formulaValue?: string } | undefined)?.formulaValue).filter(Boolean);
        expect(formulas).toContain('=COUNTIF(J2:J;"Перенесено")');
        expect(formulas.filter((f) => f?.includes(','))).toEqual([]);
    });
});

describe('registryCommand', () => {
    function fakeGateway(existing?: string[][]): RegistryGateway & { applied: unknown[][]; added: string[] } {
        return {
            applied: [],
            added: [],
            async sheetState() {
                return existing ? { sheetId: 5, conditionalFormatCount: 0, hasBasicFilter: false } : undefined;
            },
            async addSheet(title) {
                this.added.push(title);
                return 42;
            },
            async argSeparator() {
                return ';' as const;
            },
            async readGrid() {
                return grid(existing ?? []);
            },
            async applyRequests(requests) {
                this.applied.push([...requests]);
            },
        };
    }
    const deps = (gateway: RegistryGateway) => ({ gateway, batchesDir: '/nonexistent', loadBooks: async () => [book] });

    it('--dry-run ничего не пишет; без листа — создаёт его', async () => {
        const dry = fakeGateway();
        await registryCommand(deps(dry), { dryRun: true });
        expect(dry.applied).toHaveLength(0);
        expect(dry.added).toHaveLength(0);
        const real = fakeGateway();
        const result = await registryCommand(deps(real), { dryRun: false });
        expect(result.created).toBe(true);
        expect(real.added).toEqual(['Реестр листов']);
        expect(real.applied).toHaveLength(1);
    });
});
