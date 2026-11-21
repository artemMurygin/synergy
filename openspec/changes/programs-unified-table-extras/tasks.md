# Задачи: programs-unified-table-extras

Change меняет данные, а не код приложения: architecture.md и ui-design.md не нужны. Группа 1 — инструменты, группы 2+ — пачки данных workflow `fill-unified-batch` (args с `target`, см. design.md D12, таблица пачек). Решения D0–D11 — в design.md первого change, D12–D15 — здесь.

## 1. Инструменты и целевые листы
> track: backend
> depends: —
> specs: —
> arch: —
> files: backend/scripts/programs-unified/**, .claude/workflows/fill-unified-batch.js
> frames: —

- [x] 1.1 Целевые листы (D12): `targets.ts`, колонка «Целевой лист» словаря, `init-target`, `header --target` (`target.json`), лист и префикс ID в `merge`, `merge --deferred|--supplement`, `fix`, `reconcile`, `add-fields`.
- [x] 1.2 Книги 1б в CLI (`academy`, `dpo`, `dpo-mti`, `short`, `basta`) и раскладки листов 1б в `EXTRA_SOURCES` (D14); манифест: разделы одной ячейкой, повтор шапки, явные шапки и строки-записи, объединённые названия; вход агентов: контакты по заголовку скрыты, `target`, `sourceHint`.
- [x] 1.3 Канон сроков с «нед» и «дн», «12 месяцев» -> «1 г» (D13); связь МВА -> «МБ МВА» с `trustLink` (D14).
- [x] 1.4 Workflow: аргумент `target`, правила извлечения и проверки для продуктов и справочников (D13).
- [x] 1.5 Тесты на фикстурах раскладок 1б (`extras.spec.ts`).
- [x] 1.6 Листы «Курсы и ДПО (новая шапка)» и «Справочники (новая шапка)» созданы `init-target`, строки словаря записаны.
- [x] 1.7 Реестр (D15): решения пользователя в плане, пачки 1б в колонке «Пачка», статусы по файлам пачек.
- [x] 1.8 Dry-run `extract-input` по всем 20 пачкам: записи и чанки — в design.md.

## 2. Пилот: ДПО МТИ / Общий реестр
> track: integration
> depends: 1
> specs: —
> arch: —
> files: backend/src/modules/price-policy-rag/data/unified/batches/1b-01-dpo-mti/**
> frames: —

- [ ] 2.1 Пачка 1b-01-dpo-mti без записи, затем с `write: true`: извлечение, валидация, исправление, выборка, новые поля (тарифы), слияние, сверка, покрытие.
- [ ] 2.2 Проверка экспертом: формат листа курсов, поля тарифов, держатель. Поправки — в правила workflow до тиража.

## 3. Курсы и ДПО
> track: integration
> depends: 2
> specs: —
> arch: —
> files: backend/src/modules/price-policy-rag/data/unified/batches/1b-0[2-9]-*/**, backend/src/modules/price-policy-rag/data/unified/batches/1b-10-*/**
> frames: —

- [ ] 3.1 Пачки 1b-02 … 1b-09 (Академия, MBA, ЦИ и Соло, Онлайн-школа, Басты, ТФ).
- [ ] 3.2 Пачка 1b-10 (краткосрочные курсы, 58 чанков): решить по итогам пилота модель извлечения.
- [ ] 3.3 Отчёты о покрытии и проверка экспертом по каждой пачке.

## 4. Справочники
> track: integration
> depends: 2
> specs: —
> arch: —
> files: backend/src/modules/price-policy-rag/data/unified/batches/1b-1[1-5]-*/**
> frames: —

- [ ] 4.1 Пачки 1b-11 … 1b-15 (заглушки ОШ и ЕГЭ/ОГЭ, мероприятия, партнёры, конкуренты ТФ).
- [ ] 4.2 Отчёты о покрытии и проверка экспертом.

## 5. Листы с «Переносить? = Не решено»
> track: integration
> depends: 3, 4
> specs: —
> arch: —
> files: backend/src/modules/price-policy-rag/data/unified/batches/1b-1[6-9]-*/**, backend/src/modules/price-policy-rag/data/unified/batches/1b-20-*/**
> frames: —

- [ ] 5.1 Пользователь подтверждает перенос: курсы факультетов, способы оплаты, памятка по группам продуктов, скидки, региональные ставки.
- [ ] 5.2 Пачки 1b-16 … 1b-20, отчёты о покрытии и проверка экспертом.

## 6. Итог второго прогона
> track: review
> depends: 3, 4, 5
> specs: —
> arch: —
> files: —
> frames: —

- [ ] 6.1 `registry`: листы 1б — «Перенесено»; листы «Не решено» — решение пользователя (в объём отдельной пачкой или «Не переносим»).
- [ ] 6.2 Сводный отчёт: записей по целевым листам и книгам, полей в словаре по листам, открытых вопросов эксперту. Переход к change 2 (`programs-catalog-schema`).
