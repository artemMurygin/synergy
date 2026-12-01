import type { AssistantRuntime, ChatModelAdapter } from '@assistant-ui/react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LayoutModeProvider } from '../../layout/layout-mode'
import { Composer } from '../Composer'
import { useComposerAttachments } from '../attachments/use-composer-attachments'
import { RuntimeHarness, Sender, fakePort } from '../test-helpers'
import { Thread } from '../Thread'

function Subject({ onRetry = () => undefined }: { onRetry?: () => void }) {
  const attachments = useComposerAttachments(fakePort().port)
  return (
    <Thread
      serverRunning={false}
      onRetry={onRetry}
      onCancel={() => undefined}
      composer={<Composer attachments={attachments} />}
    />
  )
}

const ANSWER = [
  'Лидирует Иванов.',
  '```spec',
  JSON.stringify({ op: 'add', path: '/root', value: 'tbl' }),
  JSON.stringify({
    op: 'add',
    path: '/elements/tbl',
    value: {
      type: 'ProgramList',
      props: {
        title: 'Продажи',
        columns: [{ key: 'name', label: 'Менеджер' }, { key: 'sum', label: 'Сумма', format: 'number' }],
        rows: [{ title: 'Иванов', values: { name: 'Иванов', sum: 5 } }],
      },
      children: [],
    },
  }),
  '```',
  'Остальные ниже плана.',
].join('\n')

const adapter: ChatModelAdapter = {
  async *run() {
    await Promise.resolve()
    yield { content: [{ type: 'text', text: ANSWER }] }
  },
}

describe('AssistantMessage with spec widgets', () => {
  it('shows the table between the two text parts of one bubble', async () => {
    const { container } = render(
      <RuntimeHarness adapter={adapter}>
        <Sender text="Кто лидирует?" />
        <Subject />
      </RuntimeHarness>,
    )
    expect(await screen.findByRole('list', { name: 'Продажи' })).toBeTruthy()
    const order = Array.from(container.querySelectorAll('.markdown, [role="list"]')).map((el) =>
      el.getAttribute('role') === 'list' ? 'table' : el.textContent,
    )
    expect(order).toEqual(['Лидирует Иванов.', 'table', 'Остальные ниже плана.'])
    const table = screen.getByRole('list', { name: 'Продажи' })
    expect(table.closest('.markdown')).toBeNull()
    const [before, after] = Array.from(container.querySelectorAll('.markdown'))
    const bubble = before?.parentElement
    expect(bubble?.contains(table)).toBe(true)
    expect(after !== undefined && bubble?.contains(after)).toBe(true)
  })

  it('keeps shown blocks and text of a failed run and retries the whole message', async () => {
    const onRetry = vi.fn()
    const failing: ChatModelAdapter = {
      async *run() {
        await Promise.resolve()
        yield { content: [{ type: 'text', text: ANSWER }] }
        throw new Error('Агент вернул ошибку')
      },
    }
    const { container } = render(
      <RuntimeHarness adapter={failing}>
        <Sender text="Кто лидирует?" />
        <Subject onRetry={onRetry} />
      </RuntimeHarness>,
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Агент вернул ошибку')
    expect(screen.getByRole('list', { name: 'Продажи' })).toBeTruthy()
    expect(container.textContent).toContain('Лидирует Иванов.')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    screen.getByRole('button', { name: 'Повторить' }).click()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('keeps shown blocks of a stopped run and marks the whole message as stopped', async () => {
    let runtime: AssistantRuntime | undefined
    const hanging: ChatModelAdapter = {
      async *run({ abortSignal }) {
        yield { content: [{ type: 'text', text: ANSWER }] }
        await new Promise<void>((resolve) => {
          abortSignal.addEventListener('abort', () => {
            resolve()
          })
        })
      },
    }
    render(
      <RuntimeHarness
        adapter={hanging}
        onRuntime={(r) => {
          runtime = r
        }}
      >
        <Sender text="Кто лидирует?" />
        <Subject />
      </RuntimeHarness>,
    )
    await screen.findByRole('list', { name: 'Продажи' })
    runtime?.thread.cancelRun()
    expect(await screen.findByText('Ответ остановлен')).toBeTruthy()
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Продажи' })).toBeTruthy()
    })
    expect(screen.getAllByText('Ответ остановлен')).toHaveLength(1)
  })

  it('ответ из истории даёт ту же раскладку, что поток', async () => {
    const { container } = render(
      <LayoutModeProvider mode="mobile">
        <RuntimeHarness adapter={adapter}>
          <Sender text="Кто лидирует?" />
          <Subject />
        </RuntimeHarness>
      </LayoutModeProvider>,
    )
    expect(await screen.findByRole('group', { name: 'Продажи' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Продажи' }).getAttribute('aria-roledescription')).toBe('карусель')
    expect(container.textContent).toContain('Лидирует Иванов.')
  })
})
