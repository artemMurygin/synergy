-- Отчёты монитора сайта: прогоны, карточки изменений, блоки, снимки, страницы, надёжность, сводки в Telegram.
-- Право site_monitor.read (без области) выдаётся роли admin.
-- Откат (ручной, вместе с предыдущей версией кода; затем очистить префикс site-monitor/ в S3):
--   DROP TABLE site_monitor_digests, site_monitor_reliability_pages, site_monitor_pages_removed,
--     site_monitor_pages_added, site_monitor_block_shots, site_monitor_card_blocks,
--     site_monitor_card_pages, site_monitor_cards, site_monitor_runs;
--   DELETE FROM auth_role_permissions WHERE permission = 'site_monitor.read';
--   DELETE FROM schema_migrations WHERE name = '057';

CREATE TABLE site_monitor_runs (
    id                   uuid PRIMARY KEY,
    run_date             date NOT NULL,
    old_date             date,
    status               text NOT NULL CHECK (status IN ('uploading','published','superseded')),
    schema_version       smallint NOT NULL,
    pages_checked        integer NOT NULL,
    added_count          integer NOT NULL,
    removed_count        integer NOT NULL,
    changed_pages_count  integer NOT NULL,
    cards_count          integer NOT NULL,
    not_downloaded_count integer NOT NULL,
    doubtful_count       integer NOT NULL,
    shared_appeared      integer NOT NULL,
    shared_disappeared   integer NOT NULL,
    shared_pages_total   integer NOT NULL,
    ignored_by_rules     integer NOT NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    published_at         timestamptz,
    shots_purged_at      timestamptz
);
CREATE UNIQUE INDEX site_monitor_runs_published_uq ON site_monitor_runs (run_date) WHERE status = 'published';
CREATE INDEX site_monitor_runs_status_created_idx ON site_monitor_runs (status, created_at);

CREATE TABLE site_monitor_cards (
    id              uuid PRIMARY KEY,
    run_id          uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    card_key        text NOT NULL,
    position        integer NOT NULL,
    tag_rank        smallint NOT NULL,
    title           text NOT NULL,
    first_url       text NOT NULL,
    section         text NOT NULL,
    pages_count     integer NOT NULL,
    tag             text NOT NULL CHECK (tag IN ('новый контент','удалён контент','изменён текст','исправление ссылок','техническое')),
    summary         text,
    summary_source  text NOT NULL CHECK (summary_source IN ('model','template','none')),
    changes_count   integer NOT NULL,
    meta            jsonb NOT NULL DEFAULT '[]',
    outside         jsonb,
    search_text     text NOT NULL,
    UNIQUE (run_id, card_key)
);
CREATE INDEX site_monitor_cards_order_idx ON site_monitor_cards (run_id, tag_rank, position);

CREATE TABLE site_monitor_card_pages (
    card_id   uuid NOT NULL REFERENCES site_monitor_cards(id) ON DELETE CASCADE,
    position  integer NOT NULL,
    url       text NOT NULL,
    path      text NOT NULL,
    title     text NOT NULL,
    PRIMARY KEY (card_id, position)
);
CREATE INDEX site_monitor_card_pages_path_idx ON site_monitor_card_pages (path);
CREATE INDEX site_monitor_card_pages_path_prefix_idx ON site_monitor_card_pages (path text_pattern_ops);

CREATE TABLE site_monitor_card_blocks (
    card_id       uuid NOT NULL REFERENCES site_monitor_cards(id) ON DELETE CASCADE,
    block_key     text NOT NULL,
    position      integer NOT NULL,
    kind          text NOT NULL CHECK (kind IN ('changed','added','removed')),
    title         text NOT NULL DEFAULT '',
    heading       text,
    label         text,
    text_diff     jsonb,
    lines         integer,
    preview       text,
    text_lines    jsonb,
    links         jsonb,
    images        jsonb,
    PRIMARY KEY (card_id, block_key)
);

CREATE TABLE site_monitor_block_shots (
    card_id      uuid NOT NULL,
    block_key    text NOT NULL,
    side         text NOT NULL CHECK (side IN ('old','new')),
    expected     boolean NOT NULL,
    object_key   text,
    size_bytes   integer,
    unavailable  text,
    PRIMARY KEY (card_id, block_key, side),
    FOREIGN KEY (card_id, block_key) REFERENCES site_monitor_card_blocks(card_id, block_key) ON DELETE CASCADE
);

CREATE TABLE site_monitor_pages_added (
    run_id uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    url text NOT NULL,
    path text NOT NULL,
    title text,
    section text NOT NULL,
    lastmod text,
    preview text,
    PRIMARY KEY (run_id, url)
);
CREATE INDEX site_monitor_pages_added_path_idx ON site_monitor_pages_added (path text_pattern_ops);

CREATE TABLE site_monitor_pages_removed (
    run_id uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    url text NOT NULL,
    path text NOT NULL,
    title text,
    section text NOT NULL,
    reason text NOT NULL,
    PRIMARY KEY (run_id, url)
);
CREATE INDEX site_monitor_pages_removed_path_idx ON site_monitor_pages_removed (path text_pattern_ops);

CREATE TABLE site_monitor_reliability_pages (
    run_id      uuid NOT NULL REFERENCES site_monitor_runs(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('not_downloaded','doubtful')),
    url         text NOT NULL,
    title       text,
    result      text,
    http_status integer,
    reasons     jsonb,
    PRIMARY KEY (run_id, kind, url)
);

CREATE TABLE site_monitor_digests (
    run_date            date PRIMARY KEY,
    run_id              uuid NOT NULL,
    status              text NOT NULL CHECK (status IN ('pending','sending','sent','failed','skipped')),
    reserved_at         timestamptz,
    sent_at             timestamptz,
    telegram_message_id bigint,
    failure_reason      text
);

INSERT INTO auth_role_permissions (role_id, permission, scope)
SELECT id, 'site_monitor.read', NULL FROM auth_roles WHERE system_key = 'admin';
