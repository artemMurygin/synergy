import {
    LINK_RELATIONS,
    SHEET_LAYOUTS,
    type LinkRelationRule,
    type RowRange,
} from '../../src/modules/sheets-qa/sheets-qa.config';
import { sameSheet } from './sheet-names';
import type { TargetKey } from './targets';

/** Лист-источник прайса: где название программы и как делится на блоки. */
export interface SheetSource {
    readonly sheet: string;
    /** Колонки, из которых собирается название программы (код, направление, профиль). */
    readonly nameColumns: readonly string[];
    /** Блоки листа по строкам (колледж / бакалавриат / магистратура). Без блоков весь лист — один блок. */
    readonly blocks?: readonly { readonly name: string; readonly rows: RowRange }[];
    /** Колонка факультета в строке программы (у МАП — A): заполняет `faculty` манифеста вместо заголовка выше. */
    readonly facultyColumn?: string;
    /** Колонки боковых таблиц листа (не про программу): во вход агентов не попадают. */
    readonly sideColumns?: readonly string[];
    /**
     * Лист-карточка продукта (книга «Театральный факультет»): программа — только эти строки, остальные строки
     * карточки (мастера, учебный план, вопросы) — контекст `cardRows`, а не программы.
     */
    readonly programRows?: readonly number[];
    /** Название программы, если его нет в колонках названия (карточка продукта: название — сам лист). */
    readonly title?: string;
    /** Строки карточки, которые агент получает как связанные (`related`, relation `card`). */
    readonly cardRows?: RowRange;
    // ---- change programs-unified-table-extras (листы второго прогона, нет в SHEET_LAYOUTS sheets-qa) ----
    /** Целевой лист сводной таблицы (D12); по умолчанию — лист программ. */
    readonly target?: TargetKey;
    /** Первая строка данных, если листа нет в `SHEET_LAYOUTS`. */
    readonly firstDataRow?: number;
    /** Строки шапки листа (заголовки колонок); по умолчанию — все строки выше первой строки данных. Строка ниже, повторяющая шапку (≥ 2 ячейки), — шапка блока. */
    readonly headerRows?: readonly number[];
    /** Явные строки-шапки блоков (своя шапка таблицы ниже на листе, не совпадающая с шапкой листа). */
    readonly blockHeaderRows?: readonly number[];
    /** Строка с одним непустым значением (раздел «Программирование» в колонке названия) — заголовок раздела, не продукт. */
    readonly singleCellHeaders?: boolean;
    /** Колонка названия объединена по вертикали: строка с тем же названием и без других значений — продолжение записи выше. */
    readonly mergedRepeat?: boolean;
    /** Колонки, заголовок которых подходит под выражение (контакты сотрудников, D9), во вход агентов не попадают. */
    readonly excludeHeaders?: RegExp;
    /** Подсказка агентам: держатель, смысл колонок, особенности листа. */
    readonly hint?: string;
}

/**
 * Прайсовые листы ЦП. Первая строка данных берётся из `SHEET_LAYOUTS` (sheets-qa), колонки названий и
 * блоки — из описаний листов `sheets-qa/data/tables/ЦП/*.md`.
 */
export const PRICE_SOURCES: readonly SheetSource[] = [
    // C — специальность и код, D — квалификация: у «Дизайн (по отраслям)» несколько квалификаций и строк МБ.
    { sheet: 'СПО', nameColumns: ['C', 'D'] },
    { sheet: 'БАКСПЦ', nameColumns: ['D', 'E'] },
    { sheet: 'МАГ', nameColumns: ['B', 'D', 'E'] },
    {
        sheet: 'АСПОРД',
        nameColumns: ['C'],
        blocks: [
            { name: 'аспирантура', rows: [6, 43] },
            { name: 'ординатура', rows: [44, 60] },
        ],
    },
    {
        sheet: 'МТИ',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'колледж', rows: [5, 18] },
            { name: 'бакалавриат', rows: [19, 112] },
            { name: 'магистратура', rows: [113, 128] },
        ],
    },
    {
        sheet: 'МАП',
        nameColumns: ['D', 'E'],
        facultyColumn: 'A',
        blocks: [
            { name: 'колледж', rows: [7, 26] },
            { name: 'бакалавриат', rows: [27, 65] },
            { name: 'магистратура', rows: [66, 79] },
            { name: 'аспирантура', rows: [80, 100] },
        ],
    },
    // Вузы-партнёры: блок = вуз и уровень по заголовкам листа (строки 1, 35, 48, 75 — вуз; 2, 24, 36, 49, 69, 76, 85 — уровень).
    {
        sheet: 'ЮФУБГИСПИГ',
        // C — название программы (у ЮФУ отличается от направления в B; у БГИ, СПИГ, ВИВТ B и C объединены)
        nameColumns: ['C'],
        blocks: [
            { name: 'БГИ · колледж', rows: [1, 23] },
            { name: 'БГИ · бакалавриат', rows: [24, 34] },
            { name: 'СПИГ · бакалавриат', rows: [35, 47] },
            { name: 'ЮФУ · бакалавриат', rows: [48, 68] },
            { name: 'ЮФУ · магистратура', rows: [69, 74] },
            { name: 'ВИВТ · колледж', rows: [75, 84] },
            { name: 'ВИВТ · бакалавриат', rows: [85, 130] },
        ],
    },
    // Филиалы: блок = филиал и уровень по заголовкам (строки 3–4, 15, 21–22, 34, 39, 49, 61, 68, 75, 82).
    {
        sheet: 'Филиалы',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'Омский филиал · колледж', rows: [3, 14] },
            { name: 'Омский филиал · бакалавриат', rows: [15, 20] },
            { name: 'Карачаево-Черкесский филиал · высшее образование', rows: [21, 33] },
            { name: 'Карачаево-Черкесский филиал · аспирантура', rows: [34, 38] },
            { name: 'Цифровой колледж Якутск · колледж', rows: [39, 48] },
            { name: 'Колледж цифровых профессий Мурманск · колледж', rows: [49, 60] },
            { name: 'Академия Синергия Барнаул · колледж', rows: [61, 67] },
            { name: 'Академия Синергия Воронеж · колледж', rows: [68, 74] },
            { name: 'Академия Синергия Самара · колледж', rows: [75, 81] },
            { name: 'Академия Синергия Челябинск · колледж', rows: [82, 120] },
        ],
    },
    // Дубайский филиал: B — код, C — направление, D — профиль; MBA и доп. образование — вне справочника уровней.
    // M–O — боковые таблицы листа: «Дополнительные платежи / Стоимость» (рег. взнос, виза, страховка) и вопросы.
    {
        sheet: 'Дубай',
        nameColumns: ['C', 'D'],
        sideColumns: ['M', 'N', 'O'],
        blocks: [
            { name: 'бакалавриат', rows: [3, 15] },
            { name: 'магистратура', rows: [16, 27] },
            { name: 'MBA', rows: [28, 32] },
            { name: 'дополнительное образование', rows: [33, 60] },
        ],
    },
    // Международка: филиалы Малайзии (бакалавриат 1–12, магистратура 13–19) и Таиланда (бакалавриат 20–60).
    // J–R — боковые таблицы: доп. платежи Малайзии, ссылки и инструкции Таиланда. МБ есть только у Таиланда.
    {
        sheet: 'Международка',
        nameColumns: ['C', 'D'],
        blocks: [
            { name: 'Малазийский филиал · бакалавриат', rows: [1, 12] },
            { name: 'Малазийский филиал · магистратура', rows: [13, 19] },
            { name: 'Тайский филиал · бакалавриат', rows: [20, 60] },
        ],
        sideColumns: ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'],
    },
    // Книга «Театральный факультет» (ТФ): лист — карточка одного продукта. Строка 4 — ID, цена за год, срок;
    // строки 6+ — мастера, учебный план, площадка, прослушивание, вопросы (контекст для content.*).
    // В строке 4 правее срока — контакт ответственного («По всем вопросам …: ФИО»): во вход не передаётся.
    { sheet: 'Колледж', nameColumns: [], programRows: [4], title: 'Театральный факультет · Колледж', cardRows: [5, 60], sideColumns: ['E', 'F', 'G'] },
    { sheet: 'Специалитет', nameColumns: [], programRows: [4], title: 'Театральный факультет · Специалитет', cardRows: [5, 60], sideColumns: ['G', 'H', 'I', 'J'] },
    { sheet: 'Магистратура', nameColumns: [], programRows: [4], title: 'Театральный факультет · Магистратура', cardRows: [5, 60], sideColumns: ['G', 'H', 'I', 'J'] },
];

/** Колонки с контактами сотрудников (ФИО, телефон, почта, Telegram, «Ответственный»): не переносятся (D9, D12). */
export const CONTACT_HEADERS = /ответственн|контактн|ф\.?\s?и\.?\s?о|телефон|почт|e-?mail/i;

const COURSE_RULE = 'Запись — продукт; держатель — по колонке держателя, иначе по книге и листу.';

/**
 * Листы второго прогона (change programs-unified-table-extras) по книгам CLI. Раскладка — по шапкам листов
 * на 21.11 (`data/unified/dry-run/1b-sheets.json`); листы со статусом «Не решено» и «Не переносим» в реестре сюда не входят.
 */
export const EXTRA_SOURCES: Readonly<Record<string, readonly SheetSource[]>> = {
    'dpo-mti': [
        {
            sheet: 'Общий реестр',
            target: 'courses',
            nameColumns: ['B'],
            facultyColumn: 'A',
            firstDataRow: 4,
            headerRows: [1, 2, 3],
            excludeHeaders: CONTACT_HEADERS,
            hint: `${COURSE_RULE} Книга «ДПО МТИ»: держатель — «МТИ» (Московский технологический институт). A — сфера (product.direction), B — программа, C — документ, D — подуровень (ПП/ПК: product.kind). Три тарифа: БАЗОВЫЙ (E–J, заочная), ОПТИМА (K–P, очно-заочная), ПРЕМИУМ (Q–V, очная) — у каждого базовая стоимость, цены со скидками по категориям («Новый клиент (5%)», «Выпускники МТИ (10%)», «Студенты МТИ (35%)», «Оплата ВО/СПО + ДПО») и часы своей формы. Поля тарифов предлагай по образцу offer.<тариф>.price_base / .price_<категория> / .hours.`,
        },
    ],
    academy: [
        {
            sheet: 'Все продукты',
            target: 'courses',
            nameColumns: ['A'],
            firstDataRow: 5,
            headerRows: [2, 3, 4],
            singleCellHeaders: true,
            excludeHeaders: CONTACT_HEADERS,
            hint: `${COURSE_RULE} Книга «Академия Синергия»: держатель — «Академия Синергия», если раздел не говорит иное (раздел «Строительство (МТИ)» — МТИ, «ДРБ» — ДРБ). Разделы (Программирование, Дизайн, …) — заголовки строк над продуктами (product.direction, method протянуто). B — название в CRM для клиентов с СПО/ВО (ПП, ПК), C — для клиентов без СПО/ВО (ДО); D — стоимость на сайте (product.price), E — в рассрочку, F — максимальный срок рассрочки, G — единовременно (со скидкой): E–G — акция «РАСПРОДАЖА» из шапки. Доступы к демо-курсам (логины) не переносить.`,
        },
    ],
    short: [
        {
            sheet: 'Краткосрочные курсы (разбивка по направлениям)',
            target: 'courses',
            nameColumns: ['E'],
            firstDataRow: 4,
            headerRows: [3],
            sideColumns: ['A'],
            cardRows: [1, 2],
            hint: `${COURSE_RULE} Книга «Реестр короткосрочных курсов»: строки 1–2 листа (related card) — общие для всех курсов формат «ДО: самостоятельное изучение», стоимость 7 500 руб. и срок: бери их method «по ссылке». Запись — альтернативный курс (E) для специальности колледжа (B) и квалификации (C) с приоритетом (D); один курс встречается у нескольких специальностей — каждая строка отдельная запись. Держатель не указан — не заполняй.`,
        },
    ],
    basta: [
        {
            sheet: 'Матрица',
            target: 'courses',
            nameColumns: ['A'],
            firstDataRow: 2,
            headerRows: [1],
            singleCellHeaders: true,
            excludeHeaders: CONTACT_HEADERS,
            hint: `${COURSE_RULE} Книга «Школа музыки Басты»: держатель — «Школа музыки Басты». Разделы ВО, СПО, ДПО, лагерь — заголовки строк (product.kind/direction, method протянуто); программы ВО/СПО школы тоже переносим сюда как продукты школы. B — стоимость с пометкой периода («руб. (год)»), C — маркетинговые скидки/акции.`,
        },
    ],
    cp: [
        {
            sheet: 'МВА',
            target: 'courses',
            nameColumns: ['A'],
            firstDataRow: 4,
            headerRows: [2, 3],
            hint: `${COURSE_RULE} Книга ЦП, лист «МВА»: держатель — «Синергия». B — срок с часами («24 месяца (1800 часов)»: срок в product.duration, часы в product.hours), F — вид программы (product.kind), I — ссылка на «МБ МВА» (related methodical_base: описание в content.* по смыслу колонок МБ, method «по ссылке»).`,
        },
        {
            sheet: 'Курсы факультетов',
            target: 'courses',
            nameColumns: ['B'],
            facultyColumn: 'A',
            firstDataRow: 2,
            headerRows: [1],
            excludeHeaders: CONTACT_HEADERS,
            hint: `${COURSE_RULE} Книга ЦП: курсы факультетов Университета «Синергия»: держатель — «Синергия», факультет из колонки A — product.direction. E — «3 месяца (72 часа)»: срок и часы.`,
        },
        {
            sheet: 'ЦИ и Соло ',
            target: 'courses',
            nameColumns: ['O'],
            firstDataRow: 13,
            headerRows: [12],
            blocks: [{ name: 'Наши основные продукты', rows: [13, 17] }],
            sideColumns: ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'],
            cardRows: [18, 89],
            hint: `${COURSE_RULE} Книга ЦП, база знаний Центра Интеллекта: держатель — «Центр Интеллекта». Продукты — таблица O–AL «Наши основные продукты» (объединённые ячейки по три колонки: бери первую); AG — цена (для студентов Синергии и стандартная — разные поля). Строки FAQ ниже — related card (описание, method «по ссылке»).`,
        },
        {
            sheet: 'МБ Школа',
            target: 'courses',
            nameColumns: ['A', 'C'],
            firstDataRow: 2,
            headerRows: [1],
            excludeHeaders: CONTACT_HEADERS,
            hint: `${COURSE_RULE} Книга ЦП, описания продуктов Онлайн-школы «Синергия»: держатель — «Онлайн-школа Синергия». Запись — тариф (A) × форма обучения (C); цен на листе нет. Тексты (о программе, преподаватели, преимущества, особенности, документы, успешные студенты) переносятся целиком в content.* — предложи поля по образцу листа программ.`,
        },
        {
            sheet: 'Онлайн школа',
            target: 'reference',
            nameColumns: [],
            programRows: [2],
            title: 'Онлайн-школа: ссылка на таблицу держателя',
            hint: 'Лист-заглушка ЦП: «Всегда актуальная информация по ОШ теперь по ссылке держателя». ref.kind «внешний источник», ref.name — «Онлайн-школа», ref.link — текст и гиперссылка ячейки.',
        },
        {
            sheet: 'ЕГЭ/ОГЭ',
            target: 'reference',
            nameColumns: [],
            programRows: [1],
            title: 'ЕГЭ/ОГЭ: ссылка на таблицу держателя',
            hint: 'Лист-заглушка ЦП: «Всегда актуальная информация по ЕГЭ/ОГЭ теперь по ссылке держателя». ref.kind «внешний источник», ref.name — «ЕГЭ/ОГЭ», ref.link — текст и гиперссылка ячейки.',
        },
        {
            sheet: 'Способы оплаты',
            target: 'reference',
            nameColumns: ['A'],
            firstDataRow: 2,
            headerRows: [1],
            blocks: [
                { name: 'Партнёры по оплате', rows: [2, 10] },
                { name: 'Поскредит/Ванта: дисконт рассрочек', rows: [18, 38] },
            ],
            blockHeaderRows: [19, 20],
            hint: 'Книга ЦП, способы оплаты обучения в Синергии: ref.kind «способ оплаты». Блок «Партнёры по оплате»: A — партнёр, B — условия кредитования, C — ставка (в xlsx-выгрузке доля: 0.03 = 3%), D — как оформить, E — доп. информация. Блок «Поскредит/Ванта»: продукт рассрочки (A), скидка (B), нагрузка на клиента (C). Логины и пароли не переносить.',
        },
        {
            sheet: 'Памятка по группам продуктов',
            target: 'reference',
            nameColumns: ['B'],
            firstDataRow: 2,
            headerRows: [1],
            hint: 'Книга ЦП, группы продуктов CRM: ref.kind «группа продуктов», B — обозначение ГП (ref.name), C — когда проставлять (ref.conditions), D — описание, E–F — исключения.',
        },
        {
            sheet: 'Скидки Синергия и МАП',
            target: 'reference',
            nameColumns: ['B'],
            firstDataRow: 6,
            headerRows: [5],
            hint: 'Книга ЦП, регламент скидок Синергии и МАП: ref.kind «скидка», ref.holder — Синергия или МАП по заголовку блока; разделы «I. Скидки социально незащищенным лицам» и т. п. — заголовки строк (ref.section, method протянуто). C — размер скидки (в xlsx-выгрузке доля: 0.15 = 15%, пиши как в ячейке или «15%» с method разобрано), D — период действия, E–F — документы-основания, G–H — кто оформляет.',
        },
        {
            sheet: 'Рег ставки',
            target: 'reference',
            nameColumns: ['A'],
            firstDataRow: 7,
            headerRows: [5, 6],
            hint: 'Книга ЦП, региональные ставки Синергии: ref.kind «региональная ставка», запись — субъект РФ или город (A); заголовки федеральных округов — ref.section (протянуто). B–D — ставки ДО (СПО, БАК, МАГ), F–H — ставки ПКО онлайн (СПО, БАК, МАГ; «190 000/ 155 000» — первый год / следующие). Поля ставок предлагай по образцу ref.rate.<форма>.<уровень>.',
        },
    ],
    theatre: [
        {
            sheet: 'Главная',
            target: 'courses',
            nameColumns: ['E'],
            firstDataRow: 8,
            headerRows: [6, 7],
            blocks: [{ name: 'Не академические продукты', rows: [8, 13] }],
            sideColumns: ['B', 'C', 'D'],
            hint: `${COURSE_RULE} Книга ТФ, обзор продуктов Театрального факультета: держатель — «Театральный факультет». Академические программы (B–D) перенесены в первом прогоне и во вход не попадают; запись — не академический продукт (E — программа, F — срок, G — стоимость).`,
        },
        {
            sheet: 'Взрослые ДПО',
            target: 'courses',
            nameColumns: ['A'],
            firstDataRow: 11,
            headerRows: [10],
            blocks: [{ name: 'ДПО для взрослых', rows: [11, 16] }],
            cardRows: [17, 25],
            hint: `${COURSE_RULE} Книга ТФ: держатель — «Театральный факультет». C — стоимость («130.000»: точка — разделитель тысяч, пиши как в ячейке); «нет набора»/«Временно не набирается» — статус набора, не дата. Строки 17–25 — педагоги и преимущества (related card).`,
        },
        {
            sheet: 'Детские продукты',
            target: 'courses',
            nameColumns: ['A'],
            firstDataRow: 17,
            headerRows: [16],
            blocks: [{ name: 'Детские продукты', rows: [17, 26] }],
            cardRows: [27, 32],
            hint: `${COURSE_RULE} Книга ТФ: держатель — «Театральный факультет». D — набор в группы (возраст, форма, сезон лагеря), B — ID товара (у лагеря и подготовки — несколько ID с пояснением), I — стоимость. Строки 27–32 — педагоги (related card).`,
        },
        {
            sheet: 'Мероприятия',
            target: 'reference',
            nameColumns: [],
            programRows: [1],
            title: 'Театральный факультет · Мероприятия',
            cardRows: [2, 21],
            hint: 'Книга ТФ, мероприятия (пробные занятия, паблик-токи, мастер-классы) и скрипты фоллоу-апа: одна запись ref.kind «мероприятия», ref.holder «Театральный факультет»; тексты строк карточки — в ref.description/ref.conditions целиком, ссылки — ref.link. Контакты сотрудников не переносить.',
        },
        {
            sheet: 'Партнёры',
            target: 'reference',
            nameColumns: ['A'],
            firstDataRow: 1,
            mergedRepeat: true,
            hint: 'Книга ТФ, партнёры Театрального факультета: ref.kind «партнёр», ref.holder «Театральный факультет», ref.name — партнёр (ячейки A объединены по вертикали).',
        },
        {
            sheet: 'Конкуренты',
            target: 'reference',
            nameColumns: ['B'],
            firstDataRow: 1,
            headerRows: [2],
            hint: 'Книга ТФ, конкуренты: ref.kind «конкурент», ref.section — уровень по заголовку блока (СПЕЦИАЛИТЕТ, МАГИСТРАТУРА, КОЛЛЕДЖ). У блока МАГИСТРАТУРА своей шапки нет: C — условия поступления, D — число мест, E — стоимость в год. «-» = пусто.',
        },
    ],
};

/** Первая строка данных листа; для листов без описания в SHEET_LAYOUTS — 1. */
export function firstDataRowOf(sheet: string): number {
    const key = Object.keys(SHEET_LAYOUTS).find((name) => sameSheet(name, sheet));
    return (key === undefined ? undefined : SHEET_LAYOUTS[key]?.firstDataRow) ?? 1;
}

/** Лист МБ: колонка названия программы и первая строка данных (для сверки ссылок и поиска по названию, D5). */
export interface MbSheet {
    readonly sheet: string;
    readonly titleColumn: string;
    readonly firstDataRow: number;
}

/** Колонки названий МБ: C у МБ СПО/БАК/МАГ/АСП/МТИ/ЮФУБГИСПИГ (в МБ БАК «Направление  Профиль: X»), B у МБ МАП. */
export const MB_SHEETS: readonly MbSheet[] = [
    { sheet: 'МБ СПО', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ СПО') },
    { sheet: 'МБ БАК', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ БАК') },
    { sheet: 'МБ МАГ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МАГ') },
    { sheet: 'МБ АСП', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ АСП') },
    { sheet: 'МБ МТИ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ МТИ') },
    { sheet: 'МБ МАП', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ МАП') },
    // в оригинале на 20.11: A — «ЦП», B — вуз и уровень («БГИ СПО»), C — название программы
    { sheet: 'МБ ЮФУБГИСПИГ', titleColumn: 'C', firstDataRow: firstDataRowOf('МБ ЮФУБГИСПИГ') },
    { sheet: 'МБ квалификация', titleColumn: 'B', firstDataRow: firstDataRowOf('МБ квалификация') },
    // «МБ ПО» без пробела: строки 1-2 — шапка, D — образовательная программа. «МБ ПО » с пробелом не учитывается (D11).
    { sheet: 'МБ ПО', titleColumn: 'D', firstDataRow: 3 },
    // МБ Тайского филиала: строка 2 — шапка, B — название программы
    { sheet: 'МБ международка', titleColumn: 'B', firstDataRow: 3 },
    // 1б: сравнение программ MBA, A — название («MBA Foundation (очно)»)
    { sheet: 'МБ МВА', titleColumn: 'A', firstDataRow: 2 },
];

/**
 * Колонки ссылок `LINK_RELATIONS` (sheets-qa) описаны по xlsx от 04.11. В оригинале ЦП на 20.11 у БАК/СПЦ
 * колонки сдвинуты на одну вправо: «Квал» — H, «ПО» — I, «Мобильные блоки» (МБ) — AA.
 */
const CURRENT_LINK_COLUMNS: Readonly<Record<string, string>> = {
    'БАКСПЦ!methodical_base': 'AA',
    'БАКСПЦ!qualification_project': 'H',
    'БАКСПЦ!profession': 'I',
};

/** Правила связей «прайс -> МБ» для живой книги ЦП: `LINK_RELATIONS` с поправкой колонок. */
export const PRICE_LINK_RULES: readonly LinkRelationRule[] = [
    ...LINK_RELATIONS.map((rule) => {
        const column = CURRENT_LINK_COLUMNS[`${rule.sheet}!${rule.relation}`];
        return column === undefined ? rule : { ...rule, column };
    }),
    // Международка: МБ только у Тайского филиала (I24 -> МБ международка!3); у Малайзии МБ нет — по названию не связываем
    { sheet: 'Международка', column: 'I', relation: 'methodical_base', targetSheet: 'МБ международка', rows: [[20, 60]] },
    // 1б: МВА!I «МБ» -> «МБ МВА». Названия МБ короткие («Executive MBA (очно)») и не проходят сверку: ссылке доверяем с пометкой
    { sheet: 'МВА', column: 'I', relation: 'methodical_base', targetSheet: 'МБ МВА', trustLink: true } as LinkRelationRule & { trustLink: true },
];

/** Лист «МБ ПО » с пробелом не учитывается (D11); «МБ ПО» без пробела — учитывается. */
export const EXCLUDED_SHEET_NAMES: ReadonlySet<string> = new Set(['МБ ПО ']);

/** Имя листа в Google-книге, если оно отличается от xlsx-экспорта (в xlsx «/» в именах листов запрещён и вырезается). */
export const GOOGLE_SHEET_NAMES: Readonly<Record<string, string>> = {
    БАКСПЦ: 'БАК/СПЦ',
    АСПОРД: 'АСП/ОРД',
    ЮФУБГИСПИГ: 'ЮФУ/БГИ/СПИГ',
    'МБ ЮФУБГИСПИГ': 'МБ ЮФУ/БГИ/СПИГ',
    ЕГЭОГЭ: 'ЕГЭ/ОГЭ',
};

export function googleSheetName(name: string): string {
    return GOOGLE_SHEET_NAMES[name.trim()] ?? name;
}
