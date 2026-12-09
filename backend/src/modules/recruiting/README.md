# recruiting: подбор резюме hh.ru через агента

Change `hr-resume-screening-agent`. Специалист `recruiting` ассистента собирает план отбора вместе с пользователем, фоновая задача просматривает выдачу hh.ru, оценивает резюме по критериям и дописывает подходящие в Google-таблицу.

## Поток

1. Пользователь с правом `recruiting.screen` присылает ссылку на таблицу и требования (текстом или скриншотом: `read_portrait_image`).
2. `inspect_sheet` проверяет доступ к таблице и колонки «Ссылка»/«Саммари» (строка 1, без учёта регистра; пустой лист: A, B с созданием заголовков).
3. `preview_search` показывает, сколько резюме найдено (доступно не более 2000) и 5 примеров.
4. Агент пересказывает план; после согласия `start_screening` создаёт задачу и ход заканчивается. Одна активная задача на владельца.
5. BullMQ-job `recruiting-screening` (`jobId = <id>-<страница>`, concurrency 1): шаг = страница из 100 резюме: дедуп (по id и по ссылкам в таблице), оценка пачками по 10 одним LLM-вызовом, запись не более `target - written` строк одним `append`, счётчики, условия остановки, следующий шаг.
6. Итог одним сообщением в чат (шаблон: номер, причина, просмотрено/подошло/записано, ссылка на лист, топ-5, подсказка при failed) и уведомление `resume-screening.completed|failed` владельцу. Для `cancelled` уведомления нет. Повтор итога с тем же `dedupKey = screening:<id>:<status>` ничего не добавляет.

## Статусы

`queued -> running -> completed (target_reached | limit_reached | exhausted) | failed (hh_auth_lost | hh_daily_limit | sheet_access_lost | internal) | cancelled`.

- Отмена: queued сразу, running после текущего шага.
- 5xx hh, сеть, 429 LLM: повтор с backoff до 5 попыток, затем failed/internal.
- 429 поиска hh (`daily_resume_search_limit_exceeded`): failed/hh_daily_limit без повтора.
- Потеря доступа к таблице: failed/sheet_access_lost.
- После перезапуска `ScreeningRecoveryOnBoot` ставит шаг для running/queued задач без job.

## Настройка

| Что | Где |
|---|---|
| Токен hh | константа `HH_TEST_ACCESS_TOKEN` в `infrastructure/hh/hh-test-token.ts` |
| `HH-User-Agent`, email и private key сервисного аккаунта Google | константы в `infrastructure/test-credentials.ts` (временно, до change авторизации; ключ лежит в git) |
| Параметры | `recruiting.config.ts` (модели, `batchSize`, `targetMax`, `maxViewedCap`, повторы) |

Без любого из трёх модуль стартует, а инструменты отвечают «подбор резюме не настроен».

### Тестовый токен hh

Временное решение до change авторизации hh (OAuth и refresh не реализованы). Впишите access-токен приложения строкой в `HH_TEST_ACCESS_TOKEN` в `infrastructure/hh/hh-test-token.ts` и перезапустите backend. Не коммитьте боевой токен. Пустая строка означает «не настроено». Токен не логируется. Когда токен истёк или отозван (`token_expired`, `token_revoked`, `bad_authorization`), задача завершается failed/hh_auth_lost, повторный запуск не предлагается до замены токена.

### Доступ к таблице

Откройте таблицу сервисному аккаунту с ролью «Редактор»: email аккаунта (`client_email` в JSON-ключе) добавьте через «Настройки доступа». Без доступа `inspect_sheet` отвечает с этим email и просьбой дать права.

## Данные и откат

Миграция `backend/db/migrations/062_recruiting_screenings.sql`: `recruiting_screenings` и `recruiting_resume_evaluations` (`UNIQUE (screening_id, resume_id)`).

Откат: убрать `RecruitingModule` из `AppModule`, `DROP TABLE recruiting_resume_evaluations, recruiting_screenings`, удалить право `recruiting.screen` из ролей, удалить запись миграции из `schema_migrations`.

## Тесты

`npx vitest run src/modules/recruiting`; сквозной сценарий с фейками hh, Sheets и LLM: `recruiting.e2e.spec.ts`. Репозитории на БД требуют `PROGRAMS_ETL_TEST_ADMIN_URL`.
