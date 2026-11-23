import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, page, queryWrapper, skillFixture, stubFetch, type FetchCall } from '@/test/helpers'
import { skillsQuery } from '../model/skills.queries'
import { useSkillPanelParam } from '../model/use-skill-panel-param'
import { SkillPanel } from './SkillPanel'

const linked = [
  { id: 'r1', title: 'Сводка встречи для руководителя', author: { id: 'u1', login: 'kotova', fullName: 'Котова Анна' }, createdAt: '2026-11-12T09:00:00.000Z' },
  { id: 'r2', title: 'Итоги планёрки в Telegram', author: { id: 'u2', login: 'petrov', fullName: 'Петров Сергей' }, createdAt: '2026-11-05T09:00:00.000Z' },
  { id: 'r3', title: 'Протокол созвона с подрядчиком', author: { id: 'u1', login: 'kotova', fullName: 'Котова Анна' }, createdAt: '2026-10-28T09:00:00.000Z' }
]
const detail = { ...skillFixture, status: 'testing' as const, nextStatuses: ['launched' as const, 'rework' as const], requestsCount: 3, requests: linked }

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'dev', mustChangePassword: false, roles: ['developer'], fullName: 'dev', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Page() {
  const { hrefFor, linkState } = useSkillPanelParam()
  const location = useLocation()
  return (
    <div>
      <Link to={hrefFor('s1')} state={linkState}>
        Открыть навык
      </Link>
      <output data-testid="loc">{location.pathname + location.search}</output>
      <SkillPanel />
    </div>
  )
}

function renderPanel(entry = '/roadmap?skill=s1', client = createTestClient()) {
  client.setDefaultOptions({ queries: { retry: false, retryDelay: 0 } })
  const Wrapper = queryWrapper(client)
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[entry]}>
        <Page />
      </MemoryRouter>
    </Wrapper>
  )
  return client
}

const loc = () => screen.getByTestId('loc').textContent
const detailRoute = (body: unknown, status = 200) => (call: FetchCall) => {
  if (call.path === '/portal/skills/s1' && call.method === 'GET') return json(body, status)
  return json({ ...skillFixture, status: 'launched' })
}

describe('SkillPanel', () => {
  it('renders nothing without the skill param', () => {
    const { calls } = stubFetch(detailRoute(detail))
    renderPanel('/roadmap')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('shows the skeleton with aria-busy while the skill loads', () => {
    stubFetch(() => new Promise<Response>(() => {}))
    renderPanel()
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('shows the full card: eyebrow, title, status with date, description and properties', async () => {
    stubFetch(detailRoute(detail))
    renderPanel()
    const dialog = await screen.findByRole('dialog', { name: 'Сводка встречи' })
    expect(within(dialog).getByText('НАВЫК')).toBeTruthy()
    expect(within(dialog).getByText('Тестируется')).toBeTruthy()
    expect(within(dialog).getByText('с 02.11.2026')).toBeTruthy()
    expect(within(dialog).getByText('Делает сводку')).toBeTruthy()
    const agent = within(dialog).getByRole('link', { name: /Ассистент/ })
    expect(agent.getAttribute('href')).toBe('/catalog/agents/a1')
    expect(within(dialog).getByText('Manager Helper')).toBeTruthy()
    expect(within(dialog).getByText('01.11.2026')).toBeTruthy()
    expect(within(dialog).getByText('Статус изменён').nextElementSibling?.textContent).toBe('02.11.2026')
    expect(within(dialog).getByText('Заявок').nextElementSibling?.textContent).toBe('3')
  })

  it('shows a placeholder for an empty description', async () => {
    stubFetch(detailRoute({ ...detail, description: '' }))
    renderPanel()
    expect(await screen.findByText('Описания пока нет')).toBeTruthy()
  })

  it('an employee sees the card without requests and without a footer', async () => {
    stubFetch(detailRoute({ ...detail, requests: null }))
    renderPanel()
    await screen.findByRole('dialog', { name: 'Сводка встречи' })
    expect(screen.queryByText('Привязанные заявки')).toBeNull()
    expect(screen.queryByTestId('sheet-footer')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Запустить' })).toBeNull()
  })

  it('404 shows "Навык не найден" with a close action', async () => {
    stubFetch(() => json({ message: 'нет', code: 'PORTAL_SKILL_NOT_FOUND' }, 404))
    renderPanel()
    await screen.findByRole('dialog', { name: 'Навык не найден' })
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull()
    await userEvent.click(screen.getAllByRole('button', { name: 'Закрыть' }).at(-1)!)
    expect(loc()).toBe('/roadmap')
  })

  it('400 (a malformed id) shows "Навык не найден" too', async () => {
    stubFetch(() => json({ message: 'bad' }, 400))
    renderPanel('/roadmap?skill=nope')
    await screen.findByRole('dialog', { name: 'Навык не найден' })
  })

  it('500 shows "Не удалось загрузить навык" and "Повторить" loads again', async () => {
    let fail = true
    const { calls } = stubFetch(() => (fail ? json({ message: 'boom' }, 500) : json(detail)))
    renderPanel()
    await screen.findByRole('dialog', { name: 'Не удалось загрузить навык' })
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await screen.findByRole('dialog', { name: 'Сводка встречи' })
    expect(calls.filter((c) => c.path === '/portal/skills/s1').length).toBeGreaterThan(1)
  })

  it('Esc removes ?skill from the address and returns focus to the skill link', async () => {
    stubFetch(detailRoute(detail))
    renderPanel('/roadmap')
    const link = screen.getByRole('link', { name: 'Открыть навык' })
    await userEvent.click(link)
    expect(loc()).toBe('/roadmap?skill=s1')
    await screen.findByRole('dialog', { name: 'Сводка встречи' })
    await userEvent.keyboard('{Escape}')
    expect(loc()).toBe('/roadmap')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(link)
  })

  it('the close button and the backdrop close the panel', async () => {
    stubFetch(detailRoute(detail))
    renderPanel()
    await screen.findByRole('dialog', { name: 'Сводка встречи' })
    await userEvent.click(screen.getByTestId('sheet-backdrop'))
    expect(loc()).toBe('/roadmap')
    cleanup()
    renderPanel()
    await screen.findByRole('dialog', { name: 'Сводка встречи' })
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(loc()).toBe('/roadmap')
  })

  describe('developer', () => {
    it('lists linked requests with author, date and links', async () => {
      stubFetch(detailRoute(detail))
      renderPanel()
      const dialog = await screen.findByRole('dialog', { name: 'Сводка встречи' })
      expect(within(dialog).getByText('Привязанные заявки')).toBeTruthy()
      const first = within(dialog).getByRole('link', { name: /Сводка встречи для руководителя/ })
      expect(first.getAttribute('href')).toBe('/requests/r1')
      expect(first.textContent).toContain('Котова Анна · 12.11.2026')
      expect(within(dialog).getByRole('link', { name: /Итоги планёрки в Telegram/ }).getAttribute('href')).toBe('/requests/r2')
    })

    it('shows the empty plate without requests', async () => {
      stubFetch(detailRoute({ ...detail, requestsCount: 0, requests: [] }))
      renderPanel()
      expect(await screen.findByText('Заявок пока нет')).toBeTruthy()
      expect(screen.getByText('Заявка привязывается к навыку, когда разработчик принимает её в работу.')).toBeTruthy()
    })

    it('testing: "На доработку" outline and "Запустить" red in the footer, "ещё" menu on the left', async () => {
      stubFetch(detailRoute(detail))
      renderPanel()
      await screen.findByRole('dialog', { name: 'Сводка встречи' })
      const footer = screen.getByTestId('sheet-footer')
      const buttons = within(footer).getAllByRole('button')
      expect(buttons.map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual([expect.stringMatching(/ещё/i), 'На доработку', 'Запустить'])
    })

    it('a status change posts it and the panel shows the new status after the reload', async () => {
      let status = 'in_dev'
      const { calls } = stubFetch((call) => {
        if (call.method === 'POST') {
          status = 'testing'
          return json({ ...skillFixture, status: 'testing', nextStatuses: ['launched', 'rework'], statusChangedAt: '2026-11-20T09:00:00.000Z' })
        }
        return json({ ...detail, status, nextStatuses: status === 'in_dev' ? ['testing'] : ['launched', 'rework'] })
      })
      renderPanel()
      await screen.findByText('В разработке')
      await userEvent.click(screen.getByRole('button', { name: 'На тестирование' }))
      await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/portal/skills/s1/status')).toBe(true))
      expect(await screen.findByText('Тестируется')).toBeTruthy()
      expect(await screen.findByRole('button', { name: 'Запустить' })).toBeTruthy()
    })

    it('409 shows the alert above the footer and the actual status', async () => {
      let conflict = false
      stubFetch((call) => {
        if (call.method === 'POST') {
          conflict = true
          return json({ message: 'conflict' }, 409)
        }
        return conflict ? json({ ...detail, status: 'launched', nextStatuses: ['rework'] }) : json({ ...detail, status: 'in_dev', nextStatuses: ['testing'] })
      })
      renderPanel()
      await screen.findByRole('button', { name: 'На тестирование' })
      await userEvent.click(screen.getByRole('button', { name: 'На тестирование' }))
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('Статус навыка уже изменён')
      expect(await screen.findByText('Запущено')).toBeTruthy()
    })
  })

  describe('archiving from the panel', () => {
    async function openConfirm() {
      const user = userEvent.setup()
      await screen.findByRole('dialog', { name: 'Сводка встречи' })
      const more = screen.getByRole('button', { name: /ещё/i })
      await user.click(more)
      await user.click(screen.getByRole('menuitem', { name: 'Архивировать' }))
      return { user, more }
    }

    it('"Архивировать" opens a confirmation over the visible panel', async () => {
      stubFetch(detailRoute(detail))
      renderPanel()
      await openConfirm()
      expect(screen.getByRole('alertdialog').textContent).toMatch(/Архивировать навык «Сводка встречи»\?/)
      expect(screen.getByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
    })

    it('Esc closes only the confirmation and focus returns to "ещё"', async () => {
      stubFetch(detailRoute(detail))
      renderPanel()
      const { user, more } = await openConfirm()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(screen.getByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
      expect(loc()).toBe('/roadmap?skill=s1')
      expect(document.activeElement).toBe(more)
    })

    it('"Отмена" closes only the confirmation', async () => {
      stubFetch(detailRoute(detail))
      renderPanel()
      const { user, more } = await openConfirm()
      await user.click(screen.getByRole('button', { name: 'Отмена' }))
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(screen.getByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
      expect(document.activeElement).toBe(more)
    })

    it('confirm archives, closes the panel, does not refetch the detail and drops the skill from the list', async () => {
      const client = createTestClient()
      client.setQueryData(skillsQuery(undefined, 0).queryKey, page([skillFixture, { ...skillFixture, id: 's2' }]))
      const { calls } = stubFetch((call) => {
        if (call.method === 'POST') return json({ ...skillFixture, archivedAt: '2026-11-21T09:00:00.000Z' })
        if (call.path === '/portal/skills/s1') return json(detail)
        return json(page([{ ...skillFixture, id: 's2' }]))
      })
      renderPanel('/roadmap?skill=s1', client)
      const { user } = await openConfirm()
      await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Архивировать' }))
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(loc()).toBe('/roadmap')
      expect(calls.filter((c) => c.method === 'GET' && c.path === '/portal/skills/s1')).toHaveLength(1)
      expect(calls.some((c) => c.method === 'POST' && c.path === '/portal/skills/s1/archive')).toBe(true)
      const cached = client.getQueryData<{ items: { id: string }[] }>(skillsQuery(undefined, 0).queryKey)
      expect(cached?.items.map((s) => s.id) ?? []).not.toContain('s1')
    })
  })
})
