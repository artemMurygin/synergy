import { createHash } from 'node:crypto';

import type {
    CatalogPlan,
    CourseInfoRow,
    CourseTariff,
    ProgramExamKind,
    ProgramExamRow,
    ProgramInfoRow,
} from './catalog-plan';
import { facultyWithoutAddress } from './normalization/faculty';

export type SearchDocumentOwnerType = 'program' | 'course';

/** Поисковый документ программы или курса до записи в БД. */
export interface SearchDocumentDraft {
    readonly ownerType: SearchDocumentOwnerType;
    readonly ownerId: string;
    readonly summary: string;
    readonly contentHash: string;
}

/** Имена справочников: копия seed 048 в порядке seed (порядок задаёт порядок вариантов). */
export const PROGRAM_LEVEL_NAMES: Readonly<Record<string, string>> = {
    АСП: 'Аспирантура',
    БАК: 'Бакалавриат',
    МАГ: 'Магистратура',
    СПО: 'Среднее профессиональное образование',
    СПЦ: 'Специалитет',
    ОРД: 'Ординатура',
};

export const ADMISSION_BASE_NAMES: Readonly<Record<string, string>> = {
    grade9: '9 кл.',
    grade11: '11 кл.',
    spo: 'СПО',
    vo: 'ВО',
};

export const STUDY_FORMAT_NAMES: Readonly<Record<string, string>> = {
    pko: 'ПКО — программа классического обучения',
    pko_online: 'ПКО онлайн',
    pvo_full: 'ПВО очная — программа вечернего обучения',
    pvo_mixed: 'ПВО очно-заочная',
    pvd_full: 'ПВД очная — программа выходного дня',
    pvd_mixed: 'ПВД очно-заочная',
    distance: 'Очно-заочная (дистанционная) — ДО',
    distance_tutor: 'Очно-заочная с поддержкой преподавателя (дистанционная)',
    hybrid: 'Гибридная',
    tf: 'Форма не указана (ТФ)',
    pvdr: 'ПВДр — программа выходного дня с трудоустройством',
    pzo: 'ПЗО — программа заочного обучения',
    course_do: 'ДО',
    course_do_self: 'ДО: самостоятельное изучение',
    course_online: 'Онлайн',
    course_online_recorded: 'Онлайн-обучение в записи',
    course_online_live: 'Live-формат (прямые трансляции)',
    course_online_3_modules: 'Онлайн + 3 очных модуля',
    course_offline: 'Очно',
    course_correspondence: 'Заочная',
    course_non_academic_online: 'Неакадемический товар, онлайн',
    course_family_attached: 'Семейная с прикреплением',
    course_family_unattached: 'Семейная без прикрепления',
    course_self_education: 'Самообразование',
};

export const COURSE_KIND_NAMES: Readonly<Record<string, string>> = {
    ПП: 'Профессиональная переподготовка',
    ПК: 'Повышение квалификации',
    ДПО: 'Дополнительное профессиональное образование',
    MBA: 'MBA',
    ПО: 'Профессиональное обучение',
    ДО: 'ДО',
    лагерь: 'Лагерь',
    курс: 'Курс',
    пакет: 'Пакет',
    'мастер-класс': 'Мастер-класс',
};

const TARIFF_ORDER: readonly CourseTariff[] = ['default', 'basic', 'optima', 'premium'];
const TARIFF_NAMES: Readonly<Record<CourseTariff, string | null>> = {
    default: null,
    basic: 'Базовый',
    optima: 'Оптимальный',
    premium: 'Премиум',
};

/** Разделы program_info после явно перечисленных в шаблоне (порядок D9/D10). */
const PROGRAM_SECTIONS: readonly (readonly [keyof ProgramInfoRow, string])[] = [
    ['about', 'О программе'],
    ['disciplines', 'Дисциплины'],
    ['practice', 'Практика'],
    ['careers', 'Кем работать'],
    ['teachers', 'Преподаватели'],
    ['alumni', 'Выпускники'],
    ['studyProcess', 'Учебный процесс'],
    ['graduation', 'Выпускная работа'],
    ['teachingCareer', 'Педагогическая карьера'],
    ['advantages', 'Преимущества'],
    ['extra', 'Дополнительно'],
    ['facilities', 'Инфраструктура'],
    ['freshmanKit', 'Набор первокурсника'],
    ['goals', 'Цели обучения'],
];

const COURSE_SECTIONS: readonly (readonly [keyof CourseInfoRow, string])[] = [
    ['about', 'О курсе'],
    ['advantages', 'Преимущества'],
    ['studyProcess', 'Формат обучения'],
    ['disciplines', 'Дисциплины'],
    ['audience', 'Для кого'],
    ['practice', 'Практика'],
    ['teachers', 'Преподаватели'],
    ['goals', 'Результат'],
    ['alumni', 'Успешные студенты'],
    ['admissionDocuments', 'Документы для поступления'],
    ['faq', 'Вопросы и ответы'],
];

/** Хеш: переводы строк `\n`, без хвостовых пробелов строк, SHA-256 hex (D10). */
export function contentHashOf(summary: string): string {
    const normalized = summary
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n');
    return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/** Сумма: целая часть с пробелом тысяч, копейки только ненулевые («82 404,50»). */
export function formatAmount(amount: number): string {
    const cents = Math.round(amount * 100);
    const whole = Math.floor(cents / 100);
    const fraction = cents % 100;
    const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return fraction === 0 ? grouped : `${grouped},${String(fraction).padStart(2, '0')}`;
}

function formatRange(amounts: readonly number[]): string | null {
    if (amounts.length === 0) return null;
    const min = Math.min(...amounts);
    const max = Math.max(...amounts);
    return min === max ? formatAmount(min) : `${formatAmount(min)}–${formatAmount(max)}`;
}

/** «Цены: от X до Y ₽» — только если различных сумм больше одной (одна сумма уже есть в варианте). */
function pricesLine(amounts: readonly number[]): string | null {
    if (amounts.length === 0) return null;
    const min = Math.min(...amounts);
    const max = Math.max(...amounts);
    return min === max ? null : `Цены: от ${formatAmount(min)} до ${formatAmount(max)} ₽`;
}

function line(label: string, value: string | null | undefined): string | null {
    return value === null || value === undefined || value.trim() === ''
        ? null
        : `${label}: ${value}`;
}

function indexIn(order: readonly string[], code: string | null): number {
    if (code === null) return order.length;
    const index = order.indexOf(code);
    return index < 0 ? order.length : index;
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
    const map = new Map<string, T[]>();
    for (const item of items) {
        const key = keyOf(item);
        const list = map.get(key);
        if (list) list.push(item);
        else map.set(key, [item]);
    }
    return map;
}

function present(lines: readonly (string | null)[]): string[] {
    return lines.filter((item): item is string => item !== null);
}

const BASE_ORDER = Object.keys(ADMISSION_BASE_NAMES);
const EXAM_KIND_ORDER: readonly ProgramExamKind[] = ['required', 'choice', 'all', 'audition'];

/** Подпись строки испытания: «11 кл., обязательные», «СПО», «любая база», «прослушивание». */
function examLabel(exam: ProgramExamRow): string {
    const base =
        exam.admissionBaseCode === null
            ? 'любая база'
            : (ADMISSION_BASE_NAMES[exam.admissionBaseCode] ?? exam.admissionBaseCode);
    switch (exam.kind) {
        case 'required':
            return `${base}, обязательные`;
        case 'choice':
            return `${base}, по выбору`;
        case 'audition':
            return exam.admissionBaseCode === null ? 'прослушивание' : `${base}, прослушивание`;
        case 'all':
            return base;
    }
}

/** Блок «Вступительные испытания» (D4): по базе (порядок seed) и виду, текст в одну строку. */
function examLines(exams: readonly ProgramExamRow[]): string[] {
    if (exams.length === 0) return [];
    const sorted = [...exams].sort(
        (a, b) =>
            indexIn(BASE_ORDER, a.admissionBaseCode) - indexIn(BASE_ORDER, b.admissionBaseCode) ||
            EXAM_KIND_ORDER.indexOf(a.kind) - EXAM_KIND_ORDER.indexOf(b.kind),
    );
    return [
        'Вступительные испытания:',
        ...sorted.map((exam) => `- ${examLabel(exam)}: ${exam.text.replace(/\s*\r?\n\s*/g, ' ')}`),
    ];
}

const FORMAT_ORDER = Object.keys(STUDY_FORMAT_NAMES);

/** Документы для всех программ, затем всех курсов плана (D9, D10). Детерминированно. */
export function buildSearchDocuments(plan: CatalogPlan): SearchDocumentDraft[] {
    const organisationName = new Map(plan.organisations.map((item) => [item.id, item.name]));
    const programInfo = new Map(plan.programInfos.map((item) => [item.id, item]));
    const courseInfo = new Map(plan.courseInfos.map((item) => [item.id, item]));
    const offersByProgram = groupBy(plan.programOffers, (offer) => offer.programId);
    const pricesByOffer = groupBy(plan.offerPrices, (price) => price.offerId);
    const examsByProgram = groupBy(plan.programExams, (exam) => exam.programId);
    const offersByCourse = groupBy(plan.courseOffers, (offer) => offer.courseId);
    const pricesByCourseOffer = groupBy(plan.coursePrices, (price) => price.courseOfferId);

    const documents: SearchDocumentDraft[] = [];
    const add = (ownerType: SearchDocumentOwnerType, ownerId: string, lines: string[]): void => {
        const summary = lines.join('\n');
        documents.push({ ownerType, ownerId, summary, contentHash: contentHashOf(summary) });
    };

    for (const program of plan.programs) {
        const info =
            program.programInfoId === null ? undefined : programInfo.get(program.programInfoId);
        const title = program.specialization ?? program.direction;
        const heading =
            title === null
                ? null
                : `Программа: ${title}${program.profile === null ? '' : `, профиль: ${program.profile}`}`;
        const directionParts = present([
            program.direction,
            program.directionCode === null ? null : `код: ${program.directionCode}`,
        ]);

        const offers = [...(offersByProgram.get(program.id) ?? [])].sort(
            (a, b) =>
                indexIn(FORMAT_ORDER, a.studyFormatCode) -
                    indexIn(FORMAT_ORDER, b.studyFormatCode) ||
                indexIn(BASE_ORDER, a.admissionBaseCode) - indexIn(BASE_ORDER, b.admissionBaseCode),
        );
        const variantLines = offers.map((offer) => {
            const amounts = (pricesByOffer.get(offer.id) ?? []).map((price) => price.amount);
            const range = formatRange(amounts);
            const parts = present([
                STUDY_FORMAT_NAMES[offer.studyFormatCode] ?? offer.studyFormatCode,
                offer.admissionBaseCode === null
                    ? null
                    : `база ${ADMISSION_BASE_NAMES[offer.admissionBaseCode] ?? offer.admissionBaseCode}`,
                offer.duration === null ? null : `срок ${offer.duration}`,
                range === null ? null : `цена ${range} ₽`,
            ]);
            return `- ${parts.join(', ')}`;
        });
        const allAmounts = offers.flatMap((offer) =>
            (pricesByOffer.get(offer.id) ?? []).map((price) => price.amount),
        );

        const lines = present([
            heading,
            line(
                'Уровень',
                program.levelCode === null
                    ? null
                    : (PROGRAM_LEVEL_NAMES[program.levelCode] ?? program.levelCode),
            ),
            line(
                'Вуз',
                program.organisationId === null
                    ? null
                    : organisationName.get(program.organisationId),
            ),
            directionParts.length === 0 ? null : `Направление: ${directionParts.join('; ')}`,
            line('Специальность', program.specialization),
            line(
                'Факультет',
                program.faculty === null ? null : facultyWithoutAddress(program.faculty),
            ),
            line('Квалификация', program.qualificationDiploma),
            line('Учёная степень', info?.academicDegree),
        ]);
        if (variantLines.length > 0) lines.push('Варианты обучения:', ...variantLines);
        const prices = pricesLine(allAmounts);
        if (prices !== null) lines.push(prices);
        lines.push(...examLines(examsByProgram.get(program.id) ?? []));
        if (info) {
            lines.push(...present(PROGRAM_SECTIONS.map(([key, label]) => line(label, info[key]))));
        }
        add('program', program.id, lines);
    }

    for (const course of plan.courses) {
        const info = course.courseInfoId === null ? undefined : courseInfo.get(course.courseInfoId);
        const offers = [...(offersByCourse.get(course.id) ?? [])].sort(
            (a, b) =>
                TARIFF_ORDER.indexOf(a.tariff) - TARIFF_ORDER.indexOf(b.tariff) ||
                indexIn(FORMAT_ORDER, a.studyFormatCode) - indexIn(FORMAT_ORDER, b.studyFormatCode),
        );
        const fullPrice = (offerId: string): number[] =>
            (pricesByCourseOffer.get(offerId) ?? [])
                .filter((price) => price.kind === 'full')
                .map((price) => price.amount);

        const variantLines = offers.map((offer) => {
            const tariff = TARIFF_NAMES[offer.tariff];
            const amounts = fullPrice(offer.id);
            const parts = present([
                tariff === null ? null : `тариф ${tariff}`,
                offer.studyFormatCode === null
                    ? null
                    : (STUDY_FORMAT_NAMES[offer.studyFormatCode] ?? offer.studyFormatCode),
                offer.duration === null ? null : `срок ${offer.duration}`,
                offer.hours === null ? null : `${String(offer.hours)} ч`,
                amounts.length === 0 ? null : `цена ${formatRange(amounts) ?? ''} ₽`,
            ]);
            return `- ${parts.join(', ')}`;
        });
        const allAmounts = offers.flatMap((offer) => fullPrice(offer.id));

        const lines = present([
            line('Курс', course.name),
            line(
                'Вид',
                course.kindCode === null
                    ? null
                    : (COURSE_KIND_NAMES[course.kindCode] ?? course.kindCode),
            ),
            line(
                'Организация',
                course.organisationId === null ? null : organisationName.get(course.organisationId),
            ),
            line('Направление', course.direction),
            line('Документ', course.document),
        ]);
        if (variantLines.length > 0) lines.push('Варианты:', ...variantLines);
        const prices = pricesLine(allAmounts);
        if (prices !== null) lines.push(prices);
        if (info) {
            lines.push(...present(COURSE_SECTIONS.map(([key, label]) => line(label, info[key]))));
        }
        add('course', course.id, lines);
    }

    return documents;
}
