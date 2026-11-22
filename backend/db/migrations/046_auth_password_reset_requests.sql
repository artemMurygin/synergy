-- Запросы сотрудников на сброс пароля (change portal-password-reset).
-- Не более одного открытого запроса на сотрудника; времена пишет приложение (Clock).
-- Down: DROP TABLE auth_password_reset_requests;

CREATE TABLE auth_password_reset_requests (
    id                UUID PRIMARY KEY,
    user_id           UUID NOT NULL REFERENCES auth_users (id),
    status            TEXT NOT NULL CHECK (status IN ('open', 'completed', 'rejected', 'cancelled')),
    comment           TEXT NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    last_requested_at TIMESTAMPTZ NOT NULL,
    closed_at         TIMESTAMPTZ NULL,
    closed_by         UUID NULL REFERENCES auth_users (id),
    CONSTRAINT auth_password_reset_requests_closed_at_iff_not_open
        CHECK ((status = 'open') = (closed_at IS NULL)),
    CONSTRAINT auth_password_reset_requests_closed_by_consistent
        CHECK ((status IN ('completed', 'rejected')) = (closed_by IS NOT NULL))
);

CREATE UNIQUE INDEX auth_password_reset_requests_open_user_idx
    ON auth_password_reset_requests (user_id) WHERE status = 'open';
CREATE INDEX auth_password_reset_requests_status_idx
    ON auth_password_reset_requests (status, created_at);
