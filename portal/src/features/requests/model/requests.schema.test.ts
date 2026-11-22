import { describe, expect, it } from 'vitest'
import { requestSchema } from '@/lib/schemas'
import { REQUEST_BADGE_CLASS, REQUEST_STATUS_LABEL } from '@/lib/status-labels'
import {
  DETAIL_TEXT_MAX_LENGTH,
  PROCESS_TEXT_MAX_LENGTH,
  parseRequestForm,
  type RequestFormValues
} from './requests.schema'

const valid: RequestFormValues = {
  title: 'Сверка актов',
  currentProcess: 'Сверяю акты вручную',
  desiredOutcome: 'Акты сверяются сами',
  dataSources: '1С',
  companyBenefit: 'Меньше ошибок',
  priorUsage: 'no',
  priorUsageDetails: '',
  count: '5',
  period: 'week',
  minutesPerRun: '20',
  peopleCount: '3'
}

describe('parseRequestForm', () => {
  it('turns correct values into the request body', () => {
    expect(parseRequestForm(valid)).toEqual({
      ok: true,
      data: {
        title: 'Сверка актов',
        currentProcess: 'Сверяю акты вручную',
        desiredOutcome: 'Акты сверяются сами',
        dataSources: '1С',
        companyBenefit: 'Меньше ошибок',
        priorUsage: { used: false },
        frequency: { count: 5, period: 'week' },
        minutesPerRun: 20,
        peopleCount: 3,
        attachmentFileIds: []
      }
    })
  })

  it('puts the attachment ids into the body', () => {
    const result = parseRequestForm(valid, ['f1', 'f2'])
    expect(result.ok && result.data.attachmentFileIds).toEqual(['f1', 'f2'])
  })

  it('trims text fields', () => {
    const result = parseRequestForm({ ...valid, title: '  Акты  ', currentProcess: ' текст ', dataSources: ' 1С ' })
    expect(result.ok && result.data.title).toBe('Акты')
    expect(result.ok && result.data.currentProcess).toBe('текст')
    expect(result.ok && result.data.dataSources).toBe('1С')
  })

  it('sends details for "yes" and drops them for "no"', () => {
    const yes = parseRequestForm({ ...valid, priorUsage: 'yes', priorUsageDetails: ' Макросы ' })
    expect(yes.ok && yes.data.priorUsage).toEqual({ used: true, details: 'Макросы' })
    const no = parseRequestForm({ ...valid, priorUsage: 'no', priorUsageDetails: 'осталось' })
    expect(no.ok && no.data.priorUsage).toEqual({ used: false })
  })

  it('asks to choose yes or no when there is no answer', () => {
    const result = parseRequestForm({ ...valid, priorUsage: '' })
    expect(!result.ok && result.errors.priorUsage).toBe('Выберите «Да» или «Нет»')
  })

  it('reports "yes" without details at the details field', () => {
    const result = parseRequestForm({ ...valid, priorUsage: 'yes', priorUsageDetails: '  ' })
    expect(!result.ok && Object.keys(result.errors)).toEqual(['priorUsageDetails'])
  })

  it.each(['currentProcess', 'desiredOutcome', 'dataSources', 'companyBenefit'] as const)('reports an empty %s', (field) => {
    const result = parseRequestForm({ ...valid, [field]: ' ' })
    expect(!result.ok && result.errors[field]).toBeTruthy()
  })

  it.each([
    ['currentProcess', PROCESS_TEXT_MAX_LENGTH],
    ['desiredOutcome', PROCESS_TEXT_MAX_LENGTH],
    ['dataSources', DETAIL_TEXT_MAX_LENGTH],
    ['companyBenefit', DETAIL_TEXT_MAX_LENGTH]
  ] as const)('limits %s to %i characters', (field, max) => {
    expect(parseRequestForm({ ...valid, [field]: 'а'.repeat(max) }).ok).toBe(true)
    const result = parseRequestForm({ ...valid, [field]: 'а'.repeat(max + 1) })
    expect(!result.ok && result.errors[field]).toBeTruthy()
  })

  it('limits the details to 2000 characters', () => {
    const result = parseRequestForm({ ...valid, priorUsage: 'yes', priorUsageDetails: 'а'.repeat(2001) })
    expect(!result.ok && result.errors.priorUsageDetails).toBeTruthy()
  })

  it('has the limits of the backend', () => {
    expect([PROCESS_TEXT_MAX_LENGTH, DETAIL_TEXT_MAX_LENGTH]).toEqual([10000, 2000])
  })

  it('reports an empty title (spaces only) at the title field', () => {
    const result = parseRequestForm({ ...valid, title: '   ' })
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors.title).toBeTruthy()
    expect(!result.ok && Object.keys(result.errors)).toEqual(['title'])
  })

  it.each(['0', '-1', '2.5', '', 'abc'])('rejects %j as minutes per run', (value) => {
    const result = parseRequestForm({ ...valid, minutesPerRun: value })
    expect(!result.ok && result.errors.minutesPerRun).toBeTruthy()
  })

  it.each([
    ['count', '0'],
    ['count', '1.5'],
    ['peopleCount', '0'],
    ['peopleCount', '3.2']
  ] as const)('rejects zero and fractional %s=%s', (field, value) => {
    const result = parseRequestForm({ ...valid, [field]: value })
    expect(!result.ok && result.errors[field]).toBeTruthy()
  })

  it('rejects an unknown period', () => {
    const result = parseRequestForm({ ...valid, period: 'year' })
    expect(!result.ok && result.errors.period).toBeTruthy()
  })

  it('collects errors of several fields at once', () => {
    const result = parseRequestForm({ ...valid, title: '', minutesPerRun: '0' })
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(['minutesPerRun', 'title'])
  })
})

describe('request response schema (reviewer fields)', () => {
  const base = {
    id: 'r1',
    title: 't',
    currentProcess: 'd',
    desiredOutcome: null,
    dataSources: null,
    companyBenefit: null,
    priorUsage: null,
    attachments: [],
    frequency: { count: 1, period: 'day' },
    minutesPerRun: 1,
    peopleCount: 1,
    status: { code: 'under_review', label: 'На рассмотрении' },
    author: { id: 'u1', login: 'a', fullName: 'A' },
    reviewer: { id: 'd1', login: 'dev', fullName: 'Dev' },
    takenAt: '2026-01-01T00:00:00.000Z',
    effortHours: null,
    rejectReason: null,
    skill: null,
    createdAt: '2026-01-01T00:00:00.000Z'
  }

  it('accepts reviewer, takenAt and a null effortHours', () => {
    expect(requestSchema.safeParse(base).success).toBe(true)
  })

  it('requires the reviewer fields to be present', () => {
    const { reviewer: _r, ...without } = base
    expect(requestSchema.safeParse(without).success).toBe(false)
  })

  it('rejects a non-numeric effortHours', () => {
    expect(requestSchema.safeParse({ ...base, effortHours: '16' }).success).toBe(false)
  })
})

describe('status labels', () => {
  it('names new and under_review in Russian', () => {
    expect(REQUEST_STATUS_LABEL.new).toBe('Новая')
    expect(REQUEST_STATUS_LABEL.under_review).toBe('На рассмотрении')
  })

  it('has badge classes for the new statuses', () => {
    expect(REQUEST_BADGE_CLASS.new).toMatch(/bg-surface-sunken.*text-ink-80/)
    expect(REQUEST_BADGE_CLASS.under_review).toMatch(/bg-purple-soft.*text-ink-80/)
  })
})
