# Tasks: site-monitor-portal-fixes

Обозначения: `sm/` = `portal/src/features/site-monitor/`. Тексты интерфейса — на русском и только в `sm/model/site-monitor.labels.ts`; цвета, радиусы и отступы — токенами `portal/src/styles/index.css`. Новых макетов нет. Дельт спек нет: требования — в `openspec/specs/site-monitor-portal/spec.md` и `openspec/specs/site-monitor-reports/spec.md`, решения — в design.md.

## 1. backend: контрактные данные с картинками
> track: backend
> depends: —
> specs: —
> arch: —
> files: backend/src/modules/site-monitor/interface/http/__fixtures__/monitor-report.sample.json; backend/src/modules/site-monitor/interface/http/site-monitor-contract.spec.ts; portal/src/test/contract/site-monitor-card-responses.json
> frames: —

- [x] 1.1 В `monitor-report.sample.json` у существующего изменённого блока заменить `images` с чисел на реальный формат монитора: `{ "removed": [{ "src": "https://sys3.ru/synergy-api/uploads/articles/2026/11/Пристав.webp", "alt": "Судебный пристав" }], "added": [{ "src": "https://sys3.ru/synergy-api/uploads/articles/2026/11/Риелтор.webp", "alt": "Риелтор" }, { "src": "https://sys3.ru/a/b.webp?x=1", "alt": "" }] }`. Рабочий код backend не менять. Контрактную фикстуру портала обновить через `UPDATE_CONTRACT=1 npx vitest run src/modules/site-monitor/interface/http/site-monitor-contract.spec.ts` (нужен `PROGRAMS_ETL_TEST_ADMIN_URL`); в diff фикстур меняется только `images` этого блока. Если БД недоступна — `blocked`, фикстуру руками не править. Проверка: повторный запуск без `UPDATE_CONTRACT` зелёный, тесты модуля `site-monitor`, читающие sample, зелёные. Без новых тестов: меняются тестовые данные

## 2. portal: картинки и ссылки в карточке
> track: portal
> depends: 1
> specs: —
> arch: —
> files: portal/src/features/site-monitor/model/site-monitor.schema.ts; portal/src/features/site-monitor/model/site-monitor.schema.test.ts; portal/src/features/site-monitor/model/block-images.ts; portal/src/features/site-monitor/model/block-images.test.ts; portal/src/features/site-monitor/model/site-monitor.labels.ts; portal/src/features/site-monitor/model/site-monitor.labels.test.ts; portal/src/features/site-monitor/model/site-monitor.fixtures.ts; portal/src/features/site-monitor/ui/BlockDiff.tsx; portal/src/features/site-monitor/ui/ImageChanges.tsx; portal/src/features/site-monitor/ui/ImageChanges.test.tsx; portal/src/features/site-monitor/ui/LinkChanges.tsx; portal/src/features/site-monitor/ui/LinkChanges.test.tsx; portal/src/features/site-monitor/ui/DiffLines.test.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.test.tsx
> frames: —

- [x] 2.1 TDD: `changeBlockSchema.images` принимает `{ removed, added }`, где сторона — массив `{ src: string, alt: string }` или целое неотрицательное число, а также целое неотрицательное число и `null`; обновлённая фикстура `site-monitor-card-responses.json` проходит схему; отрицательные числа и элементы без `src` отклоняются. Тесты: `sm/model/site-monitor.schema.test.ts`. Реализация: `site-monitor.schema.ts`
- [x] 2.2 TDD: чистая функция `blockImages(images)`: `null` → `null`; число N → `{ total: N }`; объект → `{ removed: { count, names }, added: { count, names } }`, для числовой стороны `names` пуст. Имя — `alt`, если не пустой (после trim), иначе имя файла из `src` без пути и параметров с декодированием `%XX` (ошибка декодирования — как есть). Тесты: `sm/model/block-images.test.ts`. Реализация: `block-images.ts`
- [x] 2.3 TDD: `ImageChanges` в `BlockDiff` — у изменённого блока подзаголовок «ИЗОБРАЖЕНИЯ» и строки `DiffLine` с именами: сначала убранные («−»), затем добавленные («+»); больше 12 строк — первые 12 и «Показать остальное: ещё N изображений» (склонение), затем «Свернуть»; сторона с числом без имён — одна строка «убрано N изображений» / «добавлено N изображений» (склонение), 0 — не показывается; обе стороны пусты — раздела нет. У добавленного и удалённого блока по-прежнему «N изображений». Карточка с блоком из обновлённой фикстуры раскрывается, а не показывает «Не удалось загрузить карточку» (тест в `ChangeCardDetails.test.tsx`). Тесты: `sm/ui/ImageChanges.test.tsx`, `sm/ui/ChangeCardDetails.test.tsx`. Реализация: `ImageChanges.tsx`, `BlockDiff.tsx`, тексты в `site-monitor.labels.ts`
- [x] 2.4 TDD: `LinkChanges` — текст ссылки в кавычках «…», адрес отдельно моноширинным шрифтом. Убранная и добавленная: «Ссылка убрана: «текст»» + адрес; пустой текст — только адрес без кавычек; пустой адрес — «без адреса». Пара: «текст» в кавычках, старый → новый адрес. Адрес `/`, `https://synergy.ru`, `https://synergy.ru/` (в том числе с `?…` или `#…`) — адрес и подпись «главная страница». Сам текст не изменять. Длинные тексты и адреса переносятся, страница на 390 px не прокручивается по горизонтали. Тесты: `sm/ui/LinkChanges.test.tsx` (и обновить ожидания в `DiffLines.test.tsx`). Реализация: `LinkChanges.tsx`, тексты в `site-monitor.labels.ts`

## 3. portal: потеря связи и замечания ревью
> track: portal
> depends: 2
> specs: —
> arch: —
> files: portal/src/features/site-monitor/ui/ChangedTab.tsx; portal/src/features/site-monitor/ui/ChangedTab.test.tsx; portal/src/features/site-monitor/ui/AddedTab.tsx; portal/src/features/site-monitor/ui/AddedTab.test.tsx; portal/src/features/site-monitor/ui/RemovedTab.tsx; portal/src/features/site-monitor/ui/RemovedTab.test.tsx; portal/src/features/site-monitor/ui/ReliabilityTab.tsx; portal/src/features/site-monitor/ui/ReliabilityTab.test.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.test.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.test.tsx; portal/src/features/site-monitor/ui/PageGroupList.tsx; portal/src/features/site-monitor/ui/ReportState.tsx; portal/src/features/site-monitor/ui/ReportState.test.tsx; portal/src/features/site-monitor/model/site-monitor.labels.ts
> frames: —

- [x] 3.1 TDD: `ChangedTab` — ошибка при непустом списке (не загрузилась следующая порция или фоновое обновление) показывает над карточками `ConnectionBanner` с временем `dataUpdatedAt`; карточки и «Показать ещё» остаются. «Повторить»: при `isFetchNextPageError` — `fetchNextPage()`, иначе `refetch()`; после успеха баннер исчезает. При пустом списке — состояние ошибки, как сейчас. `reportOffline=true` — баннера во вкладке нет (его уже показывает `SiteMonitorReport` для запроса отчёта). Тесты: `sm/ui/ChangedTab.test.tsx`, `sm/ui/SiteMonitorReport.test.tsx` (баннер один). Реализация: `ChangedTab.tsx`, `SiteMonitorReport.tsx`
- [x] 3.2 TDD: `AddedTab`, `RemovedTab`, `ReliabilityTab` — ошибка при наличии данных показывает тот же баннер над содержимым, «Повторить» → `refetch()`, проп `reportOffline` работает так же. `ChangeCardDetails` — при неудачном фоновом обновлении показанная карточка остаётся; «Не удалось загрузить карточку» — только без данных; 404 → «Карточка не найдена». Тесты: `sm/ui/AddedTab.test.tsx`, `RemovedTab.test.tsx`, `ReliabilityTab.test.tsx`, `ChangeCardDetails.test.tsx`. Реализация: одноимённые компоненты
- [x] 3.3 TDD: страница без названия (`title: null`) — заголовок `pagePath(url)`, вторая строка с тем же путём не показывается; одинаково в `PageGroupList` (новые и удалённые) и `ReliabilityTab`. Тесты: `sm/ui/AddedTab.test.tsx`, `ReliabilityTab.test.tsx`. Реализация: `PageGroupList.tsx`, `ReliabilityTab.tsx`
- [x] 3.4 Тексты состояния `not-found` («Отчёт за … ещё не сформирован», «Отчёт не найден», оба пояснения) перенести из `ReportState.tsx` в `site-monitor.labels.ts` без изменения текста, без новых тестов: `ReportState.test.tsx` остаётся зелёным. Тест «Фильтры скрыли всё» в `ChangedTab.test.tsx` усилить: точный перечень и порядок `['Метка: a', 'Раздел: /school', 'Поиск: «стоимость»']`

## 4. Проверка на реальных данных
> track: integration
> depends: 1, 2, 3, 6, 7, 8, 9
> specs: —
> arch: —
> files: —
> frames: —

- [ ] 4.1 Вне workflow, без тестов: портал с реальным backend (прогоны 27 и 30 ноября 2026) в браузере на 1440 и 390 px — карточка «Медиацентр» за 30 ноября раскрывается с картинками, строки ссылок по design.md D3, все вкладки открываются, нет горизонтальной прокрутки; ответы всех карточек обоих прогонов проходят схему портала

## 5. Code review
> track: review
> depends: 1, 2, 3, 4, 6, 7, 8, 9

- [x] 5.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 5.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

## 6. portal: надёжность без блока «Откуда взяты описания»
> track: portal
> depends: 3
> specs: —
> arch: —
> files: portal/src/features/site-monitor/ui/ReliabilityTab.tsx; portal/src/features/site-monitor/ui/ReliabilityTab.test.tsx; portal/src/features/site-monitor/model/site-monitor.labels.ts; portal/src/features/site-monitor/model/site-monitor.labels.test.ts; portal/src/features/site-monitor/model/page-groups.ts; portal/src/features/site-monitor/ui/PageGroupList.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.test.tsx
> frames: —

- [x] 6.1 TDD: во вкладке «Надёжность» блока «Откуда взяты описания» нет; блок «Общие элементы страниц» занимает всю ширину; сводка (включая долю описаний моделью) и списки не меняются. Ставшие ненужными тексты и функции (`DESCRIPTIONS_TITLE`, `descriptionsHint`, легенда) удалить; схема ответа API не меняется. Тесты: `sm/ui/ReliabilityTab.test.tsx` (блока нет). Реализация: `ReliabilityTab.tsx`, `site-monitor.labels.ts`
- [x] 6.2 TDD: `pageTitle` и `pagePath` перенести из `sm/ui/PageGroupList.tsx` в `sm/model/page-groups.ts` и применить в `ChangeCardDetails` (название из пробелов — как пустое: показан адрес). В тесте «keeps the shown card when a background refresh fails» (`ChangeCardDetails.test.tsx`) поставить `retryDelay: 0`, чтобы он не ждал реальные повторы. Тесты: `sm/ui/ChangeCardDetails.test.tsx`. Реализация: `page-groups.ts`, `PageGroupList.tsx`, `ReliabilityTab.tsx`, `ChangeCardDetails.tsx`

## 7. portal: мобильная версия — шапка, вкладки, карточки списка, фильтры
> track: portal
> depends: 6
> specs: —
> arch: —
> files: portal/src/components/ui/bottom-sheet.tsx; portal/src/components/ui/bottom-sheet.test.tsx; portal/src/components/ui/tabs.tsx; portal/src/components/ui/tabs.test.tsx; portal/src/features/site-monitor/model/use-is-narrow.ts; portal/src/features/site-monitor/model/use-is-narrow.test.tsx; portal/src/features/site-monitor/ui/ReportHeader.tsx; portal/src/features/site-monitor/ui/DayPicker.tsx; portal/src/features/site-monitor/ui/ReportTabs.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.tsx; portal/src/features/site-monitor/ui/ChangeCardItem.tsx; portal/src/features/site-monitor/ui/ChangeFilters.tsx; portal/src/features/site-monitor/ui/MobileFilters.tsx; portal/src/features/site-monitor/ui/PageFilters.tsx; portal/src/features/site-monitor/ui/*.test.tsx; portal/src/features/site-monitor/model/site-monitor.labels.ts
> frames: oQ8fR; hyZ4o

Узкий экран — ширина меньше 640 px (`max-sm`). От 640 px вид не меняется. Верхняя панель портала («Меню») остаётся общей, «Изменения сайта» из макета не переносится; порядок вкладок — как сейчас.

- [x] 7.1 TDD: хук `useIsNarrow()` — `matchMedia('(max-width: 639.98px)')` с подпиской, без `matchMedia` — `false`. Общий компонент `BottomSheet` (`open`, `onClose`, `title`, `action`, `body`, `footer`): шторка снизу по макету `hyZ4o` (Sheet `Ygx0c`: скругление сверху, полоска-захват, заголовок 20 и действие справа, отступы 10/20/24/20, затемнение), высота до 90% экрана с прокруткой внутри, закрытие по затемнению и Esc, фокус через `useModalBehavior`. Тесты: `sm/model/use-is-narrow.test.tsx`, `components/ui/bottom-sheet.test.tsx`. Реализация: `use-is-narrow.ts`, `bottom-sheet.tsx`
- [x] 7.2 Вид на узком экране по `oQ8fR`: переключатель дня на всю ширину (высота 44, дата по центру, стрелки по краям, список дней не выходит за экран); подпись-сводка шапки и подзаголовок вкладки скрыты, заголовок `h1` доступен скринридеру; вкладки — лента таблеток высотой 34 с числом в подписи («Новые 26»), активная — тёмная, активная прокручена в видимую область, «Надёжность» с проблемами сохраняет тон предупреждения, поведение клавиатуры не меняется (вариант `Tabs`, десктопный вид прежний). TDD: активная вкладка прокручивается в видимую область, число входит в подпись варианта. Тесты: `components/ui/tabs.test.tsx`, `sm/ui/ReportTabs.test.tsx`. Реализация: `ReportHeader.tsx`, `DayPicker.tsx`, `tabs.tsx`, `ReportTabs.tsx`, `SiteMonitorReport.tsx`
- [x] 7.3 TDD: `ChangeCardItem` на узком экране по карточкам `oQ8fR`: отступ 14, сверху метка и «8 стр.» (число страниц, если их больше одной), название 16 (до двух строк), описание 13, «Что изменилось»; адрес, раздел и служебная строка (источник описания, снимки) на узком экране в списке скрыты — они видны в раскрытой карточке (группа 8). Тесты: `sm/ui/ChangeCardItem.test.tsx` (создать) или существующий `ChangedTab.test.tsx`. Реализация: `ChangeCardItem.tsx`
- [x] 7.4 TDD: `MobileFilters` на узком экране вместо панели фильтров во вкладке «Изменённые» (по `oQ8fR`, `hyZ4o`): строка «Поиск» + кнопка «Фильтры · N» (N — число заданных фильтров без поиска, при 0 — «Фильтры»), ниже «Показано X из Y карточек». Кнопка открывает `BottomSheet` «Фильтры»: метки строками с чекбоксом, цветом метки и числом; «Только содержательные»; «Раздел сайта» (`SectionFilter`, поповер не обрезается шторкой, Esc закрывает сначала его); «Сбросить». Изменения — черновик, применяются кнопкой «Показать N карточек» (число — из `cardsInfiniteQuery` по черновику, пока грузится — «Показать»), закрытие без кнопки их отбрасывает. Те же правила меток, что в `ChangeFilters` (все включены = без фильтра; вынести общую чистую функцию). Вкладки «Новые» и «Удалённые» — та же строка и шторка с разделом (и причиной у «Удалённых»), кнопка «Показать». Тесты: `sm/ui/MobileFilters.test.tsx`, `ChangeFilters.test.tsx`, `AddedTab.test.tsx`, `RemovedTab.test.tsx`. Реализация: `MobileFilters.tsx`, `ChangeFilters.tsx`, `PageFilters.tsx`

## 8. portal: мобильная версия — раскрытая карточка на весь экран
> track: portal
> depends: 7
> specs: —
> arch: —
> files: portal/src/features/site-monitor/ui/ChangedTab.tsx; portal/src/features/site-monitor/ui/ChangedTab.test.tsx; portal/src/features/site-monitor/ui/MobileCard.tsx; portal/src/features/site-monitor/ui/MobileCard.test.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.test.tsx; portal/src/features/site-monitor/ui/BlockDiff.tsx; portal/src/features/site-monitor/ui/BlockShots.tsx; portal/src/features/site-monitor/ui/ShotImage.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.tsx; portal/src/features/site-monitor/model/use-report-params.ts; portal/src/features/site-monitor/model/use-report-params.test.tsx; portal/src/features/site-monitor/model/site-monitor.labels.ts
> frames: Qimj8

- [x] 8.1 TDD: на узком экране (`useIsNarrow`) карточка из параметра `card` показывается отдельным видом вместо шапки отчёта, вкладок и списка: панель «назад» высотой 56 с подписью «Изменённые · 1 из 246» (номер среди загруженных карточек и `total`; карточки нет среди загруженных — «Изменённые»). Открытие карточки на узком экране добавляет запись в историю (системная «Назад» возвращает к списку), на широком — `replace`, как сейчас. «Назад» в панели: если карточка открыта из списка — `navigate(-1)`, по прямой ссылке — убрать `card` через `replace`. После возврата список на прежнем месте прокрутки. Прямая ссылка с `card` открывает карточку, фильтры и день сохраняются. Тесты: `sm/ui/ChangedTab.test.tsx`, `SiteMonitorReport.test.tsx`, `use-report-params.test.tsx`. Реализация: `ChangedTab.tsx`, `SiteMonitorReport.tsx`, `use-report-params.ts`
- [x] 8.2 TDD: `MobileCard` по `Qimj8`: метка и «8 страниц», название 18, адрес страницы ссылкой (путь, перенос по символам), описание в карточке с подписью «описание: модель», затем содержимое `ChangeCardDetails` (страницы, мета-теги, вне блоков, блоки). Блок: отступ 12, строки ссылок, картинок и текста на всю ширину, снимки друг под другом на всю ширину блока, недоступный снимок — компактная плашка с причиной (96 px). Название и описание — из элемента списка; при прямой ссылке без загруженного элемента — из данных карточки. Подписи снимков остаются «Было» / «Стало» без даты. На 360 и 390 px нет горизонтальной прокрутки. Тесты: `sm/ui/MobileCard.test.tsx`. Реализация: `MobileCard.tsx`, `BlockDiff.tsx`, `ShotImage.tsx`, `BlockShots.tsx`

## 9. portal: остаток ревью мобильной версии
> track: portal
> depends: 8
> specs: —
> arch: —
> files: portal/src/features/site-monitor/ui/MobileFilters.tsx; portal/src/features/site-monitor/ui/MobileFilters.test.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.test.tsx
> frames: —

- [x] 9.1 TDD: в шторке фильтров вкладки «Изменённые» (`ChangedFiltersSheet` в `MobileFilters.tsx`) `SectionFilter` получает `inline`, как уже сделано в `PageFiltersSheet`: дерево разделов раскрывается в потоке на ширину тела шторки, а не абсолютным поповером. Тест в `sm/ui/MobileFilters.test.tsx` проверяет расположение дерева в обеих шторках («Изменённые» и «Новые»/«Удалённые») и падает без `inline`. Реализация: `MobileFilters.tsx`
- [x] 9.2 TDD: «Изменения вне блоков» в `ChangeCardDetails` — значения переносятся по словам (`[overflow-wrap:anywhere]` вместо `break-all`), длинный ключ тоже переносится и не выходит за край на 360 px. Тест: `sm/ui/ChangeCardDetails.test.tsx`. Реализация: `ChangeCardDetails.tsx`
