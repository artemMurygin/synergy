import type { ThreadWelcomeProps } from '@synergy/ui-kit'

/** Стартовое окно нового чата в MH: примеры для сотрудника. */
export const CHAT_WELCOME: ThreadWelcomeProps = {
  subtitle: 'Программы, поступление и задачи',
  suggestions: [
    {
      title: 'Подобрать программу',
      example: 'Подбери бакалавриат по дизайну после 11 класса, дистанционно',
    },
    {
      title: 'Поступление',
      example: 'Какие вступительные испытания на психологию после колледжа?',
    },
    { title: 'Мои задачи', example: 'Какие у меня задачи на сегодня?' },
  ],
}
