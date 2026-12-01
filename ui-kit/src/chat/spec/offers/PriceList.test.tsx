import { render, screen, within } from '@testing-library/react'
import { must } from '../../../test-utils'
import { describe, expect, it } from 'vitest'
import { courseOffers, plain, programOffers } from './fixtures'
import { PriceList, formatRub } from './PriceList'

function groups() {
  return screen.getAllByRole('group')
}

describe('formatRub', () => {
  it('groups thousands and adds the ruble sign', () => {
    expect(plain(formatRub(460000))).toBe('460 000 ₽')
    expect(plain(formatRub(950))).toBe('950 ₽')
  })

  it('shows a dash for a missing amount', () => {
    expect(formatRub(null)).toBe('—')
  })
})

describe('PriceList · program', () => {
  it('groups by study format in the order of the response', () => {
    render(<PriceList offers={programOffers()} />)
    expect(groups().map((g) => g.getAttribute('aria-label'))).toEqual([
      'ПКО — программа классического обучения',
      'Очно-заочная (дистанционная) — ДО',
    ])
  })

  it('shows the first-year and next-years column headings in each group', () => {
    render(<PriceList offers={programOffers()} />)
    for (const group of groups()) {
      expect(within(group).getByText('1-й год')).toBeTruthy()
      expect(within(group).getByText('далее, в год')).toBeTruthy()
    }
  })

  it('shows the base with the duration, both amounts and the note', () => {
    render(<PriceList offers={programOffers()} />)
    const [first, second] = groups()
    expect(within(must(first)).getByText('11 кл., 4 г')).toBeTruthy()
    expect(within(must(first)).getByText(/^460 000 ₽$/, { normalizer: plain })).toBeTruthy()
    expect(within(must(first)).getByText(/^425 000 ₽$/, { normalizer: plain })).toBeTruthy()
    expect(within(must(second)).getAllByRole('listitem')).toHaveLength(2)
    expect(within(must(second)).getByText('СПО, 3 г 6 мес')).toBeTruthy()
    expect(within(must(second)).getByText('Срок с ПО: 3 г')).toBeTruthy()
  })

  it('puts the guarantee price on a separate labelled row', () => {
    const offers = programOffers({
      offers: [
        {
          studyFormat: 'ПКО',
          admissionBase: '11 кл.',
          tariff: null,
          duration: '4 г',
          hours: null,
          notes: null,
          prices: [
            { kind: 'standard', firstYear: 460000, nextYears: 425000 },
            { kind: 'guarantee', firstYear: 490000, nextYears: 455000 },
          ],
        },
      ],
    })
    render(<PriceList offers={offers} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(must(rows[0])).queryByText('С гарантией трудоустройства')).toBeNull()
    expect(within(must(rows[1])).getByText('С гарантией трудоустройства')).toBeTruthy()
    expect(within(must(rows[1])).getByText(/^490 000 ₽$/, { normalizer: plain })).toBeTruthy()
    expect(within(must(rows[1])).getByText(/^455 000 ₽$/, { normalizer: plain })).toBeTruthy()
  })

  it('shows every sum of a large offer', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      studyFormat: `Форма ${String(i % 4)}`,
      admissionBase: '11 кл.',
      tariff: null,
      duration: `${String(i + 1)} г`,
      hours: null,
      notes: null,
      prices: [{ kind: 'standard' as const, firstYear: 100000 + i, nextYears: 90000 + i }],
    }))
    render(<PriceList offers={programOffers({ offers: many })} />)
    expect(groups()).toHaveLength(4)
    expect(screen.getAllByRole('listitem')).toHaveLength(14)
  })

  it('shows a dash for a null sum', () => {
    const offers = programOffers({
      offers: [
        {
          studyFormat: 'ПКО',
          admissionBase: null,
          tariff: null,
          duration: '4 г',
          hours: null,
          notes: null,
          prices: [{ kind: 'standard', firstYear: 460000, nextYears: null }],
        },
      ],
    })
    render(<PriceList offers={offers} />)
    const row = screen.getByRole('listitem')
    expect(within(row).getByText('—')).toBeTruthy()
    expect(within(row).getByText('4 г')).toBeTruthy()
  })

  it('names a group without a study format', () => {
    const offers = programOffers({
      offers: [
        { studyFormat: null, admissionBase: '11 кл.', tariff: null, duration: null, hours: null, notes: null, prices: [{ kind: 'standard', firstYear: 1000, nextYears: null }] },
      ],
    })
    render(<PriceList offers={offers} />)
    expect(groups()[0]?.getAttribute('aria-label')).toBe('Форма обучения не указана')
  })

  it('tells that the catalog has no prices', () => {
    render(<PriceList offers={programOffers({ offers: [], priceRange: null })} />)
    expect(screen.getByText('Цен в каталоге нет')).toBeTruthy()
    expect(screen.getByText('Уточните стоимость в приёмной комиссии.')).toBeTruthy()
  })
})

describe('PriceList · course', () => {
  it('shows the group with hours and duration and the three kinds of payment', () => {
    render(<PriceList offers={courseOffers()} />)
    const [group] = groups()
    expect(group?.getAttribute('aria-label')).toBe('252 ч, 6 мес')
    const rows = within(must(group)).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(within(must(rows[0])).getByText('Полная цена')).toBeTruthy()
    expect(within(must(rows[0])).getByText(/^226 590 ₽$/, { normalizer: plain })).toBeTruthy()
    expect(within(must(rows[1])).getByText('В рассрочку')).toBeTruthy()
    expect(within(must(rows[2])).getByText('Единовременно')).toBeTruthy()
  })

  it('does not show the column headings of a program', () => {
    render(<PriceList offers={courseOffers()} />)
    expect(screen.queryByText('1-й год')).toBeNull()
  })

  it('puts the tariff and the form into the group name', () => {
    const offers = courseOffers({
      offers: [{ studyFormat: 'Онлайн', tariff: 'Премиум', hours: 72, duration: '2 мес', notes: null, prices: [{ kind: 'full', amount: 5000 }] }],
    })
    render(<PriceList offers={offers} />)
    expect(groups()[0]?.getAttribute('aria-label')).toBe('Премиум, Онлайн, 72 ч, 2 мес')
  })

  it('shows a dash for a null amount', () => {
    const offers = courseOffers({
      offers: [{ studyFormat: null, tariff: null, hours: null, duration: '1 мес', notes: null, prices: [{ kind: 'full', amount: null }] }],
    })
    render(<PriceList offers={offers} />)
    expect(within(screen.getByRole('listitem')).getByText('—')).toBeTruthy()
  })
})
