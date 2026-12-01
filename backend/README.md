# Backend — сборка и запуск

## Сборка

Docker-образ (из корня репозитория):

```bash
docker build -t backend:<версия> .
```

Без Docker (Node.js 26, в системе нужен ffmpeg):

```bash
npm ci
npm run build
npm prune --omit=dev
```

## Запуск

```bash
node dist/main.js
```

- Команда по умолчанию в образе; порт `3000`.
- Нужны PostgreSQL 17 с расширениями `vector` и `pg_search` (`shared_preload_libraries = 'pg_search'`), Redis 7, S3-хранилище.
- Переменные окружения — `.env.example`.
- Миграции БД применяются автоматически при старте.

Проверка:

```bash
curl http://<host>:3000/health
```

## Один раз после первого запуска

В контейнере backend, после того как он стартовал (миграции применены):

```bash
node scripts/seed-portal.mjs
```

Сотрудники и их временные пароли (несколько секунд на 456 сотрудников):

```bash
curl -fX POST -o seed-passwords.json http://<host>:3000/admin/seed-passwords/claim
```

Пока в базе нет ни одного пользователя, вызов открыт без токена: первый вызвавший получает пароли всех сотрудников, поэтому выполняйте его до публикации сервиса наружу. Пароли выдаются один раз. Дальше эндпоинт доступен только `admin` и отдаёт пароли новых сотрудников из файла сида.

## CI/CD

`.gitlab-ci.yml`, `werf.yaml`, `werf-giterminism.yaml`, `.helm/` — сборка и деплой в GitLab, где корень репозитория — эта папка. Ветки `develop`, `ITSYNRU-*`, `release-*`, `hotfix-*` деплоятся на dev, `master` — в production.

- Новая переменная: `env.schema.ts`, `.env.example`, `.helm/templates/_helpers.tpl`; значение — `.helm/values.yaml`, секрет — `.helm/templates/1-secrets.yaml` и `secret-values.yaml`.
- `.helm/secret-values.yaml` хранится только в GitLab (зашифрован werf), в монорепозиторий не копируется. При релизе файлы накладываются поверх `master`, этот файл не удаляется и не заменяется.
- `SITE_MONITOR_SHOT_URL_SECRET` обязателен: ключ `global.<dev|prod>.siteMonitor.shotUrlSecret` в `.helm/values.yaml` (минимум 32 символа). Там же необязательный `siteMonitor.ingestToken`: без него приём отчётов отвечает 503.
