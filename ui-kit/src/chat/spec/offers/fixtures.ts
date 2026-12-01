import type { CatalogOffers, CourseOffers, ProgramOffers } from './types'

export function programOffers(overrides: Partial<ProgramOffers> = {}): ProgramOffers {
  return {
    sourceId: 'ПРГ-0160',
    kind: 'program',
    title: 'Предпринимательство',
    priceRange: { min: 180000, max: 460000, period: 'first_year' },
    offers: [
      {
        studyFormat: 'ПКО — программа классического обучения',
        admissionBase: '11 кл.',
        tariff: null,
        duration: '4 г',
        hours: null,
        notes: null,
        prices: [{ kind: 'standard', firstYear: 460000, nextYears: 425000 }],
      },
      {
        studyFormat: 'Очно-заочная (дистанционная) — ДО',
        admissionBase: '11 кл.',
        tariff: null,
        duration: '4 г 6 мес',
        hours: null,
        notes: null,
        prices: [{ kind: 'standard', firstYear: 180000, nextYears: 170000 }],
      },
      {
        studyFormat: 'Очно-заочная (дистанционная) — ДО',
        admissionBase: 'СПО',
        tariff: null,
        duration: '3 г 6 мес',
        hours: null,
        notes: 'Срок с ПО: 3 г',
        prices: [{ kind: 'standard', firstYear: 200000, nextYears: 190000 }],
      },
    ],
    documents: [
      { kind: 'curriculum', title: 'Учебный план', note: 'Предпринимательство', url: 'https://example.com/plan.pdf' },
      { kind: 'product_presentation', title: 'Презентация', note: null, url: null },
    ],
    ...overrides,
  }
}

export function courseOffers(overrides: Partial<CourseOffers> = {}): CourseOffers {
  return {
    sourceId: 'КРС-0143',
    kind: 'course',
    title: 'Менеджер проектов + ИИ',
    priceRange: { min: 226590, max: 226590, period: 'course' },
    offers: [
      {
        studyFormat: null,
        tariff: null,
        hours: 252,
        duration: '6 мес',
        notes: null,
        prices: [
          { kind: 'full', amount: 226590 },
          { kind: 'installment', amount: 240000 },
          { kind: 'lump_sum', amount: 200000 },
        ],
      },
    ],
    documents: [],
    ...overrides,
  }
}

export const noPrices: CatalogOffers = programOffers({ priceRange: null, offers: [], documents: [] })

/** Сумма в тексте с обычными пробелами (формат использует неразрывные). */
export function plain(text: string | null): string {
  return (text ?? '').replace(/[\u00a0\u202f]/g, ' ')
}
