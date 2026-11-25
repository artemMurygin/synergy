## 1. Стек

**Frontend**

| Что | Технология |
|---|---|
| Тип приложения | SPA (single-page application), статика без серверной части |
| Язык и UI | TypeScript, React 19, Tailwind CSS 4, Radix UI |
| Маршрутизация и данные | React Router 7, TanStack Query, Zustand, Zod |
| Сборка | Vite 8, Node.js 26 (только на этапе сборки образа) |
| Веб-сервер | nginx (образ `nginxinc/nginx-unprivileged:stable-alpine`, работает не от root) |
| Healthcheck | `GET /healthz` → `200 ok` |

Портал обращается только к backend API (отдельный репозиторий `backend`). Сторонних внешних сервисов нет.

## 2. Архитектура стенда

```
                 Интернет (HTTPS)
                        │
        ┌───────────────┴────────────────┐
        │  reverse proxy / балансировщик │  TLS
        └───────┬─────────────────┬──────┘
   portal.example.com      api.example.com
                │                 │
   http://127.0.0.1:8080   http://127.0.0.1:3000
        ┌───────┴──────┐   ┌──────┴──────┐
        │   frontend   │   │   backend   │  (репозиторий backend)
        │ nginx + SPA  │   │             │
        └──────────────┘   └─────────────┘

   Браузер загружает SPA с portal.example.com
   и сам обращается к API на api.example.com
```

- Контейнер frontend только раздаёт статику, к backend он не обращается.
- Адрес API вшивается в сборку (`VITE_API_URL`); после его смены образ нужно пересобрать.
- Портал и API должны быть **поддоменами одного домена** (например, `portal.synergy.ru` и `api.synergy.ru`). Refresh-cookie выдаётся с `SameSite=Strict`, и между разными доменами браузер её не отправит: сессия будет теряться при перезагрузке страницы.
- Порт контейнера публикуется только на `127.0.0.1`, наружу — через reverse proxy.

## 3. Файлы развёртывания

| Файл | Назначение |
|---|---|
| `Dockerfile` | Образ: сборка Vite (node:26-alpine), затем раздача через nginx |
| `nginx.conf` | Конфигурация nginx: SPA-fallback на `index.html`, кэширование, gzip, заголовки безопасности, `/healthz` |
| `.dockerignore` | Что не попадает в контекст сборки |
| `deploy/docker-compose.yml` | Стенд: сервис `frontend` |
| `deploy/.env.example` | Шаблон переменных окружения |

## 4. Развёртывание

### 4.1. Подготовка

```bash
git clone <репозиторий frontend> frontend && cd frontend/deploy
cp .env.example .env
```

Заполнить `.env`:

| Переменная | Значение |
|---|---|
| `VITE_API_URL` | публичный адрес backend API без завершающего `/`, например `https://api.example.com` (обязательно) |
| `FRONTEND_PORT` | порт на `127.0.0.1` хоста, по умолчанию `8080` |

На стороне backend (`backend/deploy/.env`) адрес портала должен быть указан:
- в `AUTH_ALLOWED_ORIGINS` — иначе браузер заблокирует запросы (CORS) и backend отклонит вход (CSRF-проверка origin);
- в `PORTAL_PUBLIC_URL` — для ссылок на портал в уведомлениях.

### 4.2. Сборка и запуск

```bash
docker compose build
docker compose up -d
docker compose ps            # frontend — healthy
```

Проверка:

```bash
curl -fsS http://127.0.0.1:8080/healthz      # ok
```

### 4.3. Reverse proxy и TLS

Внешний nginx (или балансировщик) терминирует TLS и проксирует домен портала на `127.0.0.1:${FRONTEND_PORT}`:

```nginx
server {
    listen 443 ssl http2;
    server_name portal.example.com;
    ssl_certificate     /etc/ssl/example/fullchain.pem;
    ssl_certificate_key /etc/ssl/example/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 4.4. Обновление

```bash
git pull
docker compose up -d --build
```

Ассеты Vite имеют хеш в имени и кэшируются браузером на год, `index.html` не кэшируется. Поэтому после обновления пользователи получают новую версию при следующей загрузке страницы.
