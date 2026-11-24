# essay-check: контракт API

Публичное API проверки итогового сочинения для synergy.ru. Без авторизации, без cookies. Проверка асинхронная: `POST` создаёт её, `GET` опрашивается до финального статуса.

## POST /essay-checks

Тело — `multipart/form-data`.

| Поле | Тип | Обязательно | Ограничения |
|---|---|---|---|
| `topic` | string | да | 1–500 символов после trim |
| `text` | string | ровно одно из `text` / `file` | до 2000 слов и 30 000 символов, минимум 1 слово |
| `file` | file | ровно одно из `text` / `file` | docx или pdf (по содержимому, не по расширению), до 10 МБ; к тексту из файла применяются те же ограничения |

Тексты короче 250 слов принимаются и получают итог «Незачет».

`202 Accepted`

```json
{ "id": "5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f", "status": "queued" }
```

## GET /essay-checks/{id}

`200 OK`

```ts
type Verdict = 'Зачет' | 'Незачет';

interface EvaluationItem {
  name: string;          // «К1»…«К5» | «Требование №1» | «Требование №2»
  description: string;   // название критерия или требования
  comment: string;       // plain text
  verdict: Verdict | 'Не проверялось';
}

interface EssayCheckResult {
  verdict: Verdict;                 // итог за работу
  wordCount: number;
  summary: string;                  // 1–3 предложения
  requirements: EvaluationItem[];   // ровно 2, порядок фиксирован
  criteria: EvaluationItem[];       // ровно 5, порядок фиксирован
  recommendations: string[];        // 0–5
}

interface EssayCheck {
  id: string;                                   // UUID v4
  status: 'queued' | 'processing' | 'done' | 'failed';
  topic: string;
  createdAt: string;                            // ISO 8601
  completedAt?: string;                         // только done
  result?: EssayCheckResult;                    // только done
  reportUrl?: string;                           // только done; путь относительно API
  error?: { code: 'ESSAY_CHECK_FAILED'; message: string }; // только failed
}
```

Текст сочинения в ответе не возвращается.

### Статусы

- `queued` → `processing` → `done` | `failed`. Финальные — `done` и `failed`.
- Проверка, которая висит в `queued`/`processing` дольше 10 минут, отдаётся как `failed`.
- Типичное время до `done` — 20–60 с. Рекомендуемый интервал опроса — 2 с.

### Состав `requirements` и `criteria`

| `name` | `description` | Возможные `verdict` |
|---|---|---|
| Требование №1 | Объём | Зачет, Незачет |
| Требование №2 | Самостоятельность | Зачет, Незачет, Не проверялось |
| К1 | Соответствие теме | Зачет, Незачет |
| К2 | Аргументация. Привлечение литературного материала | Зачет, Незачет |
| К3 | Композиция и логика рассуждения | Зачет, Незачет |
| К4 | Качество письменной речи | Зачет, Незачет |
| К5 | Грамотность | Зачет, Незачет |

### Пример `done`

```json
{
  "id": "5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  "status": "done",
  "topic": "Нужен ли человеку талант?",
  "createdAt": "2026-11-24T10:00:00.000Z",
  "completedAt": "2026-11-24T10:00:25.000Z",
  "reportUrl": "/essay-checks/5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f/report.pdf",
  "result": {
    "verdict": "Зачет",
    "wordCount": 358,
    "summary": "Работа соответствует теме, позиция аргументирована двумя произведениями.",
    "requirements": [
      { "name": "Требование №1", "description": "Объём", "comment": "Объём 358 слов — требование выполнено.", "verdict": "Зачет" },
      { "name": "Требование №2", "description": "Самостоятельность", "comment": "Признаков заимствованного текста не обнаружено.", "verdict": "Зачет" }
    ],
    "criteria": [
      { "name": "К1", "description": "Соответствие теме", "comment": "…", "verdict": "Зачет" },
      { "name": "К2", "description": "Аргументация. Привлечение литературного материала", "comment": "…", "verdict": "Зачет" },
      { "name": "К3", "description": "Композиция и логика рассуждения", "comment": "…", "verdict": "Зачет" },
      { "name": "К4", "description": "Качество письменной речи", "comment": "…", "verdict": "Зачет" },
      { "name": "К5", "description": "Грамотность", "comment": "Ошибок: 2 (0,6 на 100 слов), допустимо 17. «человеческих гипофиза» → человеческого гипофиза [грамматика]; «вместо того, чтобы» → вместо того чтобы [пунктуация].", "verdict": "Зачет" }
    ],
    "recommendations": ["Исправьте согласование в сочетании «человеческого гипофиза»."]
  }
}
```

### Пример `failed`

```json
{
  "id": "5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  "status": "failed",
  "topic": "Нужен ли человеку талант?",
  "createdAt": "2026-11-24T10:00:00.000Z",
  "error": { "code": "ESSAY_CHECK_FAILED", "message": "Не удалось проверить сочинение, попробуйте ещё раз" }
}
```

## GET /essay-checks/{id}/report.pdf

`200 OK`: `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="essay-check-YYYY-MM-DD.pdf"; filename*=UTF-8''essay-check-YYYY-MM-DD.pdf`. Доступен только при `status = done`, иначе `409`.

## Ошибки

Тело:

```json
{ "statusCode": 422, "code": "ESSAY_FILE_UNREADABLE", "message": "…", "error": "Unprocessable Entity" }
```

`message` технический, на английском. Ориентир — `code`.

| HTTP | `code` | Условие |
|---|---|---|
| 400 | `ESSAY_CHECK_INVALID_INPUT` | нет `topic`; переданы оба поля `text` и `file` или ни одного; в тексте нет слов |
| 400 | `ESSAY_TEXT_TOO_LONG` | больше 2000 слов или 30 000 символов |
| 404 | `ESSAY_CHECK_NOT_FOUND` | проверки нет, она удалена по сроку или `id` не UUID |
| 409 | `ESSAY_CHECK_NOT_READY` | PDF запрошен до `done` |
| 413 | `ESSAY_FILE_TOO_LARGE` | файл больше 10 МБ |
| 415 | `ESSAY_FILE_UNSUPPORTED` | файл не docx и не pdf |
| 422 | `ESSAY_FILE_UNREADABLE` | файл повреждён, защищён паролем или это скан без текста |
| 429 | `ESSAY_CHECK_RATE_LIMITED` | превышен лимит; заголовок `Retry-After` и поле `retryAfterSeconds` (секунды) |

## Лимиты и хранение

- 5 созданных проверок с одного IP за фиксированное окно 60 минут. Запросы, отклонённые валидацией, лимит не расходуют. `GET` и PDF не лимитируются.
- Проверка и PDF доступны по `id` 3 дня, затем удаляются (`404`).

## CORS

- Origin сайта должен быть в списке разрешённых на backend. Список доменов, включая тестовые, нужно передать команде backend.
- Cookies и `Authorization` не нужны, `credentials` не требуется.

### Заголовки ответа, доступные из JS

API и сайт на разных origin. Поэтому скрипту видны только CORS-safelisted заголовки ответа (`Content-Type`, `Content-Length` и др.) и те, что перечислены в `Access-Control-Expose-Headers`. Сейчас там только `Retry-After`.

| Заголовок | Где приходит | Доступен из JS |
|---|---|---|
| `Retry-After` | `429` на `POST /essay-checks` | да; то же значение продублировано в теле, поле `retryAfterSeconds` |
| `Content-Type` | все ответы | да (safelisted) |
| `Content-Disposition` | `GET /essay-checks/{id}/report.pdf` | нет |

### Скачивание PDF

- **Навигация (рекомендуется).** Ссылка `<a href="{API_URL}{reportUrl}">` или `window.location`. Браузер скачивает файл сам, CORS не участвует, имя файла берётся из `Content-Disposition` (`essay-check-YYYY-MM-DD.pdf`). Атрибут `download` у cross-origin ссылки браузеры игнорируют, но он и не нужен: сервер уже отдаёт `attachment`.
- **`fetch` + Blob.** Тело PDF доступно, а `response.headers.get('Content-Disposition')` вернёт `null`. Имя файла придётся задать на клиенте, например `essay-check-${new Date().toISOString().slice(0, 10)}.pdf`. Этот вариант нужен, если требуется свой индикатор загрузки или обработка `409`/`404` без перехода со страницы.
- Если имя файла нужно читать именно из заголовка, backend может добавить `Content-Disposition` в `Access-Control-Expose-Headers`. Об этом нужно попросить команду backend; контракт API от этого не меняется.
