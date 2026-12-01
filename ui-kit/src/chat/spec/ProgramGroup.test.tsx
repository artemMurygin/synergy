import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RuntimeHarness } from '../test-helpers'
import type { ProgramColumn, ProgramRow } from './program-data'
import { ProgramGroup } from './ProgramGroup'

const columns: ProgramColumn[] = [{ key: 'form', label: 'Форма', align: 'left', format: 'text' }]
const rows: ProgramRow[] = [
  { title: 'Б1', id: 'П-1', values: { form: 'Очно' } },
  { title: 'Б2', id: 'П-2', values: { form: 'Заочно' } },
]
const adapter = {
  async *run() {
    await Promise.resolve()
    yield { content: [{ type: 'text' as const, text: 'ok' }] }
  },
}

function setup(props: Partial<Parameters<typeof ProgramGroup>[0]>) {
  return render(
    <RuntimeHarness adapter={adapter}>
      <ProgramGroup count={2} columns={columns} rows={rows} visibleRows={3} layout="rows" {...props} />
    </RuntimeHarness>,
  )
}

describe('ProgramGroup', () => {
  it('с названием: role=group, aria-label и заголовок «<группа> · N»', () => {
    setup({ label: 'Бакалавриат' })
    expect(screen.getByRole('group', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 4 }).textContent).toBe('Бакалавриат · 2')
  })

  it('без названия: ни заголовка, ни группы', () => {
    setup({})
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('layout=carousel рисует карусель, rows — строки', () => {
    setup({ label: 'Магистратура', layout: 'carousel' })
    expect(screen.getAllByRole('group').some((el) => el.getAttribute('aria-roledescription') === 'карусель')).toBe(true)
    expect(screen.queryByText(/Показать ещё/)).toBeNull()
  })

  it('layout=rows рисует строки со списком, без карусели', () => {
    setup({ label: 'Магистратура' })
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull()
  })
})
