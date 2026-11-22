## 1. ui-kit: каталог блоков и форматирование значений
> track: ui-kit
> depends: —
> specs: chat-program-widgets → «Список программ»; chat-answer-widgets → «Каталог компонентов»
> arch: UI-компоненты/ProgramList; Hooks/catalog; Hooks/formatCell
> files: ui-kit/src/chat/spec/catalog.ts; ui-kit/src/chat/spec/catalog.test.ts; ui-kit/src/chat/spec/cell-format.ts; ui-kit/src/chat/spec/cell-format.test.ts; ui-kit/src/chat/spec/program-data.ts; ui-kit/src/chat/spec/program-data.test.ts; ui-kit/src/index.ts
> frames: —

Основа из спайка уже лежит в рабочем дереве (`ui-kit/src/chat/spec/`: `catalog.ts` с блоком `Table`, `TableWidget.tsx`, `split-answer.ts`, `AnswerText.tsx`). Доработать её, а не писать заново; `Table` и `TableWidget` в итоге заменяются блоком `ProgramList`.

- [ ] 1.1 TDD: значение форматируется по типу колонки (текст как есть, число и рубли и проценты в российском формате, пустое значение прочерком «—»). Тесты: ui-kit/src/chat/spec/cell-format.test.ts. Реализация: cell-format.ts (вынести `formatCell` из `TableWidget.tsx`). Готово, когда тесты green и typecheck проходит
- [ ] 1.2 TDD: каталог описывает два блока `ProgramList` (`title?`, `columns[]`, `rows[]` со служебными `title`, `id?` и `values`, `visibleRows?` целое 1–20) и `ProgramCard` (`title`, `subtitle?`, `fields[]`, `sections?[]`); валидация принимает корректные данные и отклоняет неверные (нет колонок, `visibleRows` вне диапазона, лишний тип блока). Тесты: ui-kit/src/chat/spec/catalog.test.ts. Реализация: catalog.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.3 TDD: безопасное сужение данных блока к типам (`toProgramListData`, `toProgramCardData`) без приведений типов: неверные поля отбрасываются, из строки берутся `title`, `id`, `values`, число видимых строк по умолчанию задано константой `DEFAULT_VISIBLE_ROWS = 3`. Тесты: ui-kit/src/chat/spec/program-data.test.ts. Реализация: program-data.ts. Готово, когда тесты green и typecheck проходит
- [ ] 1.4 Правила для агента `SPEC_RULES` и пример в инструкции обновлены под `ProgramList` и `ProgramCard` (единственные допустимые типы, сначала вывод текстом, не больше двух списков на ответ, числа только из данных, важные колонки первыми), `buildSpecWidgetsPrompt()` экспортирован из `ui-kit/src/index.ts`. Тесты: расширить catalog.test.ts (инструкция содержит оба типа и не содержит `Table`, `Stack`, `Heading`). Реализация: catalog.ts, index.ts. Готово, когда тесты green, typecheck и `npm run lint` проходят

## 2. ui-kit: разбор ответа, один пузырь, заглушка
> track: ui-kit
> depends: 1
> specs: chat-answer-widgets → «Блоки в ответе агента»; chat-answer-widgets → «Незавершённые и некорректные блоки»; chat-answer-widgets → «Безопасное отображение»; chat-answer-widgets → «Каталог компонентов»; chat-thread-ui → «Ответ агента с блоками в ленте»
> arch: UI-компоненты/AnswerText; UI-компоненты/SpecBlock; Hooks/splitAnswer
> files: ui-kit/src/chat/spec/split-answer.ts; ui-kit/src/chat/spec/split-answer.test.ts; ui-kit/src/chat/spec/AnswerText.tsx; ui-kit/src/chat/spec/AnswerText.test.tsx; ui-kit/src/chat/AssistantMessage.tsx; ui-kit/src/chat/spec/AssistantMessage.spec.test.tsx
> frames: k5vuPL; P29x6

Основа из спайка: `split-answer.ts`, `AnswerText.tsx`, подключение в `AssistantMessage.tsx` уже есть.

- [ ] 2.1 TDD: `splitAnswer` режет ответ на сегменты «проза / блок» по порядку (блок в начале, в конце, несколько блоков, голые строки `{"op"`, незакрытый блок до конца текста) и, пока ответ стримится, не показывает неполную открывающую строку блока («`», «``», «```s»), чтобы она не мигала прозой. Тесты: ui-kit/src/chat/spec/split-answer.test.ts. Реализация: split-answer.ts (параметр `streaming`). Готово, когда тесты green и typecheck проходит
- [ ] 2.2 TDD: `AnswerText` без блоков рисует тот же единственный пузырь Markdown, что и раньше; с блоками рисует проза и блоки по порядку в ОДНОМ пузыре, пузырь на всю ширину колонки. Тесты: ui-kit/src/chat/spec/AnswerText.test.tsx. Реализация: AnswerText.tsx. Вёрстка пузыря по фрейму k5vuPL (padding, gap 12, `surface-alt`), сверка с макетом в этой же задаче
- [ ] 2.3 TDD: блок с неизвестным компонентом или недопустимыми данными заменяется нейтральной заглушкой (рамка `border`, текст `ink-60`, макета нет), повреждённая строка пропускается, блок без пригодного содержимого после завершения показывается исходным текстом как код, HTML в значениях показывается текстом, незавершённый блок не ломает ответ. Тесты: ui-kit/src/chat/spec/AnswerText.test.tsx. Реализация: AnswerText.tsx (`SpecBlock`). Готово, когда тесты green и typecheck проходит
- [ ] 2.4 TDD: ответ с блоками остаётся одним сообщением ленты: остановка, ошибка и повтор относятся к сообщению целиком, уже показанные блоки и текст при ошибке или остановке остаются. Тесты: ui-kit/src/chat/spec/AssistantMessage.spec.test.tsx. Реализация: AssistantMessage.tsx. Вёрстка по фрейму P29x6 (сообщение пользователя и ответ в одном пузыре), сверка с макетом в этой же задаче

## 3. ui-kit: отправка сообщения и кнопка «Подробнее»
> track: ui-kit
> depends: —
> specs: chat-answer-widgets → «Отправка сообщения из блока»; chat-program-widgets → «Кнопка «Подробнее»»
> arch: Hooks/useChatSend; UI-компоненты/DetailsButton
> files: ui-kit/src/chat/spec/use-chat-send.ts; ui-kit/src/chat/spec/use-chat-send.test.tsx; ui-kit/src/chat/spec/DetailsButton.tsx; ui-kit/src/chat/spec/DetailsButton.test.tsx
> frames: k5vuPL; geRMM; tRMUg

- [ ] 3.1 TDD: хук `useChatSend` отправляет сообщение пользователя через assistant-ui (`aui.thread.append`), возвращает `{ send, disabled }`, где `disabled` истинно, пока агент отвечает (локальный запуск или `serverRunning`) или нет связи (`offline`) по `ThreadActions`; вне провайдера чата безопасно отключён. Тесты: ui-kit/src/chat/spec/use-chat-send.test.tsx (обёртка `test-helpers`). Реализация: use-chat-send.ts. Готово, когда тесты green и typecheck проходит
- [ ] 3.2 TDD: `DetailsButton` по нажатию отправляет сообщение «Расскажи подробнее о программе «{title}» ({id})» (без скобок, если `id` нет), одно и то же из таблицы и из карусели; неактивна при `disabled`; после нажатия блокируется до ответа агента (защита от двойной отправки); доступное имя содержит название программы; доступна с клавиатуры. Тесты: ui-kit/src/chat/spec/DetailsButton.test.tsx. Реализация: DetailsButton.tsx на примитиве `Chip` ui-kit по мастеру `Chip / Master` `GmFvj`. Вёрстка по фреймам k5vuPL (активная), geRMM и tRMUg (неактивная, opacity 0.5), сверка с макетом в этой же задаче

## 4. ui-kit: раскладка «таблица»
> track: ui-kit
> depends: 1, 3
> specs: chat-program-widgets → «Таблица на широком экране»; chat-program-widgets → «Ограничение видимых строк и спойлер таблицы»; chat-program-widgets → «Доступность»; chat-thread-ui → «Поиск по сообщениям чата»
> arch: UI-компоненты/ProgramTable; UI-компоненты/Spoiler; UI-компоненты/HighlightedText
> files: ui-kit/src/chat/spec/ProgramTable.tsx; ui-kit/src/chat/spec/ProgramTable.test.tsx; ui-kit/src/chat/HighlightedText.tsx
> frames: k5vuPL; gpGBr; geRMM; tRMUg

Мастера дизайна: `Program Table` t:MKVVN, `Program Table Row` t:v2G7q, `Program Table Spoiler` t:tJ5FN. Заменяет `TableWidget.tsx` из спайка.

- [ ] 4.1 TDD: таблица рисует колонки в порядке агента и строку на каждую программу (название и идентификатор в первой колонке, значения по формату, пустое значение прочерком), размечена как таблица с заголовками колонок, широкая прокручивается внутри блока. Тесты: ui-kit/src/chat/spec/ProgramTable.test.tsx. Реализация: ProgramTable.tsx. Вёрстка по фрейму gpGBr (сетка `UwM8l`, 10 строк), сверка с макетом в этой же задаче
- [ ] 4.2 TDD: видимых строк `visibleRows` (по умолчанию `DEFAULT_VISIBLE_ROWS`, агент может задать 1–20), остальные скрыты, спойлер «Показать ещё N» с числом скрытых раскрывает ВСЕ скрытые строки сразу, при числе строк не больше видимых спойлера нет, скрытые строки не попадают в DOM. Тесты: ProgramTable.test.tsx. Реализация: ProgramTable.tsx (`Spoiler`). Вёрстка по фрейму k5vuPL (таблица `JBTha`, 3 видимые строки и спойлер), сверка с макетом в этой же задаче
- [ ] 4.3 TDD: кнопка «Подробнее» в каждой строке (общая `DetailsButton`), неактивна, пока агент отвечает или нет связи; спойлер остаётся активным; фокус идёт Tab по кнопкам строк и спойлеру. Тесты: ProgramTable.test.tsx. Реализация: ProgramTable.tsx. Вёрстка по фреймам geRMM и tRMUg (неактивное состояние), сверка с макетом в этой же задаче
- [ ] 4.4 TDD: совпадения поиска по чату подсвечиваются внутри видимого текста таблицы (заголовок, ячейки) и учитываются в счётчике поиска. Тесты: ProgramTable.test.tsx (под провайдером поиска ждёт `mark[data-chat-match]`). Реализация: ProgramTable.tsx, HighlightedText.tsx. Готово, когда тесты green и typecheck проходит

## 5. ui-kit: раскладка «карусель» и малая карточка
> track: ui-kit
> depends: 1, 3
> specs: chat-program-widgets → «Карусель на узком экране»; chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Доступность»; chat-thread-ui → «Поиск по сообщениям чата»
> arch: UI-компоненты/ProgramCarousel; UI-компоненты/ProgramMiniCard; Hooks/useCarouselScroll
> files: ui-kit/src/chat/spec/use-carousel-scroll.ts; ui-kit/src/chat/spec/use-carousel-scroll.test.tsx; ui-kit/src/chat/spec/ProgramCarousel.tsx; ui-kit/src/chat/spec/ProgramCarousel.test.tsx
> frames: I02h6; t1JhW; bZIw9; ABgEG; n008cE

Мастера дизайна: `Program Mini Card` t:w4zuJ (состояния `Ot1rC`: `xooeR`, `Qwi8d`), `Program Carousel` t:Zuhp2. Положение ленты в макете задано смещением, в коде это нативная прокрутка с привязкой к карточке (`scroll-snap`).

- [ ] 5.1 TDD: хук `useCarouselScroll` отслеживает ленту: `index` (номер ближайшей к началу карточки), `total`, `canPrev` и `canNext` (ложны на краях), `prev()` и `next()` прокручивают к соседней карточке; обновляет состояние при прокрутке жестом. Тесты: ui-kit/src/chat/spec/use-carousel-scroll.test.tsx. Реализация: use-carousel-scroll.ts. Готово, когда тесты green и typecheck проходит
- [ ] 5.2 TDD: малая карточка показывает название (до двух строк), идентификатор и ПЕРВЫЕ три значения по колонкам агента с подписями (меньше трёх колонок: столько, сколько есть; формат как в таблице; пустое значение прочерком), кнопку «Подробнее» на общей `DetailsButton`. Тесты: ui-kit/src/chat/spec/ProgramCarousel.test.tsx. Реализация: ProgramCarousel.tsx (`ProgramMiniCard`, высота 204 фиксирована). Вёрстка по фрейму I02h6 (карточка 260 × 204), сверка с макетом в этой же задаче
- [ ] 5.3 TDD: карусель показывает ВСЕ программы горизонтальной лентой (число видимых строк агента игнорируется, спойлера нет), счётчик «N из M», кнопки «назад» и «вперёд» (на краях неактивны, под лентой), доступное имя карусели и кнопок, объявление смены положения («3 из 10») вспомогательным технологиям, Tab доходит до кнопок и кнопок «Подробнее». Тесты: ProgramCarousel.test.tsx. Реализация: ProgramCarousel.tsx. Вёрстка по фреймам I02h6 (начало, «1 из 10»), t1JhW («6 из 10»), bZIw9 («10 из 10»), сверка с макетом в этой же задаче
- [ ] 5.4 Узкая панель и состояния: горизонтальный жест ограничен осью X (вертикальный уходит в ленту чата), карусель не расширяет колонку, кнопки «Подробнее» неактивны, пока агент отвечает (стрелки активны), раскладка на планшете. Вёрстка по фреймам ABgEG (агент отвечает) и n008cE (Tablet 720), сверка с макетом в этой же задаче. Тест: ProgramCarousel.test.tsx (неактивные кнопки при `serverRunning`, стрелки активны). Готово, когда тесты green и typecheck проходит
- [ ] 5.5 TDD: совпадения поиска по чату подсвечиваются в тексте малых карточек (карточки за краем ленты находятся и учитываются в счётчике). Тесты: ProgramCarousel.test.tsx. Реализация: ProgramCarousel.tsx. Готово, когда тесты green и typecheck проходит

## 6. ui-kit: список программ по режиму раскладки и карточка программы
> track: ui-kit
> depends: 2, 4, 5
> specs: chat-program-widgets → «Список программ»; chat-program-widgets → «Карточка программы»; chat-program-widgets → «Кнопка «Подробнее»»; chat-answer-widgets → «Одинаковый вид в обоих приложениях и в узкой панели»
> arch: UI-компоненты/ProgramList; UI-компоненты/ProgramCard; Hooks/useLayoutMode
> files: ui-kit/src/chat/spec/ProgramList.tsx; ui-kit/src/chat/spec/ProgramList.test.tsx; ui-kit/src/chat/spec/ProgramCard.tsx; ui-kit/src/chat/spec/ProgramCard.test.tsx; ui-kit/src/chat/spec/AnswerText.tsx; ui-kit/src/chat/spec/TableWidget.tsx
> frames: NG69M; is3Em; P29x6; wseXe

Мастера дизайна: `Chat Program Card` t:wthfA (имя в коде `ProgramCard`), `Program List Empty` t:F0VFk.

- [ ] 6.1 TDD: `ProgramList` выбирает раскладку по `useLayoutMode`: `desktop` таблица, `tablet` и `mobile` карусель; один и тот же список даёт обе раскладки; список без программ показывает «Нет данных» в обеих. Тесты: ui-kit/src/chat/spec/ProgramList.test.tsx. Реализация: ProgramList.tsx. Вёрстка «Нет данных» по фреймам NG69M (Mobile) и is3Em (Desktop), сверка с макетом в этой же задаче
- [ ] 6.2 TDD: `ProgramCard` показывает название, подзаголовок, список «подпись: значение», секции (заголовок и поля), значения по форматам таблицы, перенос или прокрутку без расширения чата, поиск подсвечивает текст. Тесты: ui-kit/src/chat/spec/ProgramCard.test.tsx. Реализация: ProgramCard.tsx. Вёрстка по фреймам P29x6 (карточка `fwZ3d`, Desktop) и wseXe (карточка `HhNlk`, Mobile), сверка с макетом в этой же задаче
- [ ] 6.3 TDD: `AnswerText` регистрирует блоки `ProgramList` и `ProgramCard` в каталоге, `Table` и `TableWidget.tsx` из спайка удалены; текст-список-текст, список и карточка в одном ответе, ответ из истории даёт ту же раскладку, что поток. Тесты: расширить ui-kit/src/chat/spec/AnswerText.test.tsx и AssistantMessage.spec.test.tsx. Реализация: AnswerText.tsx, удаление TableWidget.tsx и его теста. Готово, когда тесты green, typecheck и `npm run lint` проходят

## 7. backend: инструкция оркестратору за флагом
> track: backend
> depends: 1
> specs: assistant-agent-profiles → «Инструкция по блокам ответа в профиле «приложение»»
> arch: Services/buildOrchestratorPrompt; Services/AgentProfileFactory; Services/SPEC_WIDGETS_PROMPT
> files: backend/src/modules/assistant/infrastructure/spec-widgets-prompt.ts; backend/src/modules/assistant/infrastructure/orchestrator-prompt.ts; backend/src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts; backend/src/modules/assistant/infrastructure/agent-profile-factory.ts; backend/src/modules/assistant/infrastructure/agent-profile-factory.spec.ts
> frames: —

Основа из спайка уже есть: флаг `CHAT_SPEC_WIDGETS` (`env.schema.ts`, `.env.example`), `spec-widgets-prompt.ts`, подключение в `buildOrchestratorPrompt` и `AgentProfileFactory`. Доработать под `ProgramList` и `ProgramCard`.

- [ ] 7.1 Константа `SPEC_WIDGETS_PROMPT` перегенерирована из `buildSpecWidgetsPrompt()` нового каталога ui-kit (текст равен результату функции, шапка-комментарий «Generated from ui-kit/src/chat/spec/catalog.ts»). Одноразовый генератор не оставлять в репозитории. Готово, когда `npx vitest run src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts` green и контракт из группы 8 сходится, без тестов: константа, сверяется контрактным тестом группы 8
- [ ] 7.2 TDD: промпт оркестратора при включённом флаге требует от специалиста по подбору программ вернуть список программ структурно (идентификатор, название, поля по колонкам), а оркестратору переносить данные в блок `ProgramList` без пересказа цифр по памяти, и ставить важные колонки первыми. Тесты: backend/src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts. Реализация: orchestrator-prompt.ts. Готово, когда тесты green, `npm run typecheck` и `npm run lint` проходят
- [ ] 7.3 TDD: при выключенном флаге промпт оркестратора байт-в-байт прежний; профиль «приложение» при включённом получает инструкцию, профиль «Telegram» не получает ни при каких значениях. Тесты: agent-profile-factory.spec.ts. Реализация: agent-profile-factory.ts при необходимости. Готово, когда тесты green и typecheck проходит

## 8. Интеграционная проверка и документация
> track: integration
> depends: 2, 6, 7
> specs: chat-answer-widgets → «Включение возможности»; chat-answer-widgets → «Одинаковый вид в обоих приложениях и в узкой панели»; assistant-agent-profiles → «Инструкция по блокам ответа в профиле «приложение»»
> arch: Services/SPEC_WIDGETS_PROMPT; UI-компоненты/ProgramList
> files: ui-kit/src/chat/spec/widgets-prompt.contract.test.ts; ui-kit/src/chat/spec/widgets-prompt.fixture.txt; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.contract.spec.ts; backend/.env.example; ui-kit/CLAUDE.md
> frames: gpGBr; I02h6; P29x6

- [ ] 8.1 TDD: контрактный тест инструкции по образцу контрактных тестов портала: эталонный файл `widgets-prompt.fixture.txt`, тест ui-kit сверяет с ним `buildSpecWidgetsPrompt()` (обновление через `UPDATE_CONTRACT=1`), тест backend сверяет константу `SPEC_WIDGETS_PROMPT` с тем же файлом. Тесты: ui-kit/src/chat/spec/widgets-prompt.contract.test.ts; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.contract.spec.ts. Готово, когда оба теста green и расхождение каталога и константы их роняет
- [ ] 8.2 Документация, без тестов: описание флага `CHAT_SPEC_WIDGETS` в `backend/.env.example` (по умолчанию `false`, читается при старте, нужен перезапуск), раздел про блоки `spec` и каталог в `ui-kit/CLAUDE.md` (где лежит код, как добавить компонент блока, контракт инструкции и `UPDATE_CONTRACT=1`). Готово, когда `rg CHAT_SPEC_WIDGETS backend/.env.example` и раздел в `ui-kit/CLAUDE.md` на месте
- [ ] 8.3 Сквозная проверка в обоих приложениях (по правилу frontend-ui-verification): backend с `CHAT_SPEC_WIDGETS=true`; Control Center (`electron-stagewright`): подборка программ даёт таблицу (3 видимых строки, спойлер раскрывает остальные), «Подробнее» отправляет сообщение, в ответ приходит карточка; Manager Helper (сборка `npx vite build`, MCP `extension`, окно 400 × 800): тот же ответ показан каруселью, счётчик и стрелки работают. Скриншоты сверить с фреймами gpGBr, I02h6, P29x6, консоль без ошибок и предупреждений React. Если модель не выдаёт блок, зафиксировать это в отчёте (проверка поведения реальной модели), а не считать задачу пройденной. Готово, когда отчёт содержит скриншоты и итог по каждому сценарию

## 9. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8

- [ ] 9.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 9.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
