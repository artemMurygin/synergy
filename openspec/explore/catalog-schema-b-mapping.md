# Маппинг колонок сводной таблицы на схему B

Материал для будущего change: куда уходит каждая колонка листов «Программы (новая шапка)», «Курсы и ДПО (новая шапка)», «Справочники (новая шапка)» таблицы `1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q`. Схема B — доска Miro (organizations, programs, program_offers, program_special_prices, program_exams, program_addons, products, product_tariffs, reference_entries, materials, content_sections, field_origins).

Подпись записана в строку 1 каждого листа над шапкой (строка-подпись `entityRow`; шапка — строки 2–5, ID полей — строка 5, данные — с 6-й). Цвет: жёлтый — основные сущности (organizations, programs, products, reference_entries), голубой — цены и условия (program_offers, program_special_prices, program_exams, program_addons, product_tariffs), зелёный — materials и content_sections, серый — не переносим.

Формат подписи: `таблица.поле`, в скобках — дискриминатор строки дочерней таблицы (форма и база, категория, тариф, раздел, вид материала). `products.details.<key>` — ключ в `products.details jsonb`.

## Сводка

| Таблица | Колонок |
|---|---|
| programs | 16 |
| не переносим | 6 |
| organizations | 3 |
| program_addons | 6 |
| program_offers | 135 |
| program_special_prices | 8 |
| program_exams | 6 |
| materials | 17 |
| content_sections | 36 |
| products | 40 |
| product_tariffs | 25 |
| reference_entries | 11 |

## Чего нет на доске (дорисовать)

### Новые колонки

- `product_tariffs.hours`
- `product_tariffs.price_mti_alumni`
- `product_tariffs.price_mti_student`
- `product_tariffs.price_new_client`
- `product_tariffs.price_student`
- `product_tariffs.price_upcoming`
- `product_tariffs.price_vo_spo_dpo`
- `products.review_status`
- `program_offers.duration_with_po_months`
- `program_offers.job_guarantee_note`
- `program_offers.price_job_guarantee_next_years`
- `programs.admission_note`
- `programs.direction`
- `programs.external_id`
- `programs.format_note`
- `programs.prof_spo`
- `reference_entries.description`
- `reference_entries.details.places`
- `reference_entries.details.teachers`
- `reference_entries.review_status`

### Новые ключи `products.details`

`access_term`, `alt_priority`, `college_qualification`, `college_specialty`, `crm_name`, `crm_name_do`, `curator_support`, `diploma_projects`, `employment`, `enrollment_status`, `gift_courses`, `grades`, `group_set`, `homework_count`, `hours_practice`, `hours_theory`, `installment_max_term`, `internship`, `lessons_count`, `practice_location`, `price_terms`, `promo`, `qualification`, `sales_conditions`, `schedule`, `tech_macos`, `tech_windows`, `tutor_meetings`, `venue`

### Новые значения `materials.kind`

`site`, `diploma_sample`, `promo`, `brief`, `utp`, `sales_brief`, `extra`, `groups`, `group_link`
 (на доске: mb, up, pp, presentation, reviews; `curriculum` → up, `sales_presentation` → presentation)

## Решения

- Цены курсов `product.price`, `price_installment`, `price_lump_sum`, `currency` → `product_tariffs` с `tariff=default`; если в строке заполнен `product.tariff` (Базовый/Оптимальный/Расширенный), строка тарифа получает basic/optima/premium.
- `offer.basic|optima|premium.price_base` → `product_tariffs.price` своего тарифа; цены по категориям клиента (`price_new_client`, `price_mti_alumni`, `price_mti_student`, `price_vo_spo_dpo`) и `hours` — новые колонки `product_tariffs`.
- `product.price_student` (студенты Университета «Синергия») → новая `product_tariffs.price_student` (default), отдельно от `price_mti_student`; `product.price_upcoming` (цена с будущей даты) → новая `product_tariffs.price_upcoming` (default); `product.price_terms` (разбивка цены по срокам, текст) и `product.promo` → `products.details`.
- `offer.<форма>.available` без базы — сводный флаг формы, при импорте выводится из строк по базам.
- `*_job_guarantee`: на доске одно `price_job_guarantee` — это цена 1-го года; для следующих лет — новая `price_job_guarantee_next_years`. `duration_with_po` → новая `duration_with_po_months`.
- `offer.hybrid.vo.price` — цены по семестрам текстом → `program_offers.note` (гибрид, после ВО). `offer.tf.*` — form=tf, base не задана.
- `exam.*.all` — вид не указан, по умолчанию «обязательный»; `exam.any.all` — base=any. `exam.audition` → kind «творческий».
- `org.name`, `product.holder`, `ref.holder` → `organizations.name` через `org_id`. Для держателя-подразделения или продукта (ТФ) нужна строка organizations или решение эксперта.
- `content.org_about` одинаков по вузу: при импорте разумно хранить один раз с owner_id = organizations.id.
- `ref.places`, `ref.teachers` (лист конкурентов) → `reference_entries.details` — у reference_entries на доске нет details, нужна колонка jsonb.
- `service.review_status` → `review_status` своей таблицы (у programs он на доске есть, у products и reference_entries — новая колонка).

## Не переносим

- `program.seq_no` — порядковый номер строки листа.
- `service.batch` (на всех трёх листах) — служебная колонка пачки, происхождение хранит `field_origins`.
- `content.mb_ref` — служебная пометка, где в МБ нашлось описание (происхождение).
- `content.mb_variant` — ключ сопоставления МБ↔форма при извлечении.

## Программы (новая шапка)

| Лист | Колонка | ID поля | Название | таблица.поле | Примечание |
|---|---|---|---|---|---|
| Программы (новая шапка) | A | `program.id` | ID программы | programs.id |  |
| Программы (новая шапка) | B | `program.seq_no` | № (порядковый) | не переносим | порядковый номер строки листа, в БД не нужен (порядок задаёт id) |
| Программы (новая шапка) | C | `org.name` | Вуз | organizations.name | через programs.org_id |
| Программы (новая шапка) | D | `program.level` | Уровень | programs.level |  |
| Программы (новая шапка) | E | `program.state_support` | Господдержка | programs.state_support |  |
| Программы (новая шапка) | F | `program.specialty` | Специальность (СПО) | programs.specialty |  |
| Программы (новая шапка) | G | `program.direction` | Направление (ВО) | programs.direction | направление ВО (название); specialty — для СПО |
| Программы (новая шапка) | H | `program.profile` | Профиль | programs.profile |  |
| Программы (новая шапка) | I | `program.faculty` | Факультет | programs.faculty |  |
| Программы (новая шапка) | J | `program.prof_spo` | Проф. СПО | programs.prof_spo | признак «+» Проф. СПО |
| Программы (новая шапка) | K | `program.direction_code` | Код направления | programs.direction_code |  |
| Программы (новая шапка) | L | `program.qualification` | Квалификация в дипломе | programs.qualification |  |
| Программы (новая шапка) | M | `program.addon.alternative` | Альтернатива | program_addons.name (альтернатива) |  |
| Программы (новая шапка) | N | `program.addon.qualification_project` | Проект «Квалификация» | program_addons.name (проект «Квалификация») |  |
| Программы (новая шапка) | O | `program.addon.po` | ПО (доп. профессия) | program_addons.name (ПО) |  |
| Программы (новая шапка) | P | `program.accreditation_note` | Примечание об аккредитации | programs.accreditation_note |  |
| Программы (новая шапка) | Q | `program.addon.qualification_project.price` | Проект «Квалификация»: стоимость | program_addons.price (проект «Квалификация») |  |
| Программы (новая шапка) | R | `program.addon.qualification_project.duration` | Проект «Квалификация»: срок | program_addons.duration_months (проект «Квалификация») | срок в каноне → месяцы |
| Программы (новая шапка) | S | `program.admission_note` | Условие поступления | programs.admission_note | условие поступления текстом |
| Программы (новая шапка) | T | `program.addon.dpo` | ДПО МТИ + ускорители | program_addons.name (ДПО) | ссылка из ячейки — в materials по аддону не выносим, остаётся в name/примечании |
| Программы (новая шапка) | U | `program.format_note` | Примечание о формате | programs.format_note | пояснение к формату обучения |
| Программы (новая шапка) | V | `program.external_id` | Внешний ID продукта | programs.external_id | внешний ID продукта ТФ |
| Программы (новая шапка) | W | `offer.pko.available` | Есть форма (Да / -) | program_offers.available (ПКО, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | X | `offer.pko.grade9.available` | Есть (Да / -) | program_offers.available (ПКО, после 9 кл.) |  |
| Программы (новая шапка) | Y | `offer.pko.grade9.price_first_year` | Цена 1-го года (с учебниками) | program_offers.price_first_year (ПКО, после 9 кл.) |  |
| Программы (новая шапка) | Z | `offer.pko.grade9.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО, после 9 кл.) |  |
| Программы (новая шапка) | AA | `offer.pko.grade9.duration` | Срок | program_offers.duration_months (ПКО, после 9 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | AB | `offer.pko.grade9.price_first_year_job_guarantee` | Цена 1-го года · гарантия трудоустройства (с учебниками) | program_offers.price_job_guarantee (ПКО, после 9 кл.) | на доске одно поле price_job_guarantee — это цена 1-го года |
| Программы (новая шапка) | AC | `offer.pko.grade9.price_next_years_job_guarantee` | Цена след. лет · гарантия трудоустройства | program_offers.price_job_guarantee_next_years (ПКО, после 9 кл.) |  |
| Программы (новая шапка) | AD | `offer.pko.grade11.available` | Есть (Да / -) | program_offers.available (ПКО, после 11 кл.) |  |
| Программы (новая шапка) | AE | `offer.pko.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПКО, после 11 кл.) |  |
| Программы (новая шапка) | AF | `offer.pko.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО, после 11 кл.) |  |
| Программы (новая шапка) | AG | `offer.pko.grade11.duration` | Срок | program_offers.duration_months (ПКО, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | AH | `offer.pko.grade11.price_first_year_job_guarantee` | Цена 1-го года · гарантия трудоустройства | program_offers.price_job_guarantee (ПКО, после 11 кл.) | на доске одно поле price_job_guarantee — это цена 1-го года |
| Программы (новая шапка) | AI | `offer.pko.grade11.price_next_years_job_guarantee` | Цена след. лет · гарантия трудоустройства | program_offers.price_job_guarantee_next_years (ПКО, после 11 кл.) |  |
| Программы (новая шапка) | AJ | `offer.pko.vo.available` | Есть (Да / -) | program_offers.available (ПКО, после ВО) |  |
| Программы (новая шапка) | AK | `offer.pko.vo.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПКО, после ВО) |  |
| Программы (новая шапка) | AL | `offer.pko.vo.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО, после ВО) |  |
| Программы (новая шапка) | AM | `offer.pko.vo.duration` | Срок | program_offers.duration_months (ПКО, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | AN | `offer.pko.vo.price_first_year_job_guarantee` | Цена 1-го года · гарантия трудоустройства | program_offers.price_job_guarantee (ПКО, после ВО) | на доске одно поле price_job_guarantee — это цена 1-го года |
| Программы (новая шапка) | AO | `offer.pko.vo.price_next_years_job_guarantee` | Цена след. лет · гарантия трудоустройства | program_offers.price_job_guarantee_next_years (ПКО, после ВО) |  |
| Программы (новая шапка) | AP | `offer.pko.grade9.note` | Примечание к цене | program_offers.note (ПКО, после 9 кл.) |  |
| Программы (новая шапка) | AQ | `offer.pko.grade11.note` | Примечание к цене | program_offers.note (ПКО, после 11 кл.) |  |
| Программы (новая шапка) | AR | `offer.pko.vo.note` | Примечание к цене | program_offers.note (ПКО, после ВО) |  |
| Программы (новая шапка) | AS | `offer.pko_online.available` | Есть форма (Да / -) | program_offers.available (ПКО онлайн, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | AT | `offer.pko_online.grade9.available` | Есть (Да / -) | program_offers.available (ПКО онлайн, после 9 кл.) |  |
| Программы (новая шапка) | AU | `offer.pko_online.grade9.price_first_year` | Цена 1-го года (с учебниками) | program_offers.price_first_year (ПКО онлайн, после 9 кл.) |  |
| Программы (новая шапка) | AV | `offer.pko_online.grade9.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО онлайн, после 9 кл.) |  |
| Программы (новая шапка) | AW | `offer.pko_online.grade9.duration` | Срок | program_offers.duration_months (ПКО онлайн, после 9 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | AX | `offer.pko_online.grade11.available` | Есть (Да / -) | program_offers.available (ПКО онлайн, после 11 кл.) |  |
| Программы (новая шапка) | AY | `offer.pko_online.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПКО онлайн, после 11 кл.) |  |
| Программы (новая шапка) | AZ | `offer.pko_online.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО онлайн, после 11 кл.) |  |
| Программы (новая шапка) | BA | `offer.pko_online.grade11.duration` | Срок | program_offers.duration_months (ПКО онлайн, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | BB | `offer.pko_online.vo.available` | Есть (Да / -) | program_offers.available (ПКО онлайн, после ВО) |  |
| Программы (новая шапка) | BC | `offer.pko_online.vo.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПКО онлайн, после ВО) |  |
| Программы (новая шапка) | BD | `offer.pko_online.vo.price_next_years` | Цена след. лет | program_offers.price_next_years (ПКО онлайн, после ВО) |  |
| Программы (новая шапка) | BE | `offer.pko_online.vo.duration` | Срок | program_offers.duration_months (ПКО онлайн, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | BF | `offer.pko_online.grade9.note` | Примечание к цене | program_offers.note (ПКО онлайн, после 9 кл.) |  |
| Программы (новая шапка) | BG | `offer.pko_online.grade11.note` | Примечание к цене | program_offers.note (ПКО онлайн, после 11 кл.) |  |
| Программы (новая шапка) | BH | `price.alumni_us.first_year` | Цена 1-го года | program_special_prices.price_first_year (выпускники УС) | category=alumni_us |
| Программы (новая шапка) | BI | `price.alumni_us.next_years` | Цена след. лет | program_special_prices.price_next_years (выпускники УС) | category=alumni_us |
| Программы (новая шапка) | BJ | `price.alumni_us_pvo.first_year` | Цена 1-го года | program_special_prices.price_first_year (выпускники УС, ПВО) | category=alumni_us_pvo |
| Программы (новая шапка) | BK | `price.alumni_us_pvo.next_years` | Цена след. лет | program_special_prices.price_next_years (выпускники УС, ПВО) | category=alumni_us_pvo |
| Программы (новая шапка) | BL | `offer.pvo_mixed.available` | Есть форма (Да / -) | program_offers.available (ПВО очно-заочная, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | BM | `offer.pvo_mixed.grade9.available` | Есть (Да / -) | program_offers.available (ПВО очно-заочная, после 9 кл.) |  |
| Программы (новая шапка) | BN | `offer.pvo_mixed.grade9.duration` | Срок | program_offers.duration_months (ПВО очно-заочная, после 9 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | BO | `offer.pvo_mixed.grade9.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВО очно-заочная, после 9 кл.) |  |
| Программы (новая шапка) | BP | `offer.pvo_mixed.grade9.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВО очно-заочная, после 9 кл.) |  |
| Программы (новая шапка) | BQ | `offer.pvo_mixed.grade11.available` | Есть (Да / -) | program_offers.available (ПВО очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | BR | `offer.pvo_mixed.grade11.duration` | Срок | program_offers.duration_months (ПВО очно-заочная, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | BS | `offer.pvo_mixed.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВО очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | BT | `offer.pvo_mixed.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВО очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | BU | `offer.pvo_mixed.spo.available` | Есть (Да / -) | program_offers.available (ПВО очно-заочная, после СПО) |  |
| Программы (новая шапка) | BV | `offer.pvo_mixed.spo.duration` | Срок | program_offers.duration_months (ПВО очно-заочная, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | BW | `offer.pvo_mixed.spo.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВО очно-заочная, после СПО) |  |
| Программы (новая шапка) | BX | `offer.pvo_mixed.spo.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВО очно-заочная, после СПО) |  |
| Программы (новая шапка) | BY | `offer.pvo_mixed.grade11.note` | Примечание к цене | program_offers.note (ПВО очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | BZ | `offer.pvo_mixed.vo.available` | Есть (Да / -) | program_offers.available (ПВО очно-заочная, после ВО) |  |
| Программы (новая шапка) | CA | `offer.pvo_mixed.vo.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВО очно-заочная, после ВО) |  |
| Программы (новая шапка) | CB | `offer.pvo_mixed.vo.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВО очно-заочная, после ВО) |  |
| Программы (новая шапка) | CC | `offer.pvo_mixed.vo.duration` | Срок | program_offers.duration_months (ПВО очно-заочная, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | CD | `offer.pvo_mixed.grade11.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (ПВО очно-заочная, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | CE | `offer.pvo_mixed.spo.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (ПВО очно-заочная, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | CF | `offer.pvo_full.available` | Есть форма (Да / -) | program_offers.available (ПВО очная, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | CG | `offer.pvo_full.grade11.available` | Есть (Да / -) | program_offers.available (ПВО очная, после 11 кл.) |  |
| Программы (новая шапка) | CH | `offer.pvo_full.grade11.duration` | Срок | program_offers.duration_months (ПВО очная, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | CI | `offer.pvo_full.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВО очная, после 11 кл.) |  |
| Программы (новая шапка) | CJ | `offer.pvo_full.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВО очная, после 11 кл.) |  |
| Программы (новая шапка) | CK | `offer.pvo_full.grade11.price_first_year_job_guarantee` | Цена 1-го года · гарантия трудоустройства | program_offers.price_job_guarantee (ПВО очная, после 11 кл.) | на доске одно поле price_job_guarantee — это цена 1-го года |
| Программы (новая шапка) | CL | `offer.pvo_full.grade11.price_next_years_job_guarantee` | Цена след. лет · гарантия трудоустройства | program_offers.price_job_guarantee_next_years (ПВО очная, после 11 кл.) |  |
| Программы (новая шапка) | CM | `offer.pvo_full.grade11.note` | Примечание к цене | program_offers.note (ПВО очная, после 11 кл.) |  |
| Программы (новая шапка) | CN | `offer.pvd_full.available` | Есть форма (Да / -) | program_offers.available (ПВД очная, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | CO | `offer.pvd_full.grade11.available` | Есть (Да / -) | program_offers.available (ПВД очная, после 11 кл.) |  |
| Программы (новая шапка) | CP | `offer.pvd_full.grade11.duration` | Срок | program_offers.duration_months (ПВД очная, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | CQ | `offer.pvd_full.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВД очная, после 11 кл.) |  |
| Программы (новая шапка) | CR | `offer.pvd_full.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВД очная, после 11 кл.) |  |
| Программы (новая шапка) | CS | `offer.pvd_full.grade11.price_first_year_job_guarantee` | Цена 1-го года · гарантия трудоустройства | program_offers.price_job_guarantee (ПВД очная, после 11 кл.) | на доске одно поле price_job_guarantee — это цена 1-го года |
| Программы (новая шапка) | CT | `offer.pvd_full.grade11.price_next_years_job_guarantee` | Цена след. лет · гарантия трудоустройства | program_offers.price_job_guarantee_next_years (ПВД очная, после 11 кл.) |  |
| Программы (новая шапка) | CU | `offer.pvd_full.grade11.note` | Примечание к цене | program_offers.note (ПВД очная, после 11 кл.) |  |
| Программы (новая шапка) | CV | `offer.distance.available` | Есть форма (Да / -) | program_offers.available (дистант, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | CW | `offer.distance.grade9.available` | Есть (Да / -) | program_offers.available (дистант, после 9 кл.) |  |
| Программы (новая шапка) | CX | `offer.distance.grade9.duration` | Срок | program_offers.duration_months (дистант, после 9 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | CY | `offer.distance.grade9.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант, после 9 кл.) |  |
| Программы (новая шапка) | CZ | `offer.distance.grade9.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант, после 9 кл.) |  |
| Программы (новая шапка) | DA | `offer.distance.grade11.available` | Есть (Да / -) | program_offers.available (дистант, после 11 кл.) |  |
| Программы (новая шапка) | DB | `offer.distance.grade11.duration` | Срок | program_offers.duration_months (дистант, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | DC | `offer.distance.grade11.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | DD | `offer.distance.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант, после 11 кл.) |  |
| Программы (новая шапка) | DE | `offer.distance.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант, после 11 кл.) |  |
| Программы (новая шапка) | DF | `offer.distance.spo.available` | Есть (Да / -) | program_offers.available (дистант, после СПО) |  |
| Программы (новая шапка) | DG | `offer.distance.spo.duration` | Срок | program_offers.duration_months (дистант, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | DH | `offer.distance.spo.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | DI | `offer.distance.spo.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант, после СПО) |  |
| Программы (новая шапка) | DJ | `offer.distance.spo.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант, после СПО) |  |
| Программы (новая шапка) | DK | `offer.distance.vo.available` | Есть (Да / -) | program_offers.available (дистант, после ВО) |  |
| Программы (новая шапка) | DL | `offer.distance.vo.duration` | Срок | program_offers.duration_months (дистант, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | DM | `offer.distance.vo.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | DN | `offer.distance.vo.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант, после ВО) |  |
| Программы (новая шапка) | DO | `offer.distance.vo.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант, после ВО) |  |
| Программы (новая шапка) | DP | `offer.distance.grade9.note` | Примечание к цене | program_offers.note (дистант, после 9 кл.) |  |
| Программы (новая шапка) | DQ | `offer.distance.grade11.note` | Примечание к цене | program_offers.note (дистант, после 11 кл.) |  |
| Программы (новая шапка) | DR | `offer.distance.job_guarantee_surcharge` | Гарантия трудоустройства (доплата) | program_offers.job_guarantee_note (дистант, все базы) | условие доплаты за трудоустройство текстом; копируется во все строки формы |
| Программы (новая шапка) | DS | `offer.distance.spo.note` | Примечание к цене | program_offers.note (дистант, после СПО) |  |
| Программы (новая шапка) | DT | `offer.distance.vo.note` | Примечание к цене | program_offers.note (дистант, после ВО) |  |
| Программы (новая шапка) | DU | `offer.distance_tutor.available` | Есть форма (Да / -) | program_offers.available (дистант с преподавателем, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | DV | `offer.distance_tutor.grade9.available` | Есть (Да / -) | program_offers.available (дистант с преподавателем, после 9 кл.) |  |
| Программы (новая шапка) | DW | `offer.distance_tutor.grade9.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант с преподавателем, после 9 кл.) |  |
| Программы (новая шапка) | DX | `offer.distance_tutor.grade9.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант с преподавателем, после 9 кл.) |  |
| Программы (новая шапка) | DY | `offer.distance_tutor.grade9.duration` | Срок | program_offers.duration_months (дистант с преподавателем, после 9 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | DZ | `offer.distance_tutor.grade11.available` | Есть (Да / -) | program_offers.available (дистант с преподавателем, после 11 кл.) |  |
| Программы (новая шапка) | EA | `offer.distance_tutor.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант с преподавателем, после 11 кл.) |  |
| Программы (новая шапка) | EB | `offer.distance_tutor.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант с преподавателем, после 11 кл.) |  |
| Программы (новая шапка) | EC | `offer.distance_tutor.grade11.duration` | Срок | program_offers.duration_months (дистант с преподавателем, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | ED | `offer.distance_tutor.grade11.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант с преподавателем, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | EE | `offer.distance_tutor.spo.available` | Есть (Да / -) | program_offers.available (дистант с преподавателем, после СПО) |  |
| Программы (новая шапка) | EF | `offer.distance_tutor.spo.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант с преподавателем, после СПО) |  |
| Программы (новая шапка) | EG | `offer.distance_tutor.spo.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант с преподавателем, после СПО) |  |
| Программы (новая шапка) | EH | `offer.distance_tutor.spo.duration` | Срок | program_offers.duration_months (дистант с преподавателем, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | EI | `offer.distance_tutor.spo.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант с преподавателем, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | EJ | `offer.distance_tutor.grade9.note` | Примечание к цене | program_offers.note (дистант с преподавателем, после 9 кл.) |  |
| Программы (новая шапка) | EK | `offer.distance_tutor.grade11.note` | Примечание к цене | program_offers.note (дистант с преподавателем, после 11 кл.) |  |
| Программы (новая шапка) | EL | `offer.distance_tutor.spo.note` | Примечание к цене | program_offers.note (дистант с преподавателем, после СПО) |  |
| Программы (новая шапка) | EM | `offer.distance_tutor.vo.available` | Есть (Да / -) | program_offers.available (дистант с преподавателем, после ВО) |  |
| Программы (новая шапка) | EN | `offer.distance_tutor.vo.price_first_year` | Цена 1-го года | program_offers.price_first_year (дистант с преподавателем, после ВО) |  |
| Программы (новая шапка) | EO | `offer.distance_tutor.vo.price_next_years` | Цена след. лет | program_offers.price_next_years (дистант с преподавателем, после ВО) |  |
| Программы (новая шапка) | EP | `offer.distance_tutor.vo.duration` | Срок | program_offers.duration_months (дистант с преподавателем, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | EQ | `offer.distance_tutor.vo.duration_with_po` | Срок с ПО | program_offers.duration_with_po_months (дистант с преподавателем, после ВО) | срок в каноне → месяцы |
| Программы (новая шапка) | ER | `exam.any.all` | Экзамены | program_exams.subjects (любая база, все) | kind не указан в листе — обязательный по умолчанию; base=any для «любая база» |
| Программы (новая шапка) | ES | `exam.grade11.required` | Обязательные | program_exams.subjects (после 11 кл., обязательный) |  |
| Программы (новая шапка) | ET | `exam.grade11.choice` | На выбор один предмет | program_exams.subjects (после 11 кл., по выбору) |  |
| Программы (новая шапка) | EU | `exam.spo.all` | Экзамены | program_exams.subjects (после СПО, все) | kind не указан в листе — обязательный по умолчанию; base=any для «любая база» |
| Программы (новая шапка) | EV | `exam.vo.all` | Экзамены | program_exams.subjects (после ВО, все) | kind не указан в листе — обязательный по умолчанию; base=any для «любая база» |
| Программы (новая шапка) | EW | `exam.audition` | Прослушивание | program_exams.subjects (творческий) | kind=творческий, base не задана; текст формата испытания |
| Программы (новая шапка) | EX | `program.material.mb` | МБ | materials.url (МБ) | kind=mb, owner_id=programs.id |
| Программы (новая шапка) | EY | `program.material.up` | УП | materials.url (УП) | kind=up, owner_id=programs.id |
| Программы (новая шапка) | EZ | `program.material.pp` | ПП | materials.url (ПП) | kind=pp, owner_id=programs.id |
| Программы (новая шапка) | FA | `program.material.presentation` | Презентация клиенту | materials.url (презентация) | kind=presentation, owner_id=programs.id |
| Программы (новая шапка) | FB | `program.material.reviews` | Отзывы / видео | materials.url (отзывы) | kind=reviews, owner_id=programs.id |
| Программы (новая шапка) | FC | `content.mb_ref` | Строка МБ | не переносим | служебная пометка, где в МБ нашлось описание; происхождение хранит field_origins |
| Программы (новая шапка) | FD | `content.about` | О программе | content_sections.body (о программе) | section=about, owner_id=programs.id |
| Программы (новая шапка) | FE | `content.teachers` | Преподаватели | content_sections.body (преподаватели) | section=teachers, owner_id=programs.id |
| Программы (новая шапка) | FF | `content.disciplines` | Дисциплины | content_sections.body (дисциплины) | section=disciplines, owner_id=programs.id |
| Программы (новая шапка) | FG | `content.practice` | Практика | content_sections.body (практика) | section=practice, owner_id=programs.id |
| Программы (новая шапка) | FH | `content.careers` | Кем можно стать | content_sections.body (кем можно стать) | section=careers, owner_id=programs.id |
| Программы (новая шапка) | FI | `content.alumni` | Успешные студенты | content_sections.body (успешные студенты) | section=alumni, owner_id=programs.id |
| Программы (новая шапка) | FJ | `content.study_process` | Как проходит обучение | content_sections.body (как проходит обучение) | section=study_process, owner_id=programs.id |
| Программы (новая шапка) | FK | `content.graduation` | Документы и защита | content_sections.body (документы и защита) | section=graduation, owner_id=programs.id |
| Программы (новая шапка) | FL | `content.teaching_career` | Преподавательская карьера | content_sections.body (преподавательская карьера) | section=teaching_career, owner_id=programs.id |
| Программы (новая шапка) | FM | `content.advantages` | Преимущества направления | content_sections.body (преимущества направления) | section=advantages, owner_id=programs.id |
| Программы (новая шапка) | FN | `content.extra` | Доп. информация | content_sections.body (доп. информация) | section=extra, owner_id=programs.id |
| Программы (новая шапка) | FO | `content.facilities` | Материально-техническая база | content_sections.body (материально-техническая база) | section=facilities, owner_id=programs.id |
| Программы (новая шапка) | FP | `content.freshman_kit` | Комплект первокурсника | content_sections.body (комплект первокурсника) | section=freshman_kit, owner_id=programs.id |
| Программы (новая шапка) | FQ | `content.org_about` | О вузе | content_sections.body (о вузе) | section=org_about, owner_id=programs.id; одинаково по вузу — при импорте лучше один раз на organizations (owner_id=organizations.id) |
| Программы (новая шапка) | FR | `content.mb_variant` | Вариант программы (МБ) | не переносим | ключ сопоставления МБ↔форма при извлечении, в БД не нужен |
| Программы (новая шапка) | FS | `program.academic_degree` | Учёная степень | programs.academic_degree |  |
| Программы (новая шапка) | FT | `content.portfolio` | Портфолио | content_sections.body (портфолио) | section=portfolio, owner_id=programs.id |
| Программы (новая шапка) | FU | `content.goals` | Цели и задачи программы | content_sections.body (цели и задачи программы) | section=goals, owner_id=programs.id |
| Программы (новая шапка) | FV | `content.salary` | Заработная плата | content_sections.body (заработная плата) | section=salary, owner_id=programs.id |
| Программы (новая шапка) | FW | `content.needs_questions` | Вопросы для выявления потребности | content_sections.body (вопросы для выявления потребности) | section=needs_questions, owner_id=programs.id |
| Программы (новая шапка) | FX | `offer.pvd_mixed.available` | Есть форма (Да / -) | program_offers.available (ПВД очно-заочная, любая база) | сводный флаг формы: при импорте выводится из строк по базам, отдельно не хранится |
| Программы (новая шапка) | FY | `offer.pvd_mixed.grade11.available` | Есть (Да / -) | program_offers.available (ПВД очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | FZ | `offer.pvd_mixed.grade11.duration` | Срок | program_offers.duration_months (ПВД очно-заочная, после 11 кл.) | срок в каноне → месяцы |
| Программы (новая шапка) | GA | `offer.pvd_mixed.grade11.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВД очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | GB | `offer.pvd_mixed.grade11.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВД очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | GC | `offer.pvd_mixed.grade11.note` | Примечание к цене | program_offers.note (ПВД очно-заочная, после 11 кл.) |  |
| Программы (новая шапка) | GD | `offer.pvd_mixed.spo.available` | Есть (Да / -) | program_offers.available (ПВД очно-заочная, после СПО) |  |
| Программы (новая шапка) | GE | `offer.pvd_mixed.spo.duration` | Срок | program_offers.duration_months (ПВД очно-заочная, после СПО) | срок в каноне → месяцы |
| Программы (новая шапка) | GF | `offer.pvd_mixed.spo.price_first_year` | Цена 1-го года | program_offers.price_first_year (ПВД очно-заочная, после СПО) |  |
| Программы (новая шапка) | GG | `offer.pvd_mixed.spo.price_next_years` | Цена след. лет | program_offers.price_next_years (ПВД очно-заочная, после СПО) |  |
| Программы (новая шапка) | GH | `offer.pvd_mixed.spo.note` | Примечание к цене | program_offers.note (ПВД очно-заочная, после СПО) |  |
| Программы (новая шапка) | GI | `price.regions_rf.first_year` | Цена 1-го года | program_special_prices.price_first_year (регионы РФ) | category=regions_rf |
| Программы (новая шапка) | GJ | `price.regions_rf.next_years` | Цена след. лет | program_special_prices.price_next_years (регионы РФ) | category=regions_rf |
| Программы (новая шапка) | GK | `price.cis.first_year` | Цена 1-го года | program_special_prices.price_first_year (СНГ) | category=cis |
| Программы (новая шапка) | GL | `price.cis.next_years` | Цена след. лет | program_special_prices.price_next_years (СНГ) | category=cis |
| Программы (новая шапка) | GM | `offer.hybrid.vo.price` | Цена по семестрам | program_offers.note (гибрид, после ВО) | цены по семестрам текстом; числа в price_first_year не разбираем |
| Программы (новая шапка) | GN | `offer.tf.price_first_year` | Цена за год | program_offers.price_first_year (ТФ, форма и база не указаны) | form=tf, base не задана |
| Программы (новая шапка) | GO | `offer.tf.duration` | Срок | program_offers.duration_months (ТФ, форма и база не указаны) | form=tf, base не задана |
| Программы (новая шапка) | GP | `service.batch` | Пачка | не переносим | служебная колонка пачки заполнения; происхождение хранит field_origins |
| Программы (новая шапка) | GQ | `service.review_status` | Статус проверки | programs.review_status |  |

## Курсы и ДПО (новая шапка)

| Лист | Колонка | ID поля | Название | таблица.поле | Примечание |
|---|---|---|---|---|---|
| Курсы и ДПО (новая шапка) | A | `product.id` | ID продукта | products.id |  |
| Курсы и ДПО (новая шапка) | B | `product.name` | Название | products.name |  |
| Курсы и ДПО (новая шапка) | C | `product.holder` | Держатель | organizations.name | держатель через products.org_id; подразделение без своей организации — спорно |
| Курсы и ДПО (новая шапка) | D | `product.kind` | Вид программы | products.kind |  |
| Курсы и ДПО (новая шапка) | E | `product.direction` | Направление | products.direction |  |
| Курсы и ДПО (новая шапка) | F | `product.format` | Формат | products.format |  |
| Курсы и ДПО (новая шапка) | G | `product.duration` | Срок | products.duration_months | срок в каноне → месяцы |
| Курсы и ДПО (новая шапка) | H | `product.hours` | Часы | products.hours |  |
| Курсы и ДПО (новая шапка) | I | `product.price` | Стоимость | product_tariffs.price (default) | tariff=default, если в строке нет product.tariff |
| Курсы и ДПО (новая шапка) | J | `product.currency` | Валюта | product_tariffs.currency (default) |  |
| Курсы и ДПО (новая шапка) | K | `product.price_installment` | Стоимость в рассрочку | product_tariffs.price_installment (default) |  |
| Курсы и ДПО (новая шапка) | L | `product.installment_max_term` | Макс. срок рассрочки | products.details.installment_max_term | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | M | `product.price_lump_sum` | Стоимость единовременно | product_tariffs.price_lump_sum (default) |  |
| Курсы и ДПО (новая шапка) | N | `product.hours_theory` | Часы теории | products.details.hours_theory | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | O | `product.hours_practice` | Часы практики | products.details.hours_practice | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | P | `product.enrollment_date` | Дата зачисления | products.enrollment_date |  |
| Курсы и ДПО (новая шапка) | Q | `product.price_student` | Стоимость для студентов | product_tariffs.price_student (default) | цена для студентов Университета «Синергия»; не путать с price_mti_student (студенты МТИ) |
| Курсы и ДПО (новая шапка) | R | `product.access_term` | Срок доступа | products.details.access_term | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | S | `product.lessons_count` | Количество уроков | products.details.lessons_count | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | T | `product.price_terms` | Стоимость по срокам | products.details.price_terms | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | U | `product.promo` | Скидки и акции | products.details.promo | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | V | `product.price_upcoming` | Будущая стоимость | product_tariffs.price_upcoming (default) | цена с будущей даты; дата — в примечании значения |
| Курсы и ДПО (новая шапка) | W | `product.document` | Документ | products.document |  |
| Курсы и ДПО (новая шапка) | X | `product.description` | Описание | content_sections.body (описание) | section=description, owner_id=products.id |
| Курсы и ДПО (новая шапка) | Y | `product.crm_name` | Название в CRM | products.details.crm_name | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | Z | `product.crm_id` | ID товара | products.crm_id |  |
| Курсы и ДПО (новая шапка) | AA | `product.qualification` | Квалификация | products.details.qualification | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AB | `product.crm_name_do` | Название в CRM (ДО) | products.details.crm_name_do | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AC | `product.tariff` | Тариф | product_tariffs.tariff | строка листа — один тариф продукта: Базовый→basic, Оптимальный→optima, Расширенный→premium; пусто → default |
| Курсы и ДПО (новая шапка) | AD | `product.employment` | Трудоустройство | products.details.employment | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AE | `product.internship` | Стажировки | products.details.internship | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AF | `product.tutor_meetings` | Встречи с тьютором | products.details.tutor_meetings | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AG | `product.practice_location` | Адреса практики | products.details.practice_location | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AH | `product.homework_count` | Количество ДЗ | products.details.homework_count | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AI | `product.diploma_projects` | Дипломные проекты | products.details.diploma_projects | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AJ | `product.gift_courses` | Курсы в подарок | products.details.gift_courses | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AK | `product.tech.windows` | Тех. требования: Windows | products.details.tech_windows | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AL | `product.tech.macos` | Тех. требования: macOS | products.details.tech_macos | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AM | `product.curator_support` | Поддержка куратора | products.details.curator_support | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AN | `product.sales_conditions` | Условия продажи | products.details.sales_conditions | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AO | `product.grades` | Классы | products.details.grades | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AP | `product.schedule` | График обучения | products.details.schedule | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AQ | `product.venue` | Площадка обучения | products.details.venue | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AR | `product.enrollment_status` | Статус набора | products.details.enrollment_status | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AS | `product.group_set` | Набор в группы | products.details.group_set | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AT | `product.college_specialty` | Специальность колледжа | products.details.college_specialty | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AU | `product.college_qualification` | Квалификация колледжа | products.details.college_qualification | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AV | `product.alt_priority` | Приоритет альтернативы | products.details.alt_priority | редкое поле → details jsonb |
| Курсы и ДПО (новая шапка) | AW | `product.material` | Материалы | materials.url (материал) | kind по содержимому ячейки (presentation / up / extra) |
| Курсы и ДПО (новая шапка) | AX | `product.material.site` | Ссылка на сайт | materials.url (ссылка на сайт) | kind=site — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | AY | `product.material.curriculum` | Учебный план | materials.url (учебный план) | kind=up |
| Курсы и ДПО (новая шапка) | AZ | `product.material.diploma_sample` | Образец документа | materials.url (образец документа) | kind=diploma_sample — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BA | `product.material.promo` | Промо-урок | materials.url (промо-урок) | kind=promo — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BB | `product.material.brief` | Бриф продукта | materials.url (бриф продукта) | kind=brief — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BC | `product.material.utp` | Ключевые УТП | materials.url (ключевые УТП) | kind=utp — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BD | `product.material.sales_brief` | Бриф отдела продаж | materials.url (бриф отдела продаж) | kind=sales_brief — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BE | `product.material.sales_presentation` | Презентация с брифа ОП | materials.url (презентация с брифа ОП) | kind=presentation |
| Курсы и ДПО (новая шапка) | BF | `product.material.extra` | Доп. материалы | materials.url (доп. материалы) | kind=extra — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BG | `product.material.groups` | Набор групп | materials.url (набор групп) | kind=groups — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BH | `product.material.group_link` | Ссылка на группу | materials.url (ссылка на группу) | kind=group_link — нового значения нет на доске |
| Курсы и ДПО (новая шапка) | BI | `offer.basic.price_base` | Базовая стоимость | product_tariffs.price (basic) |  |
| Курсы и ДПО (новая шапка) | BJ | `offer.basic.price_new_client` | Цена: новый клиент (5%) | product_tariffs.price_new_client (basic) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BK | `offer.basic.price_mti_alumni` | Цена: выпускники МТИ (10%) | product_tariffs.price_mti_alumni (basic) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BL | `offer.basic.price_mti_student` | Цена: студенты МТИ (35%) | product_tariffs.price_mti_student (basic) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BM | `offer.basic.price_vo_spo_dpo` | Цена: оплата ВО/СПО + ДПО | product_tariffs.price_vo_spo_dpo (basic) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BN | `offer.basic.hours` | Часы | product_tariffs.hours (basic) | часы различаются по тарифу |
| Курсы и ДПО (новая шапка) | BO | `offer.optima.price_base` | Базовая стоимость | product_tariffs.price (optima) |  |
| Курсы и ДПО (новая шапка) | BP | `offer.optima.price_new_client` | Цена: новый клиент (5%) | product_tariffs.price_new_client (optima) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BQ | `offer.optima.price_mti_alumni` | Цена: выпускники МТИ (10%) | product_tariffs.price_mti_alumni (optima) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BR | `offer.optima.price_mti_student` | Цена: студенты МТИ (35%) | product_tariffs.price_mti_student (optima) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BS | `offer.optima.price_vo_spo_dpo` | Цена: оплата ВО/СПО + ДПО | product_tariffs.price_vo_spo_dpo (optima) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BT | `offer.optima.hours` | Часы | product_tariffs.hours (optima) | часы различаются по тарифу |
| Курсы и ДПО (новая шапка) | BU | `offer.premium.price_base` | Базовая стоимость | product_tariffs.price (premium) |  |
| Курсы и ДПО (новая шапка) | BV | `offer.premium.price_new_client` | Цена: новый клиент (5%) | product_tariffs.price_new_client (premium) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BW | `offer.premium.price_mti_alumni` | Цена: выпускники МТИ (10%) | product_tariffs.price_mti_alumni (premium) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BX | `offer.premium.price_mti_student` | Цена: студенты МТИ (35%) | product_tariffs.price_mti_student (premium) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BY | `offer.premium.price_vo_spo_dpo` | Цена: оплата ВО/СПО + ДПО | product_tariffs.price_vo_spo_dpo (premium) | цена тарифа для категории клиента |
| Курсы и ДПО (новая шапка) | BZ | `offer.premium.hours` | Часы | product_tariffs.hours (premium) | часы различаются по тарифу |
| Курсы и ДПО (новая шапка) | CA | `content.about` | Основное отличие | content_sections.body (основное отличие) | section=about, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CB | `content.format_details` | Формат обучения (МБ) | content_sections.body (формат обучения (МБ)) | section=format_details, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CC | `content.disciplines` | Основные модули | content_sections.body (основные модули) | section=disciplines, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CD | `content.accent` | Акцент программы | content_sections.body (акцент программы) | section=accent, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CE | `content.practice` | Практика | content_sections.body (практика) | section=practice, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CF | `content.audience` | Целевая аудитория | content_sections.body (целевая аудитория) | section=audience, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CG | `content.teachers` | Преподаватели | content_sections.body (преподаватели) | section=teachers, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CH | `content.advantages` | Преимущества | content_sections.body (преимущества) | section=advantages, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CI | `content.admission_documents` | Документы для поступления | content_sections.body (документы для поступления) | section=admission_documents, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CJ | `content.successful_students` | Успешные студенты | content_sections.body (успешные студенты) | section=successful_students, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CK | `content.pains` | Когда предлагать / боли клиента | content_sections.body (когда предлагать / боли клиента) | section=pains, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CL | `content.result` | Ключевой результат | content_sections.body (ключевой результат) | section=result, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CM | `content.sales_argument` | Аргумент для продажи | content_sections.body (аргумент для продажи) | section=sales_argument, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CN | `content.faq` | FAQ | content_sections.body (fAQ) | section=faq, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CO | `content.alt_script` | Скрипт презентации альтернативы | content_sections.body (скрипт презентации альтернативы) | section=alt_script, owner_id=products.id |
| Курсы и ДПО (новая шапка) | CP | `service.batch` | Пачка | не переносим | служебная колонка пачки заполнения; происхождение хранит field_origins |
| Курсы и ДПО (новая шапка) | CQ | `service.review_status` | Статус проверки | products.review_status | как programs.review_status |

## Справочники (новая шапка)

| Лист | Колонка | ID поля | Название | таблица.поле | Примечание |
|---|---|---|---|---|---|
| Справочники (новая шапка) | A | `ref.id` | ID записи | reference_entries.id |  |
| Справочники (новая шапка) | B | `ref.kind` | Вид справочника | reference_entries.kind |  |
| Справочники (новая шапка) | C | `ref.holder` | Организация | organizations.name | через reference_entries.org_id; держатель-продукт (ТФ и т. п.) — спорно |
| Справочники (новая шапка) | D | `ref.section` | Раздел | reference_entries.section |  |
| Справочники (новая шапка) | E | `ref.name` | Название | reference_entries.name |  |
| Справочники (новая шапка) | F | `ref.value` | Значение | reference_entries.value |  |
| Справочники (новая шапка) | G | `ref.conditions` | Условия | reference_entries.conditions |  |
| Справочники (новая шапка) | H | `ref.description` | Описание | reference_entries.description | описание/комментарий целиком |
| Справочники (новая шапка) | I | `ref.link` | Ссылка | reference_entries.link |  |
| Справочники (новая шапка) | J | `ref.script.after_registration` | Скрипт фоллоу-апа: после регистрации | content_sections.body (скрипт фоллоу-апа: после регистрации) | section=script_after_registration, owner_id=reference_entries.id |
| Справочники (новая шапка) | K | `ref.script.no_answer` | Скрипт фоллоу-апа: при недозвоне | content_sections.body (скрипт фоллоу-апа: при недозвоне) | section=script_no_answer, owner_id=reference_entries.id |
| Справочники (новая шапка) | L | `ref.places` | Число мест | reference_entries.details.places | редкое поле листа конкурентов; на доске нет details у reference_entries — нужна колонка details jsonb |
| Справочники (новая шапка) | M | `ref.teachers` | Преподаватели (мастера) | reference_entries.details.teachers | редкое поле листа конкурентов; на доске нет details у reference_entries — нужна колонка details jsonb |
| Справочники (новая шапка) | N | `service.batch` | Пачка | не переносим | служебная колонка пачки заполнения; происхождение хранит field_origins |
| Справочники (новая шапка) | O | `service.review_status` | Статус проверки | reference_entries.review_status | как programs.review_status |
