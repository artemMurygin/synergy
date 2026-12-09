# Diagrams: hr-resume-screening-agent

## 1. Domain Entity Interaction

```mermaid
classDiagram
    class Screening {
      <<aggregate root>>
      id; number; ownerId; sessionId
      status: queued|running|completed|failed|cancelled
      cancelRequested
      createdAt / startedAt / finishedAt
      create() start() recordPage() nextAfterPage()
      requestCancel() finish() fail()
      remainingToWrite() remainingToView()
    }
    class ScreeningPlan { title; target 1..200; maxViewed 1..2000 }
    class SearchParams { whitelist GET /resumes, без page/per_page }
    class ScreeningCriteria { mustHave[]; niceToHave[]; dealBreakers[] }
    class SheetTarget { spreadsheetId; sheetId; sheetTitle; linkColumn; summaryColumn; createHeaders }
    class ScreeningCounters { viewed; evaluated; matched; written }
    class SearchCursor { nextPage; perPage=100; isExhausted() ≤2000 }
    class ScreeningOutcome { completed(reason) | failed(code) | cancelled }
    class ResumeEvaluation { screeningId; resumeId; resumeUrl; writtenAt; evaluatedAt }
    class ResumeVerdict { match|reject; score 0..10; summary ≤500; unverifiable[]; toSheetSummary() }
    class SearchResumeItem { id; alternateUrl; элемент выдачи hh }
    class ResumeProjection { <<без ПДн>> key; title; age; area; salary; experience[]; education; fromSearchItem() }
    class SheetLink { spreadsheetId; gid }

    Screening *-- ScreeningPlan
    ScreeningPlan *-- SearchParams
    ScreeningPlan *-- ScreeningCriteria
    ScreeningPlan *-- SheetTarget
    Screening *-- ScreeningCounters
    Screening *-- SearchCursor
    Screening *-- "0..1" ScreeningOutcome
    Screening "1" <-- "0..2000" ResumeEvaluation : screeningId
    ResumeEvaluation *-- ResumeVerdict
    SearchResumeItem ..> ResumeProjection : fromSearchItem
    SheetLink ..> SheetTarget : inspect_sheet
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    U[Пользователь CC] -->|сообщение| ORC[assistant: оркестратор]
    ORC -->|подзадача + история| REC[recruiting: специалист и инструменты]
    REC -->|sync: canScreen| AUTH[auth: AccessScopeResolver]
    REC -->|sync: read image| AF[agent-files: ViewImage]
    REC -->|sync: preview GET /resumes| HH[(hh.ru API)]
    REC -->|sync: spreadsheets.get, values.get| GS[(Google Sheets API)]
    REC -->|async: enqueue step| Q[[BullMQ recruiting-screening]]
    Q --> PROC[recruiting: ScreeningStepProcessor]
    PROC -->|GET /resumes page| HH
    PROC -->|оценка пачки, без ПДн| LLM[(LLM)]
    PROC -->|values.append| GS
    PROC -->|PostSystemMessagePort, async| ASM[assistant: chat-system-message]
    ASM -->|история + контекст агента| ORC
    ASM -->|outbox: chat.system-message-posted| NOTIF[notifications]
    NOTIF -->|resume-screening.completed/failed| U
```

## 3. Layer Interaction — от инструмента агента до итогового сообщения

```mermaid
sequenceDiagram
    participant T as interface/agent: start_screening
    participant G as application: RecruitingPermissionGuard
    participant S as application: StartScreeningUseCase
    participant R as infra: SlonikScreeningRepository
    participant Q as infra: BullmqScreeningQueue
    participant P as infra: ScreeningStepProcessor
    participant U as application: RunScreeningStepUseCase
    participant D as domain: Screening
    participant X as infra: hh / LLM / Sheets
    participant N as infra: SystemMessageScreeningNotifier

    T->>G: ensureCanScreen(userId)
    G-->>T: RecruitingAccessDeniedError → «доступно по роли»
    T->>S: execute(userId, sessionId, plan)
    S->>R: findActiveOwned(userId)
    R-->>S: есть → ActiveScreeningExistsError(number)
    S->>D: ScreeningPlan.create + Screening.create (queued)
    S->>R: insert
    S->>Q: enqueueStep(id)
    S-->>T: {number} → ход агента завершён
    Q->>P: job
    P->>U: execute(id)
    U->>R: findById → start()
    U->>X: searchPage → дедуп → evaluate пачками → appendRows
    U->>D: recordPage(); nextAfterPage()
    alt continue
        U->>Q: enqueueStep(id)
    else конечный исход
        U->>D: finish(outcome)
        U->>N: finished(screening, top5)
    end
    U->>R: save
    P-->>Q: TransientStepError → повтор с backoff (≤5), иначе fail(internal)
    Note over U,X: HhAuthorizationLost → fail(hh_auth_lost); HhDailyLimit → fail(hh_daily_limit); SheetAccessDenied → fail(sheet_access_lost)
```
