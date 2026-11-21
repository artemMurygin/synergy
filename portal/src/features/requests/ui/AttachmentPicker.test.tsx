import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AttachmentItem } from '../model/use-attachments'
import { AttachmentPicker } from './AttachmentPicker'

afterEach(cleanup)

const item = (over: Partial<AttachmentItem> = {}): AttachmentItem => ({
  localId: 'a1',
  name: 'Акты.xlsx',
  sizeBytes: 188416,
  kind: 'document',
  progress: 1,
  previewUrl: null,
  state: 'uploaded',
  fileId: 'f1',
  ...over
})

function setup(props: Partial<Parameters<typeof AttachmentPicker>[0]> = {}) {
  const onAdd = vi.fn()
  const onRemove = vi.fn()
  render(<AttachmentPicker attachments={[]} onAdd={onAdd} onRemove={onRemove} {...props} />)
  return { onAdd, onRemove }
}

const input = () => document.querySelector('input[type="file"]') as HTMLInputElement

describe('AttachmentPicker', () => {
  it('shows the title, the hint and the counter', () => {
    setup({ attachments: [item(), item({ localId: 'a2' })] })
    expect(screen.getByText('Вложения')).toBeTruthy()
    expect(screen.getByText('необязательно: выгрузки, шаблоны, инструкции, скриншоты')).toBeTruthy()
    expect(screen.getByText('2 из 10')).toBeTruthy()
  })

  it('has a multiple file input with the accepted extensions and reports the chosen files', async () => {
    const { onAdd } = setup()
    expect(input().multiple).toBe(true)
    expect(input().accept).toContain('.xlsx')
    expect(input().accept).toContain('.webp')
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
    await userEvent.setup().upload(input(), file)
    expect(onAdd).toHaveBeenCalledWith([file])
  })

  it('accepts files dropped on the zone', () => {
    const { onAdd } = setup()
    const file = new File(['x'], 'a.pdf')
    fireEvent.drop(input().closest('label') as HTMLElement, { dataTransfer: { files: [file] } })
    expect(onAdd).toHaveBeenCalledWith([file])
  })

  it('shows the limits in the zone', () => {
    setup()
    expect(screen.getByText(/Документы: Excel, Word, PDF, CSV, TXT — до 50 МБ/)).toBeTruthy()
    expect(screen.getByText(/Не больше 10 файлов/)).toBeTruthy()
  })

  it('shows the percent and a progressbar while uploading', () => {
    setup({ attachments: [item({ state: 'uploading', progress: 0.45, fileId: undefined })] })
    expect(screen.getByText('Загружается… 45%')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('45')
  })

  it('shows "Загружен" and the file size for an uploaded file', () => {
    setup({ attachments: [item()] })
    expect(screen.getByText('Загружен')).toBeTruthy()
    expect(screen.getByText('184 КБ')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('shows a thumbnail for an image and an icon for a document', () => {
    setup({
      attachments: [item({ localId: 'i', name: 'экран.png', kind: 'image', previewUrl: 'blob:x' }), item({ localId: 'd' })]
    })
    const rows = screen.getAllByRole('listitem')
    expect(within(rows[0] as HTMLElement).getByRole('img', { hidden: true }).getAttribute('src')).toBe('blob:x')
    expect(within(rows[1] as HTMLElement).queryByRole('img', { hidden: true })).toBeNull()
  })

  it('shows the reason of a failed file', () => {
    setup({ attachments: [item({ state: 'error', error: 'Больше 50 МБ. Сожмите файл', fileId: undefined })] })
    expect(screen.getByText('Больше 50 МБ. Сожмите файл')).toBeTruthy()
  })

  it('«Убрать» removes the file by its local id', async () => {
    const { onRemove } = setup({ attachments: [item({ localId: 'x9' })] })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Убрать' }))
    expect(onRemove).toHaveBeenCalledWith('x9')
  })

  it('blocks the input at 10 of 10', () => {
    setup({ attachments: Array.from({ length: 10 }, (_, i) => item({ localId: `a${String(i)}`, name: `f${String(i)}.pdf` })) })
    expect(screen.getByText('10 из 10')).toBeTruthy()
    expect(screen.getByText('Прикреплено 10 файлов из 10')).toBeTruthy()
    expect(input().disabled).toBe(true)
  })

  it('summarises rejected files', () => {
    setup({
      rejected: [
        { name: 'схема.svg', reason: 'такой формат не подходит' },
        { name: 'Скан.pdf', reason: '64 МБ, а можно до 50 МБ' }
      ]
    })
    expect(screen.getByText('Не прикрепили 2 файла')).toBeTruthy()
    expect(screen.getByText('схема.svg — такой формат не подходит')).toBeTruthy()
    expect(screen.getByText('Скан.pdf — 64 МБ, а можно до 50 МБ')).toBeTruthy()
  })

  it('disables the zone and «Убрать» while the form is being sent', () => {
    setup({ attachments: [item()], disabled: true })
    expect(input().disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Убрать' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
