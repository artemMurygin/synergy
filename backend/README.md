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
- Переменные окружения — `deploy/.env.example`.
- Миграции БД применяются автоматически при старте.

Проверка:

```bash
curl http://<host>:3000/health
```

## Один раз после первого запуска

В контейнере backend, после того как он стартовал (миграции применены):

```bash
node scripts/seed-portal.mjs
node scripts/seed-users.mjs --file db/seeds/employees.json
```



