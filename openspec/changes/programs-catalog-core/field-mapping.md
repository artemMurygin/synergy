# Маппинг колонок сводной таблицы на ядро каталога

Источник — сводная таблица `1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q`:
- лист «Программы (новая шапка)» — 199 колонок, 581 строка данных;
- лист «Курсы и ДПО (новая шапка)» — 95 колонок, 1197 строк.

Ключ колонки — ID в строке 5, данные с 6-й строки. Таблицы и поля — по `design.md` D5. Решения пользователя — `openspec/explore/catalog-core-decisions.md`.

Заполненность («запол.») посчитана по снимку `schema-b-viz/build/grids.json`. Пустыми считаются `''`, `-` и `—`.

Обозначения:
- `→ notes` — колонка помечена сущностью, но не вошла в её список полей, поэтому значение уходит в `notes` этой сущности;
- **не переносим** — в ядро не входит, причина указана.

## Общие правила нормализации (для загрузчика)

1. **Пустые значения.** Обрезать пробелы по краям. `''`, `-`, `—` = NULL. Строку из одних пробелов и переводов строки тоже считать NULL.
2. **Цены → числа** (`offer_prices.amount`, `course_prices.amount`, `qualification_project.price`).
   - Удалить пробелы, неразрывные пробелы и символы валюты рубля (`р.`, `руб.`, `₽`).
   - Суффикс `к` означает ×1000: `200к` → 200000.
   - Пояснение в скобках отрезать, число сохранить, пояснение записать в `notes` варианта: `1 000 000 руб. (год)` → 1000000 и в notes «цена: за год».
   - Не число: диапазон `15 000-60 000`, сумма в другой валюте `10 000 $`, текст. Строку цены не создавать, исходное значение записать в `notes` варианта с префиксом «цена: …». В ядре нет валюты (решение пользователя), поэтому долларовые суммы ценой не становятся.
   - Отрицательных значений в источнике нет. Ограничение `CHECK (amount >= 0)` их отклонит.
3. **«Да»-флаги не храним.** Колонки `offer.*.available` в БД не попадают (решение пользователя).
   - Вариант программы (`program_offers`) создаётся для пары «форма × база», если `offer.<форма>.<база>.available` непуст (`Да`, `да`, `11 кл`) **или** заполнена хотя бы одна из колонок этой пары: цена, срок, примечание.
   - Флаг уровня формы `offer.<форма>.available` (без базы) вариант не создаёт.
4. **Склейка курсов по названию** (решение пользователя, вариант А).
   - Ключ — нормализованное `product.name`: обрезка, схлопывание пробелов, регистр не важен, `ё` = `е`.
   - Строки с одним ключом — один курс, если у них совпадают `product.price` и `product.duration`. При расхождении — отдельные курсы и запись в лог загрузки.
   - Ожидаемо около 460 курсов из 1197 строк. 852 строки «Реестра короткосрочных курсов» сводятся к 130.
   - Связь с колледжем (`product.college_specialty`, `product.college_qualification`, `product.alt_priority`, `content.alt_script`) не переносится.
5. **Связь программы с `qualification_project`** — по названию проекта из `program.addon.qualification_project` и факультету.
   - Сначала точное совпадение нормализованного названия (правило 4).
   - Если проектов с таким названием несколько, выбрать тот, чей `faculty` входит в `programs.faculty` без учёта регистра. Факультет в программах записан с адресом: «ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол …».
   - Нет однозначного совпадения — `qualification_project_id = NULL` и запись в лог.
6. **Код направления.** Часть кодов Google превратил в даты: `2002-03-09` вместо `09.03.02`. Значение вида `20YY-MM-DD` переписать в `DD.MM.YY`.
7. **Справочники — по коду.**
   - `program.level` → `program_levels.code`, значение как есть.
   - Форма обучения программы — из сегмента ID колонки, база — из следующего сегмента: `offer.pko.grade11.*` → `study_formats.code = 'pko'`, `admission_bases.code = 'grade11'`.
   - `product.kind` → `course_kinds.code`, кириллическое `МВА` → `MBA`.
   - `product.format` → `study_formats.code` по таблице ниже.
   - Неизвестное значение — NULL в ссылке, исходный текст в `notes`, запись в лог.
8. **Организации.** `org.name` и `product.holder` — названия `organisation.name` без изменений. Одно название в обоих листах — одна организация. Пустой `product.holder` → `courses.organization_id = NULL`.
9. **Ссылки на материалы** (`curriculum`, `product_presentation`, поля проекта).
   - Хранить URL гиперссылки ячейки.
   - Если в ячейке несколько файлов или подпись несёт смысл (название файла), записать строки «подпись: URL» через перевод строки.
   - Подпись `#` отбросить.
   - Ячейка без ссылки — текст как есть.
10. **Склейка в `notes`.**
    - Каждая колонка — отдельная строка «<заголовок колонки>: <значение>», в порядке колонок листа. Заголовок — из строки шапки, например «Профессия СПО», «Срок с ПО».
    - Колонки уровня формы (`offer.distance.job_guarantee_surcharge`) копируются в `notes` всех вариантов этой формы у программы.
11. **Господдержка.** `program.state_support`: `+` → `true`, пусто → `false`.
12. **Описания (`program_info`, `course_info`).**
    - Одна строка листа даёт одну запись описания. Если разделы описаний двух программ совпадают полностью, загрузчик может переиспользовать одну запись (`programs.program_info_id` не уникален).
    - Несколько колонок в одном разделе (`course_info.about` = `product.description` + `content.about` + `content.accent`) склеиваются через пустую строку в указанном порядке, пустые пропускаются.

## Лист «Программы (новая шапка)»

### Программа и организация

| ID (строка 5) | Запол. | Куда | Комментарий |
|---|---|---|---|
| `program.id` | 581 | **не переносим** | ПРГ-NNNN, суррогатный ключ в БД (решение 4) |
| `program.seq_no` | 50 | **не переносим** | порядковый номер строки |
| `org.name` | 569 | `organisation.name`, `programs.organization_id` | 12 строк пачки `10-intl` без вуза → NULL |
| `program.level` | 577 | `programs.program_level_id` | 4 строки Дубая без уровня → NULL |
| `program.state_support` | 186 | `programs.has_government_support` | правило 11 |
| `program.specialty` | 145 | `programs.specialization` | |
| `program.direction` | 430 | `programs.direction` | |
| `program.profile` | 383 | `programs.profile` | |
| `program.faculty` | 332 | `programs.faculty` | |
| `program.prof_spo` | 11 | `programs` → notes | «Профессия СПО» |
| `program.direction_code` | 551 | `programs.direction_code` | правило 6 |
| `program.qualification` | 101 | `programs.qualification_diploma` | |
| `program.addon.alternative` | 236 | **не переносим** | альтернативы вне ядра |
| `program.addon.qualification_project` | 256 | `programs.qualification_project_id` | правило 5 |
| `program.addon.po` | 143 | `programs` → notes | |
| `program.accreditation_note` | 16 | `programs` → notes | |
| `program.addon.qualification_project.price` | 202 | **не переносим** | дубль `qualification_project.price` из листа «МБ квалификация». Загрузчик может сверить |
| `program.addon.qualification_project.duration` | 201 | **не переносим** | дубль `qualification_project.duration`, как выше |
| `program.admission_note` | 22 | `programs` → notes | |
| `program.addon.dpo` | 1 | `programs` → notes | |
| `program.format_note` | 6 | `programs` → notes | |
| `program.external_id` | 3 | **не переносим** | решение пользователя |

### Варианты обучения и цены

Колонки по шаблону `offer.<форма>.<база>.<поле>`. Форма → `study_formats.code`, база → `admission_bases.code` (правило 7). Одна пара «форма × база» даёт один `program_offers` (правило 3).

| Поле колонки | Куда |
|---|---|
| `available` (и `offer.<форма>.available`) | **не храним** — признак для создания варианта (правило 3) |
| `price_first_year` | `offer_prices` (`period = first_year`, `kind = standard`) |
| `price_next_years` | `offer_prices` (`next_years`, `standard`) |
| `price_first_year_job_guarantee` | `offer_prices` (`first_year`, `job_guarantee`) |
| `price_next_years_job_guarantee` | `offer_prices` (`next_years`, `job_guarantee`) |
| `duration` | `program_offers.duration` |
| `duration_with_po` | `program_offers` → notes, «Срок с ПО: …» |
| `note` | `program_offers` → notes |

Пары, которые есть в листе:

| Форма | Базы | Особенности |
|---|---|---|
| `pko` | grade9, grade11, vo | все поля, есть цены с гарантией трудоустройства |
| `pko_online` | grade9, grade11, vo | без цен с гарантией |
| `pvo_mixed` | grade9, grade11, spo, vo | `duration_with_po` у grade11 и spo пустой (0 строк) |
| `pvo_full` | grade11 | есть цены с гарантией (1 строка) |
| `pvd_full` | grade11 | колонки цен с гарантией пустые |
| `pvd_mixed` | grade11, spo | |
| `distance` | grade9, grade11, spo, vo | `offer.distance.job_guarantee_surcharge` (24 строки, «плюс 40 000 ко всем годам») → notes всех вариантов `distance` программы (правило 10) |
| `distance_tutor` | grade9, grade11, spo, vo | `available` у grade11 бывает `11 кл` — считается «есть» |
| `hybrid` | vo | `offer.hybrid.vo.price` (6 строк, «7 сем - 90 000 8-й сем - 540 000») — не одна цена, строк `offer_prices` нет, текст → notes варианта `hybrid`/`vo` |
| `tf` | — (база NULL) | `offer.tf.price_first_year` → `offer_prices` (`first_year`, `standard`), `offer.tf.duration` → `duration` |

Формы `pvdr` и `pzo` есть в справочнике, колонок под них нет (оставлены на будущее, решение пользователя).

### Особые цены и экзамены

| ID | Куда | Причина |
|---|---|---|
| `price.alumni_us.*`, `price.alumni_us_pvo.*`, `price.regions_rf.*`, `price.cis.*` | **не переносим** | особые цены удалены (решение пользователя) |
| `exam.any.all`, `exam.grade11.required`, `exam.grade11.choice`, `exam.spo.all`, `exam.vo.all`, `exam.audition` | **не переносим** | не помечены, экзамены вне ядра |

### Материалы

| ID | Запол. | Куда | Комментарий |
|---|---|---|---|
| `program.material.mb` | 424 | **не переносим** | ссылка на МБ, служебная |
| `program.material.up` | 418 | `programs.curriculum` | правило 9, у 416 есть гиперссылка |
| `program.material.pp` | 299 | `programs.product_presentation` | правило 9 |
| `program.material.presentation` | 87 | `programs` → notes | «Презентация клиенту» |
| `program.material.reviews` | 1 | **не переносим** | решение пользователя |

### Содержание (`program_info`)

| ID | Запол. | Куда |
|---|---|---|
| `content.about` | 441 | `program_info.about` |
| `content.teachers` | 383 | `program_info.teachers` |
| `content.disciplines` | 441 | `program_info.disciplines` |
| `content.practice` | 224 | `program_info.practice` |
| `content.careers` | 416 | `program_info.careers` |
| `content.alumni` | 61 | `program_info.alumni` |
| `content.study_process` | 67 | `program_info.study_process` |
| `content.graduation` | 23 | `program_info.graduation` |
| `content.teaching_career` | 25 | `program_info.teaching_career` |
| `content.advantages` | 25 | `program_info.advantages` |
| `content.extra` | 67 | `program_info.extra` |
| `content.facilities` | 3 | `program_info.facilities` |
| `content.freshman_kit` | 129 | `program_info.freshman_kit` |
| `program.academic_degree` | 25 | `program_info.academic_degree` |
| `content.goals` | 62 | `program_info.goals` |
| `content.org_about` | 127 | `organisation.notes` — текст один на вуз, хранится один раз |
| `content.mb_ref` | 455 | **не переносим** — не помечен |
| `content.mb_variant` | 126 | **не переносим** — служебный ключ сопоставления МБ |
| `content.portfolio` | 1 | **не переносим** — не помечен |
| `content.salary` | 2 | **не переносим** — не помечен |
| `content.needs_questions` | 2 | **не переносим** — не помечен |

### Служебные

| ID | Куда |
|---|---|
| `service.batch`, `service.review_status` | **не переносим** — служебные колонки заполнения |

## Лист «Курсы и ДПО (новая шапка)»

### Курс

| ID | Запол. | Куда | Комментарий |
|---|---|---|---|
| `product.id` | 1197 | **не переносим** | КРС-NNNN, суррогатный ключ в БД |
| `product.name` | 1197 | `courses.name` | ключ склейки (правило 4) |
| `product.holder` | 330 | `courses.organization_id` | пусто → NULL (правило 8) |
| `product.kind` | 251 | `courses.course_kind_id` | правило 7 |
| `product.direction` | 977 | `courses.direction` | |
| `product.document` | 774 | `courses.document` | |
| `product.material` | 283 | `courses.product_presentation` | правило 9 |
| `product.material.curriculum` | 888 | `courses.curriculum` | правило 9, бывает несколько файлов в ячейке |

### Вариант `default` и его цены

Строка листа даёт вариант `course_offers` с `tariff = 'default'`, если заполнена любая из колонок `product.price`, `product.price_installment`, `product.price_lump_sum`. Если тарифных вариантов (`offer.basic|optima|premium`) у строки нет, вариант `default` создаётся и тогда, когда заполнены только `product.duration`, `product.hours` или `product.format`.

| ID | Запол. | Куда |
|---|---|---|
| `product.format` | 934 | `course_offers.study_format_id` (таблица форм ниже). Значение также служит формой тарифных вариантов этой строки |
| `product.duration` | 1138 | `course_offers.duration`. Значение также служит сроком тарифных вариантов этой строки |
| `product.hours` | 1073 | `course_offers.hours` |
| `product.price` | 1128 | `course_prices` (`kind = full`), правило 2 |
| `product.price_installment` | 174 | `course_prices` (`installment`) |
| `product.price_lump_sum` | 169 | `course_prices` (`lump_sum`) |
| `product.tariff` | 6 | `course_offers` → notes варианта `default` (design.md Open Questions 10) |
| `product.currency` | 1012 | **не переносим** — валюту удаляем (решение пользователя) |
| `product.price_student` | 3 | **не переносим** — цена для студентов удалена |
| `product.price_upcoming` | 1 | **не переносим** — будущая цена удалена |

### Тарифы `basic`, `optima`, `premium`

Для каждого `<t>` из `basic`, `optima`, `premium`: если заполнены `offer.<t>.price_base` или `offer.<t>.hours`, создаётся `course_offers` с `tariff = '<t>'`. Форма и срок берутся из `product.format` и `product.duration` той же строки.

| ID | Куда |
|---|---|
| `offer.<t>.price_base` | `course_prices` (`full`) |
| `offer.<t>.hours` | `course_offers.hours` |
| `offer.<t>.price_new_client`, `.price_mti_alumni`, `.price_mti_student`, `.price_vo_spo_dpo` | **не переносим** — цены по категориям клиента удалены |

### В `courses.notes`

Список колонок — из решения пользователя. Порядок строк в notes — порядок колонок листа.

| ID | Запол. | Что это |
|---|---|---|
| `product.installment_max_term` | 174 | макс. срок рассрочки |
| `product.hours_theory` | 7 | часы теории |
| `product.hours_practice` | 7 | часы практики |
| `product.enrollment_date` | 68 | дата зачисления |
| `product.access_term` | 4 | срок доступа |
| `product.lessons_count` | 3 | число уроков |
| `product.price_terms` | 8 | цены по срокам |
| `product.promo` | 26 | скидки и акции |
| `product.qualification` | 26 | квалификация |
| `product.employment` | 66 | трудоустройство |
| `product.internship` | 14 | стажировки |
| `product.tutor_meetings` | 31 | встречи с тьютором |
| `product.practice_location` | 12 | площадка (стажировок и практики) |
| `product.homework_count` | 94 | число ДЗ |
| `product.diploma_projects` | 81 | дипломные проекты |
| `product.gift_courses` | 64 | курсы в подарок |
| `product.schedule` | 31 | график |
| `product.venue` | 33 | площадка |
| `product.enrollment_status` | 6 | статус набора |
| `product.group_set` | 8 | набор в группы |
| `product.material.site` | 232 | ссылка на сайт (правило 9) |
| `product.material.diploma_sample` | 157 | образец документа (правило 9) |

### Содержание (`course_info`)

| ID | Запол. | Куда |
|---|---|---|
| `product.description` | 895 | `course_info.about` (1-я часть) |
| `content.about` | 47 | `course_info.about` (2-я часть) |
| `content.accent` | 36 | `course_info.about` (3-я часть) |
| `content.advantages` | 799 | `course_info.advantages` (1-я часть) |
| `product.material.utp` | 110 | `course_info.advantages` (2-я часть). Ячейка — ссылка на документ УТП, пишется по правилу 9 |
| `content.format_details` | 241 | `course_info.study_process` |
| `content.disciplines` | 41 | `course_info.disciplines` |
| `content.audience` | 41 | `course_info.audience` |
| `content.practice` | 36 | `course_info.practice` |
| `content.teachers` | 35 | `course_info.teachers` |
| `content.result` | 5 | `course_info.goals` |
| `content.successful_students` | 5 | `course_info.alumni` |
| `content.admission_documents` | 10 | `course_info.admission_documents` |
| `content.faq` | 5 | `course_info.faq` |

### Не переносим

| ID | Причина |
|---|---|
| `product.crm_name`, `product.crm_id`, `product.crm_name_do` | CRM-названия и ID |
| `product.tech.windows`, `product.tech.macos` | техтребования |
| `product.material.brief`, `product.material.sales_brief`, `product.material.sales_presentation`, `product.material.promo`, `product.material.extra`, `product.material.groups`, `product.material.group_link` | брифы и продажные материалы |
| `content.pains` | «боли» |
| `content.sales_argument` | аргумент для продажи |
| `content.alt_script` | скрипт альтернативы (вариант А) |
| `product.college_specialty`, `product.college_qualification`, `product.alt_priority` | связь со специальностью колледжа (вариант А) |
| `product.curator_support` (3), `product.sales_conditions` (1), `product.grades` (1) | нет в списке notes пользователя, единичные строки |
| `service.batch`, `service.review_status` | служебные колонки |

## Формы обучения курсов: `product.format` → `study_formats.code`

Все 19 строк источника с числом строк. Решение исполнителя, design.md Open Questions 2.

| Строка источника | Строк | code |
|---|---|---|
| `ДО: самостоятельное изучение` | 420 | `course_do_self` |
| `ДО: Самостоятельное изучение` | 15 | `course_do_self` |
| `Формат обучения ДО:\nСамостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы. Возможно взаимодействие обучающихся.` | 195 | `course_do_self` |
| `Самостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы. Возможно взаимодействие обучающихся.` | 30 | `course_do_self` |
| `Самостоятельное изучение видеолекций, выполнение практических упражнений, тестирование после каждой темы` | 15 | `course_do_self` |
| `ДО` | 177 | `course_do` |
| `онлайн` | 25 | `course_online` |
| `Онлайн` | 1 | `course_online` |
| `Онлайн-обучение` | 2 | `course_online` |
| `Онлайн-обучение в записи` | 3 | `course_online_recorded` |
| `Live-формат\nПрямые трансляции\nс сохранением на 30 дней после публикации урока` | 6 | `course_online_live`, подробности → notes варианта |
| `Онлайн + 3 очных модуля` | 9 | `course_online_3_modules` |
| `очно` | 23 | `course_offline` |
| `Очно` | 2 | `course_offline` |
| `Заочная` | 2 | `course_correspondence` |
| `Неакадемический товар, онлайн` | 3 | `course_non_academic_online` |
| `Семейная с прикреплением` | 2 | `course_family_attached` |
| `Семейная без прикрепления` | 2 | `course_family_unattached` |
| `Семейная с прикреплением/ Семейная без прикрепления/ Самообразование` | 2 | три варианта: `course_family_attached`, `course_family_unattached`, `course_self_education` |

Описательный текст формы, если он длиннее названия формы, дописывается в `course_offers.notes`.

## Лист «МБ квалификация» (книга `1FxBtRN2BJZ9ZJI9Z2o9rstFtM2mAxs6XcZejdZ-1gnQ`) → `qualification_project`

| Колонка листа | Куда |
|---|---|
| Факультет | `faculty` |
| Название | `name` |
| Речевой модуль (вход) | `intro_speech` |
| Стоимость | `price` (правило 2) |
| Варианты оплаты | `payment_options` |
| Срок обучения | `duration` |
| Презентация | `presentation` (правило 9) |
| Учебный план | `curriculum` (правило 9) |
| Бриф | `brief` (правило 9) |
| Демо-доступ | **не переносим** — логины и пароли (без секретов) |

Значения справочников (`program_levels`, `study_formats`, `admission_bases`, `course_kinds`) — `design.md` D4. Источник расшифровок форм — лист «Рабочие сокращения».
