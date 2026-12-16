import { CHANGE_TAGS } from '../../domain/change-tag';

/**
 * Справочник представлений `sm_*` для инструмента `site_monitor_query` (вставляется в промпт целиком).
 * Строки `- sm_имя(столбцы): ...` сверяются тестом со списком столбцов миграции 063.
 */
export const SITE_MONITOR_SQL_REFERENCE = [
    'СПРАВОЧНИК site_monitor_query (PostgreSQL, один SELECT или WITH ... SELECT, только чтение, не больше 200 строк в ответе):',
    "Представления содержат только опубликованные отчёты. Дата `date` имеет тип date, пишется как '2026-11-30'. Связь между представлениями: по паре (date, card_key); card_key без date не уникален.",
    '- sm_days(date, old_date, pages_checked, cards, changed_pages, pages_added, pages_removed, not_downloaded, doubtful, ignored_by_rules): по строке на день с отчётом; old_date — дата снимка, с которым сравнивали; not_downloaded и doubtful — полные числа замечаний надёжности.',
    `- sm_cards(date, card_key, title, url, section, tag, summary, pages_count, edit_size): карточка изменения за день; section — раздел сайта вида /media; tag: ${CHANGE_TAGS.join(', ')}; edit_size — размер правки.`,
    '- sm_card_pages(date, card_key, path, url, title): страницы карточки; одна карточка охватывает несколько страниц.',
    '- sm_blocks(date, card_key, block_key, kind, heading, before_text, after_text): изменённые блоки; kind: changed, added, removed; строки текста склеены переводом строки; у added before_text пуст, у removed пуст after_text.',
    '- sm_pages_added(date, path, url, title, section): новые страницы дня.',
    '- sm_pages_removed(date, path, url, title, section, reason): удалённые страницы дня; reason: removed_from_sitemap, http_404, http_410, absent_in_new_snapshot.',
    '- sm_unreliable(date, url, kind, reason): только примеры не скачанных страниц и страниц под сомнением; полные числа по дню — в sm_days (not_downloaded, doubtful).',
    'ПРАВИЛА:',
    '- Частота изменений страницы — count(DISTINCT date) по sm_card_pages (число дней, в которые страница менялась); одна карточка охватывает несколько страниц, поэтому число карточек не равно числу страниц.',
    '- edit_size — размер правки: сколько отдельных изменений (блоки, мета-теги, ссылки) монитор насчитал в карточке за день. Это не частота: одну переписанную страницу не называй «224 изменениями», это одна крупная правка.',
    '- Дни без отчёта в представлениях отсутствуют: «нет строк за дату» не значит «изменений не было»; проверяй дни через sm_days.',
    '- Всегда ограничивай период по date; поиск по тексту (sm_blocks) — только с фильтром по дате до ILIKE. Добавляй ORDER BY и LIMIT.',
    'РЕЦЕПТЫ:',
    '1. Топ страниц по числу дней с изменениями за период:',
    "SELECT p.path, count(DISTINCT p.date) AS days FROM sm_card_pages p WHERE p.date BETWEEN '2026-11-21' AND '2026-11-30' GROUP BY p.path ORDER BY days DESC, p.path LIMIT 20",
    '2. Сравнение двух недель по разделам (число карточек):',
    "SELECT section, sum(CASE WHEN date <= '2026-11-22' THEN 1 ELSE 0 END) AS prev_week, sum(CASE WHEN date >= '2026-11-23' THEN 1 ELSE 0 END) AS this_week FROM sm_cards WHERE date BETWEEN '2026-11-16' AND '2026-11-29' GROUP BY section ORDER BY this_week DESC LIMIT 20",
    '3. Поиск по тексту изменений за период (фильтр по дате обязателен):',
    "SELECT b.date, c.title, c.url, b.before_text, b.after_text FROM sm_blocks b JOIN sm_cards c ON c.date = b.date AND c.card_key = b.card_key WHERE b.date BETWEEN '2026-11-01' AND '2026-11-30' AND (b.after_text ILIKE '%цен%' OR b.before_text ILIKE '%цен%') ORDER BY b.date DESC LIMIT 20",
    '4. Новые и удалённые страницы по разделам:',
    "WITH a AS (SELECT section, count(*) AS added FROM sm_pages_added WHERE date BETWEEN '2026-11-01' AND '2026-11-30' GROUP BY section), r AS (SELECT section, count(*) AS removed FROM sm_pages_removed WHERE date BETWEEN '2026-11-01' AND '2026-11-30' GROUP BY section) SELECT coalesce(a.section, r.section) AS section, coalesce(a.added, 0) AS added, coalesce(r.removed, 0) AS removed FROM a FULL JOIN r ON r.section = a.section ORDER BY added DESC LIMIT 30",
    '5. Дни без отчётов за период:',
    "SELECT g.d::date AS day FROM generate_series('2026-11-01'::date, '2026-11-30'::date, interval '1 day') AS g(d) LEFT JOIN sm_days s ON s.date = g.d::date WHERE s.date IS NULL ORDER BY day",
].join('\n');
