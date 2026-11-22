# Диаграммы vocal-ai-speech-analytics-tools (исходники)

Доска: https://miro.com/app/board/uXjVENAqLog=/

## 1. Domain Entity Interaction

```mermaid
flowchart LR
    subgraph query_vo [Value objects запроса]
        CF[CallFilter]
        EK([EmployeeKey])
        AS[AggregationSpec]
        DM([Dimension / Measure])
        SS[SearchSpec]
        CS[CallSectionsSpec]
        FE[FilterEcho]
        OS[OrgSnapshot]
        CF --> EK
        AS --> DM
    end
    PORT[[CallAnalyticsQueryPort]]
    subgraph data [Данные: агрегаты и справочники]
        CALL[Call]
        RP[ReferenceProject]
        MET[Metric]
        TAG[Tag / TagValue]
        ST[SummaryType]
    end
    CF --> PORT
    AS --> PORT
    SS --> PORT
    CS --> PORT
    OS -. отделы .-> PORT
    PORT -. read only .-> CALL & RP & MET & TAG & ST
    PORT --> FE
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    ASSIST[модуль assistant]
    subgraph vocal [модуль vocal-ai]
        TOOLS[Тулы: lookup / aggregate / search_calls / get_call]
        UC[Analytics use cases]
        QP[CallAnalyticsQueryPort]
        OP[OrgStructurePort]
    end
    PG[(PostgreSQL: звонки, справочники, FTS)]
    subgraph auth [модуль auth]
        LE[ListEmployeesUseCase]
        LD[ListDepartmentsUseCase]
    end
    VAPI[VocalAI API]
    ASSIST -->|tool call, sync| TOOLS --> UC
    UC --> QP -->|READ ONLY, statement_timeout| PG
    UC --> OP --> LE & LD
    UC -. не вызывается .-x VAPI
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant M as Модель (assistant)
    participant T as vocal_ai_aggregate
    participant A as AggregateCallsUseCase
    participant R as ResolveCallFilterUseCase
    participant O as OrgStructurePort
    participant Q as SlonikCallAnalyticsRepository
    participant B as ToolResponseBudget

    M->>T: filter + groupBy + measures
    T->>T: zod (enum измерений и показателей)
    T->>A: execute(input, spec)
    A->>R: execute(input)
    alt ФИО неоднозначно / не найдено
        R-->>T: ambiguous / not_found + кандидаты
    else отдел в фильтре, оргструктура пуста
        R-->>T: org_structure_missing
    else ok
        R-->>A: CallFilter + FilterEcho
        opt отдел в фильтре или groupBy
            A->>O: snapshot()
        end
        A->>Q: aggregate(filter, spec, org)
        alt statement_timeout
            Q-->>T: ошибка «сузьте период»
        else
            Q-->>A: rows, totals, totalRows
            A-->>T: AggregateResult
        end
    end
    T->>B: fit(result, maxChars)
    B-->>M: компактный JSON (truncated, total, hint, echo)
```
