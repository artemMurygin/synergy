import type { ThreadWelcomeProps } from '@synergy/ui-kit'

/** Стартовое окно нового чата в CC: примеры для руководителя. */
export const CHAT_WELCOME: ThreadWelcomeProps = {
  subtitle: 'Звонки, задачи, встречи и документы',
  suggestions: [
    { title: 'Качество звонков', example: 'Покажи средний балл звонков по сотрудникам за прошлую неделю' },
    { title: 'Задачи команды', example: 'Какие задачи просрочены и кто за них отвечает?' },
    { title: 'Итоги встречи', example: 'Сделай расшифровку записи и выдели задачи' },
    { title: 'Таблица из данных', example: 'Собери таблицу Excel из приложенного документа' }
  ]
}
