# Frontend — сборка и запуск

## Сборка

Docker-образ (из корня репозитория). Адрес API вшивается в сборку, после его смены образ нужно пересобрать:

```bash
docker build --build-arg VITE_API_URL=https://api.<домен> -t frontend:<версия> .
```

Без Docker (Node.js 26), результат — статика в `dist/`:

```bash
npm ci
VITE_API_URL=https://api.<домен> npm run build
```

## Запуск

Контейнер (nginx) стартует сам; порт `8080`.

Проверка:

```bash
curl http://<host>:8080/healthz
```

Портал и API должны быть на поддоменах одного домена (`portal.<домен>`, `api.<домен>`).
