import type { ChatModelAdapter } from '@assistant-ui/react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Composer } from '../Composer'
import { useComposerAttachments } from '../attachments/use-composer-attachments'
import { RuntimeHarness, Sender, fakePort } from '../test-helpers'
import { Thread } from '../Thread'

function Subject() {
  const attachments = useComposerAttachments(fakePort().port)
  return (
    <Thread
      serverRunning={false}
      onRetry={() => undefined}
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
      type: 'Table',
      props: {
        title: 'Продажи',
        columns: [{ key: 'name', label: 'Менеджер' }, { key: 'sum', label: 'Сумма', format: 'number' }],
        rows: [{ name: 'Иванов', sum: 5 }],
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
  it('shows the table between the two text bubbles', async () => {
    const { container } = render(
      <RuntimeHarness adapter={adapter}>
        <Sender text="Кто лидирует?" />
        <Subject />
      </RuntimeHarness>,
    )
    expect(await screen.findByRole('table', { name: 'Продажи' })).toBeTruthy()
    const order = Array.from(container.querySelectorAll('.markdown, table')).map((el) =>
      el.tagName === 'TABLE' ? 'table' : el.textContent,
    )
    expect(order).toEqual(['Лидирует Иванов.', 'table', 'Остальные ниже плана.'])
  })
})
