import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RequestAttachment } from '@/lib/schemas'
import { RequestAttachmentList } from './RequestAttachmentList'

const dl = vi.hoisted(() => ({
  state: { download: vi.fn(), error: null as unknown, pendingFileId: null as string | null }
}))
const del = vi.hoisted(() => ({
  state: { remove: vi.fn(), error: null as unknown, pendingFileId: null as string | null }
}))
vi.mock('../model/use-download-attachment', () => ({ useDownloadAttachment: () => dl.state }))
vi.mock('../model/use-delete-request-attachment', () => ({ useDeleteRequestAttachment: () => del.state }))

const att = (over: Partial<RequestAttachment>): RequestAttachment => ({
  fileId: 'f1',
  name: 'Акты.xlsx',
  mediaType: 'application/vnd.ms-excel',
  kind: 'document',
  sizeBytes: 188_416,
  status: 'active',
  ...over
})
const sheet = att({})
const pdf = att({ fileId: 'f2', name: 'Регламент.pdf', mediaType: 'application/pdf', sizeBytes: 2_202_009 })
const png = att({ fileId: 'f3', name: 'экран.png', mediaType: 'image/png', kind: 'image', sizeBytes: 3_565_158 })

beforeEach(() => {
  dl.state = { download: vi.fn().mockResolvedValue(undefined), error: null, pendingFileId: null }
  del.state = { remove: vi.fn().mockResolvedValue(true), error: null, pendingFileId: null }
})
afterEach(cleanup)

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement
const icon = (el: HTMLElement) => el.querySelector('svg[data-icon]')?.getAttribute('data-icon')

describe('RequestAttachmentList', () => {
  it('renders nothing for an empty list', () => {
    const { container } = render(<RequestAttachmentList requestId="r1" attachments={[]} canDelete={false} />)
    expect(container.firstChild).toBeNull()
  })

  it('shows the card with the count and an icon by kind', () => {
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf, png]} canDelete={false} />)
    expect(screen.getByRole('heading', { name: 'Вложения' })).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()
    expect(icon(row('Акты.xlsx'))).toBe('file-spreadsheet')
    expect(icon(row('Регламент.pdf'))).toBe('file-text')
    expect(icon(row('экран.png'))).toBe('image')
    expect(screen.getByText('184 КБ')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Удалить' })).toBeNull()
  })

  it('downloads a file by its id', async () => {
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete={false} />)
    await userEvent.click(within(row('Регламент.pdf')).getByRole('button', { name: 'Скачать' }))
    expect(dl.state.download).toHaveBeenCalledWith('f2', 'Регламент.pdf')
  })

  it('shows the preparing state while the link is being issued', () => {
    dl.state.pendingFileId = 'f1'
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete={false} />)
    const r = row('Акты.xlsx')
    expect(within(r).getByText('готовим скачивание…')).toBeTruthy()
    expect(icon(r.querySelector('button') as HTMLElement)).toBe('loader-circle')
  })

  it('shows a deleted file without "Скачать" (status deleted)', () => {
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, att({ fileId: 'f2', name: 'Регламент.pdf', status: 'deleted', sizeBytes: 2_202_009 })]} canDelete={false} />)
    const r = row('Регламент.pdf')
    expect(within(r).getByText('2,1 МБ · файл удалён, скачать нельзя')).toBeTruthy()
    expect(icon(r)).toBe('file-x')
    expect(within(r).queryByRole('button', { name: 'Скачать' })).toBeNull()
  })

  it('treats a 410 on download as a deleted file', () => {
    dl.state.error = { fileId: 'f2', kind: 'deleted', message: 'файл удалён, скачать нельзя' }
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete={false} />)
    expect(within(row('Регламент.pdf')).queryByRole('button', { name: 'Скачать' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a notice above the list on another download error', () => {
    dl.state.error = { fileId: 'f2', kind: 'failed', message: 'Не удалось скачать «Регламент.pdf»' }
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete={false} />)
    expect(within(screen.getByRole('alert')).getByText('Не удалось скачать «Регламент.pdf»')).toBeTruthy()
    expect(within(row('Регламент.pdf')).getByRole('button', { name: 'Скачать' })).toBeTruthy()
  })
})

describe('RequestAttachmentList: delete by the author', () => {
  it('shows "Удалить" in every row for the author', () => {
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete />)
    expect(screen.getAllByRole('button', { name: 'Удалить' })).toHaveLength(2)
  })

  it('opens a confirmation; "Отмена" closes it without a request', async () => {
    render(<RequestAttachmentList requestId="r1" attachments={[sheet]} canDelete />)
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Удалить «Акты.xlsx»?')).toBeTruthy()
    expect(within(dialog).getByText(/Файл удалится из заявки и из хранилища/)).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(del.state.remove).not.toHaveBeenCalled()
  })

  it('closes the dialog at once on "Удалить" and calls remove', async () => {
    del.state.remove = vi.fn().mockReturnValue(new Promise(() => undefined))
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete />)
    await userEvent.click(within(row('Акты.xlsx')).getByRole('button', { name: 'Удалить' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Удалить' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(del.state.remove).toHaveBeenCalledWith('f1', 'Акты.xlsx')
  })

  it('shows the "удаляем…" state of the row', () => {
    del.state.pendingFileId = 'f1'
    render(<RequestAttachmentList requestId="r1" attachments={[sheet, pdf]} canDelete />)
    const r = row('Акты.xlsx')
    expect(within(r).getByText('184 КБ · удаляем…')).toBeTruthy()
    expect(within(r).getByRole('button', { name: 'Удалить' }).querySelector('svg')?.getAttribute('data-icon')).toBe('loader-circle')
    expect((within(r).getByRole('button', { name: 'Скачать' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps the row and shows an error notice when deleting failed', () => {
    del.state.error = { title: 'Не удалось удалить «Акты.xlsx»', text: 'Файл остался в заявке. Проверьте соединение и попробуйте ещё раз.' }
    render(<RequestAttachmentList requestId="r1" attachments={[sheet]} canDelete />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('Не удалось удалить «Акты.xlsx»')).toBeTruthy()
    expect(within(alert).getByText(/Файл остался в заявке/)).toBeTruthy()
    expect(row('Акты.xlsx')).toBeTruthy()
  })
})
