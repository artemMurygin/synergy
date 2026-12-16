-- Представления sm_* для SQL-аналитики агента монитора сайта (change site-monitor-agent-sql-analytics).
-- Только опубликованные дни (status = 'published'), без служебных id и ключей снимков.
-- Откат (ручной, вместе с предыдущей версией кода):
--   DROP VIEW sm_days, sm_cards, sm_card_pages, sm_blocks, sm_pages_added, sm_pages_removed, sm_unreliable;
--   DELETE FROM schema_migrations WHERE name = '064_site_monitor_analytics_views.sql';

CREATE VIEW sm_days AS
SELECT r.run_date            AS date,
       r.old_date            AS old_date,
       r.pages_checked       AS pages_checked,
       r.cards_count         AS cards,
       r.changed_pages_count AS changed_pages,
       r.added_count         AS pages_added,
       r.removed_count       AS pages_removed,
       r.not_downloaded_count AS not_downloaded,
       r.doubtful_count      AS doubtful,
       r.ignored_by_rules    AS ignored_by_rules
FROM site_monitor_runs r
WHERE r.status = 'published';

CREATE VIEW sm_cards AS
SELECT r.run_date    AS date,
       c.card_key    AS card_key,
       c.title       AS title,
       c.first_url   AS url,
       c.section     AS section,
       c.tag         AS tag,
       c.summary     AS summary,
       c.pages_count AS pages_count,
       c.changes_count AS edit_size
FROM site_monitor_cards c
JOIN site_monitor_runs r ON r.id = c.run_id
WHERE r.status = 'published';

CREATE VIEW sm_card_pages AS
SELECT r.run_date AS date,
       c.card_key AS card_key,
       p.path     AS path,
       p.url      AS url,
       p.title    AS title
FROM site_monitor_card_pages p
JOIN site_monitor_cards c ON c.id = p.card_id
JOIN site_monitor_runs r ON r.id = c.run_id
WHERE r.status = 'published';

CREATE VIEW sm_blocks AS
SELECT r.run_date  AS date,
       c.card_key  AS card_key,
       b.block_key AS block_key,
       b.kind      AS kind,
       b.heading   AS heading,
       CASE b.kind
           WHEN 'changed' THEN (
               SELECT string_agg(l.line, E'\n' ORDER BY l.ord)
               FROM jsonb_array_elements_text(
                        CASE WHEN jsonb_typeof(b.text_diff->'removed_lines') = 'array'
                             THEN b.text_diff->'removed_lines' ELSE '[]'::jsonb END
                    ) WITH ORDINALITY AS l(line, ord))
           WHEN 'removed' THEN (
               SELECT string_agg(l.line, E'\n' ORDER BY l.ord)
               FROM jsonb_array_elements_text(
                        CASE WHEN jsonb_typeof(b.text_lines) = 'array'
                             THEN b.text_lines ELSE '[]'::jsonb END
                    ) WITH ORDINALITY AS l(line, ord))
       END AS before_text,
       CASE b.kind
           WHEN 'changed' THEN (
               SELECT string_agg(l.line, E'\n' ORDER BY l.ord)
               FROM jsonb_array_elements_text(
                        CASE WHEN jsonb_typeof(b.text_diff->'added_lines') = 'array'
                             THEN b.text_diff->'added_lines' ELSE '[]'::jsonb END
                    ) WITH ORDINALITY AS l(line, ord))
           WHEN 'added' THEN (
               SELECT string_agg(l.line, E'\n' ORDER BY l.ord)
               FROM jsonb_array_elements_text(
                        CASE WHEN jsonb_typeof(b.text_lines) = 'array'
                             THEN b.text_lines ELSE '[]'::jsonb END
                    ) WITH ORDINALITY AS l(line, ord))
       END AS after_text
FROM site_monitor_card_blocks b
JOIN site_monitor_cards c ON c.id = b.card_id
JOIN site_monitor_runs r ON r.id = c.run_id
WHERE r.status = 'published';

CREATE VIEW sm_pages_added AS
SELECT r.run_date AS date,
       a.path     AS path,
       a.url      AS url,
       a.title    AS title,
       a.section  AS section
FROM site_monitor_pages_added a
JOIN site_monitor_runs r ON r.id = a.run_id
WHERE r.status = 'published';

CREATE VIEW sm_pages_removed AS
SELECT r.run_date AS date,
       d.path     AS path,
       d.url      AS url,
       d.title    AS title,
       d.section  AS section,
       d.reason   AS reason
FROM site_monitor_pages_removed d
JOIN site_monitor_runs r ON r.id = d.run_id
WHERE r.status = 'published';

-- reason: тексты причин сомнительной страницы через '; ', иначе результат загрузки.
CREATE VIEW sm_unreliable AS
SELECT r.run_date AS date,
       u.url      AS url,
       u.kind     AS kind,
       COALESCE(
           (SELECT string_agg(x->>'text', '; ' ORDER BY o)
            FROM jsonb_array_elements(
                     CASE WHEN jsonb_typeof(u.reasons) = 'array' THEN u.reasons ELSE '[]'::jsonb END
                 ) WITH ORDINALITY AS t(x, o)
            WHERE x->>'text' IS NOT NULL),
           u.result
       ) AS reason
FROM site_monitor_reliability_pages u
JOIN site_monitor_runs r ON r.id = u.run_id
WHERE r.status = 'published';
