-- Анкета заявки v2, вложения заявки, закрепление файла (pinned_at) и вид файла image.
-- Старые заявки: current_process = прежнее описание, новые колонки NULL.

ALTER TABLE portal_requests RENAME COLUMN description TO current_process;

ALTER TABLE portal_requests
  ADD COLUMN desired_outcome TEXT,
  ADD COLUMN data_sources TEXT,
  ADD COLUMN company_benefit TEXT,
  ADD COLUMN prior_usage_used BOOLEAN,
  ADD COLUMN prior_usage_details TEXT;

ALTER TABLE portal_requests
  ADD CONSTRAINT portal_requests_v2_not_blank CHECK (
    (desired_outcome IS NULL OR btrim(desired_outcome, E' \t\r\n') <> '')
    AND (data_sources IS NULL OR btrim(data_sources, E' \t\r\n') <> '')
    AND (company_benefit IS NULL OR btrim(company_benefit, E' \t\r\n') <> '')
    AND (prior_usage_details IS NULL OR btrim(prior_usage_details, E' \t\r\n') <> '')
  ),
  ADD CONSTRAINT portal_requests_prior_usage_details_need_used CHECK (
    prior_usage_details IS NULL OR prior_usage_used IS TRUE
  ),
  ADD CONSTRAINT portal_requests_v2_all_or_none CHECK (
    (
      desired_outcome IS NULL AND data_sources IS NULL
      AND company_benefit IS NULL AND prior_usage_used IS NULL
    )
    OR (
      desired_outcome IS NOT NULL AND data_sources IS NOT NULL
      AND company_benefit IS NOT NULL AND prior_usage_used IS NOT NULL
      AND (prior_usage_used IS FALSE OR prior_usage_details IS NOT NULL)
    )
  );

CREATE TABLE portal_request_attachments (
  request_id UUID NOT NULL REFERENCES portal_requests (id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES stored_file (id),
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (request_id, file_id),
  UNIQUE (request_id, position),
  -- Файл принадлежит не более чем одной заявке (он же индекс по file_id).
  UNIQUE (file_id)
);

ALTER TABLE stored_file ADD COLUMN pinned_at TIMESTAMPTZ;

ALTER TABLE stored_file DROP CONSTRAINT stored_file_retention_one_of;
ALTER TABLE stored_file ADD CONSTRAINT stored_file_retention_one_of CHECK (
  (pinned_at IS NOT NULL AND held_until IS NULL AND expires_at IS NULL)
  OR (pinned_at IS NULL AND (held_until IS NULL) <> (expires_at IS NULL))
);

ALTER TABLE stored_file DROP CONSTRAINT stored_file_kind_check;
ALTER TABLE stored_file ADD CONSTRAINT stored_file_kind_check
  CHECK (kind IN ('recording', 'document', 'image'));

-- Down (вручную):
--   DROP TABLE portal_request_attachments;
--   ALTER TABLE portal_requests
--     DROP CONSTRAINT portal_requests_v2_all_or_none,
--     DROP CONSTRAINT portal_requests_prior_usage_details_need_used,
--     DROP CONSTRAINT portal_requests_v2_not_blank,
--     DROP COLUMN desired_outcome, DROP COLUMN data_sources, DROP COLUMN company_benefit,
--     DROP COLUMN prior_usage_used, DROP COLUMN prior_usage_details;
--   ALTER TABLE portal_requests RENAME COLUMN current_process TO description;
--   UPDATE stored_file SET expires_at = now() + interval '30 days' WHERE pinned_at IS NOT NULL;
--   UPDATE stored_file SET pinned_at = NULL WHERE pinned_at IS NOT NULL;
--   ALTER TABLE stored_file DROP COLUMN pinned_at;
--   ALTER TABLE stored_file DROP CONSTRAINT stored_file_retention_one_of;
--   ALTER TABLE stored_file ADD CONSTRAINT stored_file_retention_one_of
--     CHECK ((held_until IS NULL) <> (expires_at IS NULL));
--   -- Файлы image: пометить удалёнными (объекты S3 удалить вручную) или оставить CHECK kind расширенным.
--   UPDATE stored_file SET status = 'deleted', deleted_at = now() WHERE kind = 'image' AND status <> 'deleted';
--   ALTER TABLE stored_file DROP CONSTRAINT stored_file_kind_check;
--   ALTER TABLE stored_file ADD CONSTRAINT stored_file_kind_check CHECK (kind IN ('recording', 'document'));
