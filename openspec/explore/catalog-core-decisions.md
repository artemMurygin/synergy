# Ядро каталога программ — решения

Фиксирую решения пользователя по сущностям ядра (этап 1). Источник — лист «Программы (новая шапка)»
сводной таблицы `1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q`: строка 1 — разметка сущностей пользователем,
строка 5 — ID поля.

## Общие правила

- **Notes.** Если поле помечено сущностью в строке 1, но его нет в списке полей этой сущности,
  оно уходит в одно общее поле `notes` этой сущности («заметки / примечание / дополнительная информация»).
  Правило действует для всех сущностей.
- **Флаги «Есть».** `offer.*.available` в БД не храним: «вариант есть» = «есть строка в `program_offers`».
- **Незамеченные колонки.** Если колонка не помечена в строке 1, в ядро она не входит.
- **Имена полей** — английские, правильное написание (решение 6).

## organisation

| Поле | Откуда |
|---|---|
| id | — |
| name | `org.name` «Вуз» |
| notes | `content.org_about` «О вузе» — текст один на вуз, хранится один раз в notes организации |

## programs

| Поле БД | Откуда (ID в строке 5) |
|---|---|
| id | суррогатный ключ; ПРГ-NNNN сводной таблицы не храним (решение 4) |
| organization_id | `org.name` → organisation |
| program_level_id | `program.level` → справочник уровней (СПО, БАК, СПЦ, МАГ, АСП, ОРД) |
| has_government_support | `program.state_support` |
| specialization | `program.specialty` «Специальность (СПО)» |
| direction | `program.direction` «Направление (ВО)» |
| profile | `program.profile` |
| faculty | `program.faculty` |
| direction_code | `program.direction_code` |
| qualification_diploma | `program.qualification` «Квалификация в дипломе» |
| qualification_project_id | `program.addon.qualification_project` → qualification_project |
| product_presentation | `program.material.pp` «ПП» (решение 2) |
| curriculum | `program.material.up` «УП» — учебный план |
| program_info_id | → program_info |
| notes | помечены programs/Products, но не в списке: `program.prof_spo`, `program.addon.po`, `program.accreditation_note`, `program.admission_note`, `program.addon.dpo`, `program.format_note`, `program.material.presentation` «Презентация клиенту» |

## qualification_project

- Источник: лист «МБ квалификация» книги ЦП, ссылка пользователя `1FxBtRN2BJZ9ZJI9Z2o9rstFtM2mAxs6XcZejdZ-1gnQ`. 38 строк — курсы проекта «Квалификация» по факультетам.
- Отдельной страницей в сводную таблицу лист не выгружался. При заполнении программ его использовали только как МБ, чтобы проставить стоимость и срок проекта, `program.addon.qualification_project.price` и `.duration`.
- Колонки листа: Факультет, Название, Речевой модуль (вход), Стоимость, Варианты оплаты, Срок обучения, Презентация, Учебный план, Демо-доступ, Бриф.
- В колонке «Демо-доступ» лежат логины и пароли. В БД их не переносим (D9: без секретов).
- Поля (утверждено): id, faculty, name, intro_speech, price, payment_options, duration, presentation, curriculum, brief, notes.
- Связь программа → проект: по названию проекта из `program.addon.qualification_project` плюс факультет.

## program_info

Поля берём по ID строки 5 без префикса `content.`:
about, teachers, disciplines, practice, careers, alumni, study_process, graduation, teaching_career,
advantages, extra, facilities, freshman_kit, academic_degree (`program.academic_degree`), goals.

Исключены: `mb_variant` (служебный ключ сопоставления МБ); `org_about` перенесён в organisation.notes.
Не помечены, значит не входят: `content.mb_ref`, `content.portfolio`, `content.salary`, `content.needs_questions`.

## program_offers — условие (решено)

Одна строка — один вариант поступления и обучения.

| Поле | Смысл |
|---|---|
| id | — |
| program_id | → programs |
| study_format_id | → справочник форматов (ПКО, ПВО, ПВД, ДО и т. д.) |
| admission_base_id | → справочник баз: 9 кл., 11 кл., СПО, ВО |
| duration | срок обучения |
| notes | примечание к варианту (`offer.*.note`) |

## offer_prices — цена (решено)

Одна строка — одна цена варианта.

| Поле | Смысл |
|---|---|
| id | — |
| offer_id | → program_offers |
| period | first_year, next_years |
| kind | обычная, гарантия трудоустройства |
| amount | сумма |

## Не входят в ядро

`program.id`, `program.seq_no`, `program.addon.alternative`, `program.external_id`, `program.material.mb`,
`program.material.reviews`, `service.batch`, `service.review_status`, `exam.*` (не помечены).
Особые цены `price.*` (выпускники, регионы, СНГ) — удалены, не переносим (решение пользователя).

## Справочники (источник — лист «Рабочие сокращения» сводной таблицы)

**program_levels:** АСП Аспирантура, БАК Бакалавриат, МАГ Магистратура, СПО Среднее профессиональное образование,
СПЦ Специалитет, ОРД Ординатура. ОРД берём из сводной таблицы: там 2 программы, в «Рабочих сокращениях» этого уровня нет.

**study_formats** — храним так, как формы названы в сводной таблице (решение пользователя: без разбиения на «формат» и «форму по закону»).
Расшифровки сокращений — из листа «Рабочие сокращения».

| code (колонки сводной) | name (как в таблице) |
|---|---|
| pko | ПКО — программа классического обучения |
| pko_online | ПКО онлайн (ПКОon — полностью онлайн) |
| pvo_full | ПВО очная — программа вечернего обучения |
| pvo_mixed | ПВО очно-заочная |
| pvd_full | ПВД очная — программа выходного дня |
| pvd_mixed | ПВД очно-заочная |
| distance | Очно-заочная (дистанционная) — ДО |
| distance_tutor | Очно-заочная с поддержкой преподавателя (дистанционная): ДО + регулярные вебинары с преподавателем (по шапке ЦП «ДО с поддержкой преподавателя (1 вебинар …)»); 69 программ |
| hybrid | Гибридная: 7 семестров ДО онлайн, 8-й очно (по шапке листа «Дубай» ЦП); 6 программ Синергия Дубай |
| tf | Форма не указана (ТФ); 3 программы, вопрос в задаче SYN-32 |
| pvdr | ПВДр — программа выходного дня с трудоустройством (колонок в сводной нет, оставлено на будущее) |
| pzo | ПЗО — программа заочного обучения (колонок в сводной нет, оставлено на будущее) |

Смысл «ДО с поддержкой преподавателя» и «гибридной» взят из шапок исходного прайса ЦП. ТФ без формы — задача SYN-32.

**admission_bases:** 9 кл., 11 кл., СПО, ВО.

## courses (лист «Курсы и ДПО (новая шапка)», 1197 строк)

| Поле БД | Откуда | Заполнено |
|---|---|---|
| id | суррогатный; КРС-NNNN не храним | |
| organization_id | `product.holder` → organisation; **может быть пустым** (решение: курс без организации допустим) | 28% |
| course_kind_id | `product.kind` → справочник видов: ПК, ПП, ДО, MBA… | 21% |
| name | `product.name` | 100% |
| direction | `product.direction` | 82% |
| document | `product.document` | 65% |
| curriculum | `product.material.curriculum` «Учебный план» | 74% |
| product_presentation | `product.material` «Материалы» | 24% |
| course_info_id | → course_info | |
| notes | квалификация, дата зачисления, статус набора, трудоустройство, стажировки, встречи с тьютором, график, площадка, набор в группы, курсы в подарок, скидки и акции, цены по срокам, макс. срок рассрочки, срок доступа, число уроков, часы теории/практики, число ДЗ, дипломные проекты, образец документа, ссылка на сайт | |

## course_info — все 11 разделов (решение)

about (`product.description` + `content.about` + `content.accent`), advantages (`content.advantages` + `product.material.utp`),
study_process (`content.format_details`), disciplines, audience, practice, teachers, goals (`content.result`),
alumni (`content.successful_students`), admission_documents, faq.

## course_offers / course_prices

- **course_offers:** course_id, tariff (default, basic, optima, premium), study_format_id, duration, hours, notes.
- **study_format — общий справочник с программами** (решение). В него добавляются форматы курсов из `product.format` (19 вариантов: очно, онлайн, «онлайн + 3 очных модуля»…).
- **course_prices:** course_offer_id, kind (full, installment, lump_sum), amount.
- Удаляем: цены по категориям клиента (новый клиент, выпускники и студенты МТИ, ВО/СПО + ДПО), цену для студентов, будущую цену, валюту.
- Не переносим: `product.id`, `service.*`, CRM-названия и ID, техтребования, брифы и продажные материалы, «боли», аргумент для продажи, скрипт альтернативы, поля с одной строкой.
- **Курсы-альтернативы — решено (вариант А):** связь со специальностью колледжа не переносим (`college_specialty`, `college_qualification`, `alt_priority`, `content.alt_script`). 852 строки «Реестра короткосрочных курсов» схлопываются в 130 курсов: каждый курс хранится один раз. Всего курсов ≈ 460 вместо 1197. Ключ схлопывания при загрузке — название курса (+ цена/срок для проверки, что это один курс).

## Поисковый документ (summary) — требование пользователя

- **Требование.** Для каждой программы и каждого курса нужно поле summary: текстовый блок, собранный из всех полей.
  По нему строятся векторные эмбеддинги и индекс BM25 для гибридного поиска программ и курсов.
- **Где учитывается.** И в БД (хранение и индексы), и в скрипте выгрузки: он собирает summary, индексирует, создаёт эмбеддинги.
- **Хранение — решено:** отдельная таблица `search_documents`.
  Поля: owner_type (program | course), owner_id, summary, content_hash, search_tsv (BM25), embedding (vector), embedding_model, updated_at.
  Одна строка на программу или курс.
- **Сборка summary** — скрипт выгрузки, по шаблону. В шаблон входят:
  - название, уровень или вид, вуз, направление, код, профиль, квалификация, документ;
  - форматы, базы, сроки, диапазон цен;
  - разделы program_info / course_info.
  Заметки (`notes`) в шаблон не входят.
- **Эмбеддинги.** Пересчитываются только при изменении `content_hash`. Модель — через OpenRouter, выбор открыт.
- **Расширения — решено:** ставим сразу **pgvector** (эмбеддинги, HNSW) и **ParadeDB `pg_search`** (индекс BM25).
  - Dev-БД в `backend/docker-compose.yml` сейчас на образце `pgvector/pgvector:pg17`: pgvector есть, `pg_search` нет. Нужен образ с обоими расширениями (ParadeDB поставляет образ с `pg_search` и pgvector) или своя сборка.
  - Локальная тестовая БД (порт 5432) и прод-сервер — расширения ставит инфраструктура, это нужно проверить.
  - Миграции проекта (`backend/db/migrations`) сейчас не создают расширений. Первая миграция ядра делает `CREATE EXTENSION IF NOT EXISTS vector` и `pg_search`.

## Открытые вопросы

1. ТФ без формы (3 программы) — в задаче SYN-32 к Ринате, на схему не влияет.
