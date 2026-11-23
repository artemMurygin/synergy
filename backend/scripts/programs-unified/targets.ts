/**
 * Целевые листы сводной таблицы (change programs-unified-table-extras, D12): лист программ первого прогона,
 * лист курсов и ДПО и лист справочников второго прогона. У каждого — своя строка-подпись схемы B (строка 1) и шапка (строки 2–5, ID полей в строке 5, `SHEET_ROWS`),
 * колонка ID записи со своим префиксом и свои строки в общем листе «Словарь полей» (колонка «Целевой лист»).
 * «Происхождение» общее: целевой лист записи определяется префиксом её ID.
 *
 * Целевой лист пачки задаёт `header --batch <пачка> --target <ключ>` (файл `target.json` в папке пачки);
 * остальные подкоманды читают его оттуда, без файла — лист программ.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SERVICE_GROUP, type DictionaryField } from './header';
import { BATCH_COLUMN, STATUS_COLUMN } from './sheet-merge';

export const TARGET_KEYS = ['programs', 'courses', 'reference'] as const;
export type TargetKey = (typeof TARGET_KEYS)[number];

export interface Target {
    readonly key: TargetKey;
    /** Имя листа сводной таблицы. */
    readonly sheet: string;
    /** Префикс ID записи: `ПРГ-0001`. */
    readonly idPrefix: string;
    /** ID поля с ID записи (строка ID шапки). */
    readonly idFieldId: string;
    /** Что такое запись листа — для отчётов и инструкций агентам. */
    readonly record: string;
    /** Начальная шапка листа (паспорт записи) — создаётся `init-target`; остальные поля добавляет `add-fields` (D2). */
    readonly initialFields: readonly DictionaryField[];
}

const field = (id: string, group: string, title: string, meaning: string, type: string, example: string, source = 'по листу-источнику'): DictionaryField => ({
    id,
    group,
    subgroup: '',
    title,
    meaning,
    type,
    source,
    example,
});

/** Служебные поля в конце листа (D7): пачка и статус проверки. */
const SERVICE: readonly DictionaryField[] = [
    field(BATCH_COLUMN, SERVICE_GROUP, 'Пачка', 'Пачка заполнения, из которой пришла строка (D7)', 'текст', '1b-01-dpo-mti', '— (ставит шаг слияния)'),
    field(STATUS_COLUMN, SERVICE_GROUP, 'Статус проверки', 'Статус проверки строки экспертом (D7, D10): черновик -> проверено экспертом', 'справочник', 'черновик | проверено экспертом', '— (ставит шаг слияния, меняет эксперт)'),
];

const PRODUCT = 'Продукт';
const OFFER = 'Стоимость и срок';
const MATERIALS = 'Материалы';
const REF = 'Справочник';

export const TARGETS: Readonly<Record<TargetKey, Target>> = {
    programs: {
        key: 'programs',
        sheet: 'Программы (новая шапка)',
        idPrefix: 'ПРГ',
        idFieldId: 'program.id',
        record: 'программа с дипломом',
        initialFields: [],
    },
    courses: {
        key: 'courses',
        sheet: 'Курсы и ДПО (новая шапка)',
        idPrefix: 'КРС',
        idFieldId: 'product.id',
        record: 'продукт (курс, программа ДПО, MBA, пакет, школьный или детский продукт)',
        initialFields: [
            field('product.id', PRODUCT, 'ID продукта', 'ID записи сводной таблицы (КРС-NNNN), ставит слияние', 'текст', 'КРС-0001', '— (ставит шаг слияния)'),
            field('product.name', PRODUCT, 'Название', 'Название продукта как в источнике', 'текст', 'Python-разработчик'),
            field('product.holder', PRODUCT, 'Держатель', 'Организация или подразделение, которое реализует продукт (держатель программы): из колонки держателя или из контекста книги/листа', 'текст', 'Академия Синергия'),
            field('product.kind', PRODUCT, 'Вид программы', 'Вид продукта по источнику: ПП, ПК, ДО, ПО, MBA, курс, пакет, тренинг, лагерь и т. п.', 'текст', 'ПП'),
            field('product.direction', PRODUCT, 'Направление', 'Направление, сфера или факультет: колонка источника или заголовок раздела над строкой', 'текст', 'Программирование'),
            field('product.format', OFFER, 'Формат', 'Формат или форма обучения: онлайн, очно, заочная, индивидуальный и т. п.', 'текст', 'онлайн'),
            field('product.duration', OFFER, 'Срок', 'Срок обучения в каноне: «N г» | «N г M мес» | «M мес» | «N нед» | «N дн»', 'срок', '6 мес'),
            field('product.hours', OFFER, 'Часы', 'Количество академических часов', 'число', '262'),
            field('product.price', OFFER, 'Стоимость', 'Базовая стоимость продукта (как в ячейке, без нормализации)', 'деньги', '228 900'),
            field('product.currency', OFFER, 'Валюта', 'Валюта стоимости, если указана в ячейке или заголовке колонки (₽, руб., $, AED)', 'текст', '₽'),
            field('product.document', PRODUCT, 'Документ', 'Документ об окончании: диплом ПП, удостоверение ПК, сертификат', 'текст', 'Диплом ПП'),
            field('product.description', PRODUCT, 'Описание', 'Описание продукта целиком, без сокращений', 'текст', ''),
            field('product.crm_name', PRODUCT, 'Название в CRM', 'Название продукта в CRM/Битрикс', 'текст', ''),
            field('product.crm_id', PRODUCT, 'ID товара', 'ID товара в CRM/Битрикс', 'текст', '175704151'),
            field('product.material', MATERIALS, 'Материалы', 'Презентация, учебный план или иной материал для клиента: текст ячейки и гиперссылка', 'текст + ссылка', 'Презентация'),
            ...SERVICE,
        ],
    },
    reference: {
        key: 'reference',
        sheet: 'Справочники (новая шапка)',
        idPrefix: 'СПР',
        idFieldId: 'ref.id',
        record: 'запись справочника (региональная ставка, скидка, способ оплаты, группа продуктов, партнёр, конкурент, мероприятие, внешняя ссылка)',
        initialFields: [
            field('ref.id', REF, 'ID записи', 'ID записи сводной таблицы (СПР-NNNN), ставит слияние', 'текст', 'СПР-0001', '— (ставит шаг слияния)'),
            field('ref.kind', REF, 'Вид справочника', 'Вид записи: региональная ставка | скидка | способ оплаты | группа продуктов | партнёр | конкурент | мероприятия | внешний источник', 'текст', 'скидка'),
            field('ref.holder', REF, 'Организация', 'К какой организации или продукту относится запись (Синергия, МАП, ТФ …): из листа или контекста', 'текст', 'Синергия'),
            field('ref.section', REF, 'Раздел', 'Раздел листа: заголовок блока над строкой', 'текст', 'I. Скидки социально незащищенным лицам'),
            field('ref.name', REF, 'Название', 'Название записи: субъект РФ, категория лиц, партнёр, конкурент …', 'текст', 'Сбербанк'),
            field('ref.value', REF, 'Значение', 'Основное значение записи: размер скидки, ставка, стоимость', 'текст', '15%'),
            field('ref.conditions', REF, 'Условия', 'Условия, период действия, порядок оформления', 'текст', ''),
            field('ref.description', REF, 'Описание', 'Описание или комментарий целиком', 'текст', ''),
            field('ref.link', REF, 'Ссылка', 'Ссылка на материал или внешнюю таблицу: текст ячейки и гиперссылка', 'текст + ссылка', ''),
            ...SERVICE,
        ],
    },
};

export function targetOf(key: string): Target {
    const target = TARGETS[key as TargetKey];
    if (!target) throw new Error(`--target: ${TARGET_KEYS.join(' | ')}`);
    return target;
}

/** Целевой лист по ID записи (`КРС-0001` -> courses). */
export function targetOfRecordId(id: string): Target | undefined {
    const prefix = /^(\S+?)-\d+$/.exec(id.trim())?.[1];
    return Object.values(TARGETS).find((t) => t.idPrefix === prefix);
}

export function recordId(target: Target, n: number): string {
    return `${target.idPrefix}-${String(n).padStart(4, '0')}`;
}

/** Файл пачки с ключом целевого листа. */
export const TARGET_FILE = 'target.json';

/**
 * Целевой лист пачки: `--target` (записывается в `target.json`) или ранее записанный, иначе лист программ.
 * Смена целевого листа у пачки запрещена: файлы пачки уже разложены под другую шапку.
 */
export async function resolveBatchTarget(dir: string, requested?: string): Promise<Target> {
    const file = join(dir, TARGET_FILE);
    const saved = existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as { target?: string }).target : undefined;
    if (requested !== undefined) {
        const target = targetOf(requested);
        if (saved !== undefined && saved !== target.key) throw new Error(`Пачка уже привязана к целевому листу «${saved}», запрошен «${target.key}»`);
        if (saved === undefined) await writeFile(file, `${JSON.stringify({ target: target.key, sheet: target.sheet, idPrefix: target.idPrefix }, null, 2)}\n`);
        return target;
    }
    return saved === undefined ? TARGETS.programs : targetOf(saved);
}
