# Diagrams: essay-check

## 1. Domain Entity Interaction

```mermaid
classDiagram
    class EssayCheck {
      <<aggregate root>>
      id
      status: queued|processing|done|failed
      source: text|docx|pdf
      errorCode
      createdAt / startedAt / completedAt / expiresAt
      start() complete() fail() isStale()
    }
    class EssayTopic { value }
    class EssayText { value; wordCount }
    class EssayCheckResult { verdict: Зачет|Незачет; wordCount; summary; recommendations }
    class EvaluationItem { name; description; comment; verdict: Зачет|Незачет|Не проверялось }
    class IndependenceVerdict { passed; comment }
    class CRITERIA { k1..k5: name, description }
    class EssayRules { minWords=250; recommendedWords=350; errorRate=0.05 }
    class RawGrading { independence; k1..k4 passed+comment; k5Errors; summary; recommendations }
    class EssayEvaluation { <<domain service>> evaluateTooShort(); evaluate() }

    EssayCheck *-- EssayTopic
    EssayCheck *-- EssayText
    EssayCheck *-- "0..1" EssayCheckResult
    EssayCheckResult *-- "2" EvaluationItem : requirements
    EssayCheckResult *-- "5" EvaluationItem : criteria
    EvaluationItem ..> CRITERIA : name, description
    EssayEvaluation ..> RawGrading : читает
    EssayEvaluation ..> IndependenceVerdict : читает
    EssayEvaluation ..> EssayRules : пороги
    EssayEvaluation ..> EssayCheckResult : создаёт
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    Site["Браузер synergy.ru"] -- "HTTP sync: POST / GET / report.pdf" --> API["essay-check<br/>EssayCheckController"]
    API -- "@Public(), CORS AUTH_ALLOWED_ORIGINS" --- Auth["auth (existing)"]
    API -- "лимит по IP" --> Redis[("Redis")]
    API -- "synergy_essay_checks" --> PG[("PostgreSQL")]
    API -- "job check-essay (async)" --> Queue[["BullMQ essay-check"]]
    Queue --> Worker["essay-check worker"]
    Worker -- "structured output" --> OR["OpenRouter LLM"]
    Worker -- "результат" --> PG
    Worker -. "позже: IndependenceChecker" .-> AP["Внешний антиплагиат"]
    Cron["cron purge-essay-checks"] --> PG
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant C as Controller
    participant S as SubmitEssayCheckUseCase
    participant X as EssayTextExtractor
    participant L as RateLimiter
    participant R as Repository
    participant Q as Queue
    participant W as ProcessEssayCheckUseCase
    participant G as EssayGrader
    participant I as IndependenceChecker
    participant E as EssayEvaluation

    C->>S: topic, text | file, clientIp
    opt файл
        S->>X: extract(buffer)
        X-->>S: text | 415/422
    end
    S->>S: EssayTopic, EssayText (400)
    S->>L: consume(ip)
    L-->>S: allowed | 429
    S->>R: save(EssayCheck queued)
    S->>Q: enqueue(id)
    S-->>C: 202 { id, status }

    Q->>W: job check-essay
    W->>R: findById, start()
    alt wordCount < 250
        W->>E: evaluateTooShort
    else
        W->>G: grade(topic, text)
        G-->>W: RawGrading | ошибка → повтор / failed
        W->>I: check(text, grading)
        I-->>W: IndependenceVerdict
        W->>E: evaluate(...)
    end
    W->>R: update(done)

    Note over C,R: GET /:id → GetEssayCheckUseCase → R.findById → view (404, stale → failed)<br/>GET /:id/report.pdf → RenderEssayCheckReportUseCase → EssayReportRenderer (409, 404)
```
