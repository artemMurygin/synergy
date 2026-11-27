-- Change site-monitor-reports: заголовок блока отдельно от heading (title).
-- Откат:
--   ALTER TABLE site_monitor_card_blocks DROP COLUMN IF EXISTS title;
--   DELETE FROM schema_migrations WHERE name = '058_site_monitor_block_title.sql';

ALTER TABLE site_monitor_card_blocks ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';
