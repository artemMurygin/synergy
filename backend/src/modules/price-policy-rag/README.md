# price-policy-rag: каталог программ и курсов

Загрузчик каталога (`scripts/catalog-load`), поиск и агент `catalog` (`interface/agent`). Подробности — `backend/CLAUDE.md`, раздел «Каталог программ»; решения — `openspec/changes/programs-catalog-search-agent/design.md`.

## Инструменты агента

Оба инструмента строгие (zod): лишние поля и неизвестные значения отклоняются ошибкой с перечнем допустимых значений.

### search_catalog

Вход: `query?` (до 500 символов), `kind` (`program|course|any`, по умолчанию `any`), `filters?`, `sort` (`relevance|price_asc|title`), `limit` (1..20, по умолчанию 8).

Фильтры: общие `format_group[]` (`distance|offline|part_time|evening_weekend`), `organisation[]`, `price_max` (руб); только программы `level[]`, `admission_base[]` (`grade9|grade11|spo|vo`), `government_support`; только курсы `course_kind[]`. Значения внутри фильтра — ИЛИ, разные фильтры — И; `format_group`, `admission_base` и `price_max` выполняются одним вариантом. Нужен `query` или фильтр. Фильтры программ и курсов одновременно или противоречащие `kind` — ошибка; при `kind=any` и фильтре одного типа ищется один тип, в ответе `skipped_kind`.

Ответ (`SearchOutcome`):

- `results[]` — карточки: `kind`, `source_id`, `title`, `subtitle`, организация, формы подходящих вариантов (`formats` полные, `formats_short` — подписи групп форм), цена min/max с пояснением («в год, первый год» / «за курс»), `why` (до 160 символов). Без полного summary и внутреннего id.
- `total`; `facets` (тип, уровень, группа форматов, организация, вид курса; до 10 значений);
- `relax_hints?` (при `total < 3`): `without_filter`, `unknown_values`;
- `related_courses?` — до 5 подходящих курсов к запросу о высшем образовании (карточки курсов; при превышении бюджета отбрасываются первыми);
- `skipped_kind?`; `degraded?` (`embedding` | `rerank`).

Без `query` — сортировка по `sort` (по умолчанию `price_asc`), без эмбеддинга и реранкинга. Ответ ограничен бюджетом размера, усечение помечается.

### get_details

Вход: `entity` (`program|course`), `ids` (1..5 значений `source_id`), `fields` (1..10 разделов).

Разделы программы: overview, prices, exams, about, disciplines, careers, practice, teachers, advantages, alumni, study_process, graduation, facilities, extra, qualification, documents. Разделы курса: overview, prices, about, audience, disciplines, practice, teachers, advantages, study_process, goals, alumni, faq, admission_documents, documents.

Ответ: `records[]` в порядке `ids` (раздел `overview` всегда; нет данных — явное «нет данных»), `not_found[]` для неизвестных id. Раздел чужой сущности — ошибка с перечнем. Длинные тексты усекаются с пометкой; `overview` и `prices` не усекаются.

## Агент

`name='catalog'`, `mode='isolated'`, только эти два инструмента. Отвечает по-русски кратко, для каждой записи указывает `source_id` и завершает ответ блоком «Записи:» (`<source_id> — <название>`). Об экзаменах говорит только по разделу `exams`.
