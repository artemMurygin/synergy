# Architecture: chat-program-table-widget

## Scope

Изменение затрагивает клиентскую часть чата (общий пакет `ui-kit`, подключается в Control Center и Manager Helper без правок самих приложений) и небольшую часть backend модуля `assistant` (инструкция в промпте оркестратора за флагом). Доменной модели, миграций и новых API нет.

---

## Backend — Domain Model

Доменных сущностей, агрегатов и value objects **нет**: изменение не добавляет и не меняет данных на сервере. Блоки живут внутри текста ответа агента, который сервер уже хранит как есть.

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Не требуется |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты |
|---|---|---|---|
| — | — | — | Не требуется |

### Value Objects
| Name | Поля | Почему VO |
|---|---|---|
| — | — | Не требуется |

### Services
| Service | Слой | Ответственность | Статус |
|---|---|---|---|
| `buildOrchestratorPrompt` | infrastructure (`modules/assistant/infrastructure/orchestrator-prompt.ts`) | Собирает промпт оркестратора; при включённой настройке дописывает инструкцию по блокам и требование к специалисту возвращать список программ структурно | existing, изменяется |
| `AgentProfileFactory` | infrastructure (`agent-profile-factory.ts`) | Передаёт настройку блоков в сборку промпта только для профиля «приложение»; профиль «Telegram» не затрагивается | existing, изменяется |
| `SPEC_WIDGETS_PROMPT` | infrastructure (`spec-widgets-prompt.ts`) | Константа с текстом инструкции, сгенерированным из каталога ui-kit | new (в спайке уже есть, будет перегенерирована) |
| Настройка `CHAT_SPEC_WIDGETS` | shared/config (`env.schema.ts`, `.env.example`) | Булев флаг, по умолчанию выключен | new (в спайке уже есть) |

### Method Signatures (ключевые)
| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `buildOrchestratorPrompt` | `capabilities`, `options: { specWidgets?: boolean }` | `string` | Без флага результат побайтно равен прежнему |
| Контрактный тест `spec-widgets-prompt` | эталонный файл, константа | pass/fail | Проверяет, что константа равна тексту, сгенерированному из каталога ui-kit |

---

## Frontend — UI Model

Структура `ui-kit` (по `ui-kit/CLAUDE.md`): код в `src/<область>/`, презентационные компоненты (данные и колбэки), токены и `cn`, иконки из `src/icons.ts`, тест рядом с компонентом, публичный API через `src/index.ts`, глубоких импортов в приложениях нет. Библиотека `generative-frame` импортируется только внутри `ui-kit/src/chat/spec/`. Control Center и Manager Helper правок не требуют (проверка работы в обоих).

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| — | — | — | Новых страниц нет. Затрагивается лента чата (`Thread` → `AssistantMessage`) |

### Features (модули)
| Feature | Статус | Публичный API (index.ts) | model/ | Назначение |
|---|---|---|---|---|
| `ui-kit/src/chat/spec/` | new (основа из спайка) | `buildSpecWidgetsPrompt()` | `split-answer.ts`, `catalog.ts`, `use-chat-send.ts` | Блоки в ответе агента: разбор, каталог, компоненты |

### UI-компоненты
| Component | Расположение | Props (основные) | Назначение | Статус |
|---|---|---|---|---|
| `AnswerText` | `ui-kit/src/chat/spec/AnswerText.tsx` | `text`, `streaming` | Текстовая часть ответа: проза и блоки в порядке написания, всё в одном пузыре, ширина на весь пузырь при наличии блоков; без блоков идентичен прежнему | new (из спайка, дорабатывается) |
| `SpecBlock` | внутри `AnswerText.tsx` | `body`, `streaming` | Один блок: разбор, валидация по каталогу, рендер, заглушка, код при неудаче | new (из спайка) |
| `ProgramList` | `ui-kit/src/chat/spec/ProgramList.tsx` | `title?`, `columns[]`, `rows[]` (`title`, `id?`, `values`), `visibleRows?` | Блок каталога «список программ» (единственный тип блока для списка, который знает агент). Выбирает раскладку по `useLayoutMode`: `desktop` → `ProgramTable`, `tablet` и `mobile` → `ProgramCarousel`. Показывает «Нет данных» при пустом списке | new (заменяет `TableWidget` из спайка) |
| `ProgramTable` | `ui-kit/src/chat/spec/ProgramTable.tsx` | `title?`, `columns[]`, `rows[]`, `visibleRows` | Раскладка «таблица» (desktop): компактная таблица, прокрутка по горизонтали внутри блока, спойлер «Показать ещё N», кнопка «Подробнее» в строке | new |
| `ProgramCarousel` | `ui-kit/src/chat/spec/ProgramCarousel.tsx` | `title?`, `columns[]`, `rows[]` | Раскладка «карусель» (tablet, mobile): горизонтальная лента малых карточек, кнопки «назад» и «вперёд», счётчик «N из M» | new |
| `ProgramMiniCard` | внутри `ProgramCarousel.tsx` | `title`, `id?`, `fields[]` (первые три колонки), `disabled` | Малая карточка: название, идентификатор, до трёх полей, кнопка «Подробнее» | new |
| `ProgramCard` | `ui-kit/src/chat/spec/ProgramCard.tsx` | `title`, `subtitle?`, `fields[]`, `sections?[]` | Карточка программы | new |
| `DetailsButton` | `ui-kit/src/chat/spec/DetailsButton.tsx` | `title`, `id?` | Кнопка «Подробнее»: общая для строки таблицы и малой карточки, доступное имя с названием программы, формирует сообщение через `useChatSend` | new |
| `Spoiler` | внутри `ProgramTable.tsx` | `hiddenCount`, `expanded`, `onExpand` | Кнопка раскрытия всех скрытых строк | new |
| `HighlightedText` | `ui-kit/src/chat/HighlightedText.tsx` | `text` | Подсветка совпадений поиска внутри таблицы, карусели и карточки | existing (дополнен в спайке) |

### Hooks (model)
| Hook / модуль | Расположение | Тип | Возвращает |
|---|---|---|---|
| `useChatSend` | `ui-kit/src/chat/spec/use-chat-send.ts` | state-хук | `{ send(text), disabled }`; `send` вызывает отправку сообщения assistant-ui, `disabled` учитывает `serverRunning`, `offline` и локальный запуск |
| `splitAnswer` | `ui-kit/src/chat/spec/split-answer.ts` | чистая функция | Список сегментов `prose` / `spec` (`body`, `closed`); скрывает неполную открывающую строку, пока ответ стримится |
| `useLayoutMode` | `ui-kit/src/layout/layout-mode` | state-хук | existing: режим раскладки `desktop|tablet|mobile`, по которому `ProgramList` выбирает таблицу или карусель |
| `useCarouselScroll` | `ui-kit/src/chat/spec/use-carousel-scroll.ts` | state-хук | `{ index, total, canPrev, canNext, prev(), next(), ref }`: положение ленты карусели, привязка к карточке, обновление счётчика при прокрутке |
| `catalog` | `ui-kit/src/chat/spec/catalog.ts` | описание каталога | Компоненты `ProgramList`, `ProgramCard`, их схемы данных, правила для агента, текст инструкции |
| `formatCell` | `ui-kit/src/chat/spec/cell-format.ts` | чистая функция | Значение по формату колонки (число, рубли, проценты, прочерк) |

### Паттерны, которые учтены
- [x] Презентационные компоненты: данные и колбэки, платформенного кода нет
- [x] Токены дизайн-системы вместо hex, только светлая тема
- [x] Единый компонент для обоих приложений, различия только по `LayoutMode` (`ProgramList`: таблица на `desktop`, карусель на `tablet` и `mobile`)
- [x] Контрактный тест на синхронность инструкции агента с каталогом (по образцу контрактных тестов портала)
- [ ] Макеты в `design-kit.lib.pen` до вёрстки (артефакт `ui-design`): таблица, строка, спойлер и карточка нарисованы; карусель и малая карточка ожидают макетов

---

## Diagrams

Диаграммы по шаблону рисуются на доске Miro. По решению пользователя это отложено: пока они описаны словами, ссылки на Miro будут добавлены позже.

### 1. Domain Entity Interaction
Серверных сущностей нет, поэтому вместо доменной диаграммы показываем модель данных блока: ответ → сегменты (проза, блок) → описание блока → компонент каталога (`ProgramList`: колонки и строки с `title`, `id`, `values`, которые приложение показывает раскладкой `ProgramTable` или `ProgramCarousel` из `ProgramMiniCard`; `ProgramCard`: поля и секции).
Miro link: отложено по решению пользователя (диаграмма описана словами выше, ссылку добавить позже)

### 2. External Modules Interaction
Оркестратор и специалист по подбору (текст блока и структурный список программ) → поток ответа → ui-kit (разбор и рендер) в Control Center и Manager Helper; настройка `CHAT_SPEC_WIDGETS` как условие добавления инструкции в промпт; профиль «Telegram» без инструкции.
Miro link: отложено по решению пользователя (диаграмма описана словами выше, ссылку добавить позже)

### 3. Layer Interaction — от нажатия до ответа
Нажатие «Подробнее» (в строке таблицы или на малой карточке, `DetailsButton`) → `useChatSend` (проверка `disabled`) → отправка сообщения в чат (assistant-ui) → запуск оркестратора → специалист возвращает данные программы → оркестратор отвечает текстом с блоком `ProgramCard` → поток ответа → `splitAnswer` → `SpecBlock` → `ProgramCard` в пузыре.
Miro link: отложено по решению пользователя (диаграмма описана словами выше, ссылку добавить позже)

---

## Confirmation Checklist
- [x] Названия компонентов, хуков и файлов согласованы (после добавления карусели: `ProgramList`, `ProgramTable`, `ProgramCarousel`, `ProgramMiniCard`, `DetailsButton`, `useCarouselScroll`)
- [x] Слои и структура ui-kit (`chat/spec/`), границы импорта библиотеки согласованы
- [x] Сигнатуры `buildOrchestratorPrompt`, `useChatSend`, `splitAnswer` согласованы
- [x] Диаграммы взаимодействия описаны словами; рисунки на Miro отложены по решению пользователя
- [x] Пользователь подтвердил переход к ui-design и tasks.md
