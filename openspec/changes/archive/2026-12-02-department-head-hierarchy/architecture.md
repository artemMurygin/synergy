# Architecture: department-head-hierarchy

## Scope
Backend-модуль `auth` (иерархия подчинения, увольнение, карточка сотрудника, admin API, загрузка из файла) и генератор сида. В портале меняется только схема сотрудника: экраны не меняются, а начальник в портале сейчас не показывается.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `Department` (`domain/department.ts`) | existing | да | `id`, `name`, `parentId?`, `headUserId?` | Узел дерева отделов; руководитель отдела теперь единственный источник подчинения |
| `EmployeeProfile` (`domain/employee-profile.ts`) | existing, изменяется | да | `userId`, `name`, `departmentId?`, `position?`, `email?`, `scrmEmployeeId?`; **удаляется `managerId`** | Профиль сотрудника без хранимого начальника |
| `User` (`domain/user.ts`) | existing | да | `id`, `login`, `isActive`, `roleIds` | Без изменений; деактивация — точка снятия руководства |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты |
|---|---|---|---|
| Department | `Department` | `DepartmentName` | Родитель существует, не сам отдел, без циклов; имя уникально у родителя (без изменений) |
| EmployeeProfile | `EmployeeProfile` | `PersonName`, `Email` | Инвариантов начальника больше нет (нет `MANAGER_CYCLE`, «сам себе») |

### Value Objects
| Name | Поля | Почему VO |
|---|---|---|
| `ManagerRef` (`domain/employee-view.ts`) | `id`, `fullName` | existing; вычисленный начальник в карточке, только для чтения |

### Services
| Service | Слой | Ответственность |
|---|---|---|
| `HierarchyQuery` (`domain/ports/hierarchy-query.port.ts`) | domain (порт) | `subordinatesOf` — поддерево отделов, которыми руководит пользователь; `departmentMembers` — без изменений; **`managerChain` удаляется** |
| `SlonikHierarchyQuery` (`infrastructure/slonik-hierarchy.query.ts`) | infrastructure | Рекурсивный CTE по `auth_departments` (`head_user_id` → дочерние по `parent_id`) → профили |
| `DepartmentRepository` (`domain/ports/department-repository.port.ts`) | domain (порт) | **new** `clearHeadOf(userId)` — снять пользователя с руководства всеми отделами |
| `SlonikDepartmentRepository` (`infrastructure/slonik-department.repository.ts`) | infrastructure | Реализация `clearHeadOf` одним `UPDATE` |
| `UserProfileRepository` (`domain/ports/user-profile-repository.port.ts`) | domain (порт) | **удаляются** `setManager`, `clearManagerOfSubordinates` |
| `SlonikUserProfileRepository` (`infrastructure/slonik-user-profile.repository.ts`) | infrastructure | Без `manager_id` в чтении и записи |
| `SlonikEmployeeQuery` (`infrastructure/slonik-employee.query.ts`) | infrastructure | Начальник через `LEFT JOIN LATERAL` (обход вверх от отдела, первый `head_user_id ≠ user_id`) |
| `DismissEmployeeUseCase` (`application/dismiss-employee.use-case.ts`) | application | Деактивация + `departments.clearHeadOf(userId)` в одной транзакции вместо `clearManagerOfSubordinates` |
| `CreateEmployeeUseCase`, `UpdateEmployeeProfileUseCase` (`application/create-employee.use-case.ts`, `update-employee-profile.use-case.ts`) | application | Без `managerId` во входе и без вызова назначения начальника |
| `SetEmployeeManagerUseCase` (`application/set-employee-manager.use-case.ts`) | application | **удаляется** вместе со spec |
| `SeedDirectoryUseCase` (`application/seed-users.use-case.ts`) | application | Без поля `manager`, проверок начальника и шага `setManager` |
| `AccessScopeResolver` (`application/access-scope-resolver.ts`) | application | Без изменений кода: область `subordinates` меняется через `HierarchyQuery` |

### Method Signatures
| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `HierarchyQuery.subordinatesOf` | `userId: string, maxDepth: number` | `Promise<string[]>` | Сигнатура прежняя; сотрудники поддерева отделов, где `userId` — руководитель, без него самого; ≤ 5000 id |
| `HierarchyQuery.departmentMembers` | `userId: string` | `Promise<string[]>` | Без изменений |
| `DepartmentRepository.clearHeadOf` | `userId: string` | `Promise<void>` | `head_user_id = NULL` у всех отделов пользователя; в транзакции вызывающего |
| `EmployeeQuery.findById` / `list` (`domain/ports/employee-query.port.ts`) | без изменений | `EmployeeView` | `managerId`/`manager` вычисляются, а не читаются из профиля |
| `DismissEmployeeUseCase.execute` | `userId: string` | `Promise<EmployeeView>` | Дополнительно снимает руководство отделами |

### Удаляемое
- Миграция `backend/db/migrations/056_drop_profile_manager.sql`: удаляет индекс `auth_user_profiles_manager_idx` и колонку `manager_id`.
- Ошибки `ManagerCycleError` (`MANAGER_CYCLE`) и `ManagerInvalidError` (`MANAGER_INVALID`) в `domain/errors.ts` и их маппинг в `interface/auth-error-status.ts`.
- `managerId` в `createEmployeeSchema` / `updateEmployeeSchema` (`interface/http/admin.schemas.ts`). В ответе `managerId` и `manager` остаются.
- `manager` в `employeeSchema` (`application/seed-users.cli.ts`).
- Генератор `backend/scripts/build-employees-seed.mjs`: вывод `manager`, правило «manager только без руководителя»; секция overrides `managers` становится ошибкой с подсказкой. В `backend/db/seeds/employees.overrides.json` секция `managers` удаляется, `employees.json` пересобирается.

---

## Frontend — UI Model

### Pages
Без изменений.

### Features
| Feature | Статус | Публичный API | model/ | Назначение |
|---|---|---|---|---|
| `employees` | existing | без изменений | `employees.schema.ts`: убрать `managerId` из входов создания и изменения; `managerId` и `manager` в ответе остаются необязательными | Контракт с admin API |

### UI-компоненты
Без изменений: `ManagerSelect` отменён (задача 17.3 `roles-and-access-control`).

### Hooks
Без изменений.

### Паттерны
Не применимы: UI не меняется.

---

## Diagrams
По решению пользователя диаграммы Miro не делаются; ниже ASCII-схемы.

### 1. Domain Entity Interaction
```
Department ──parent_id──▶ Department (корень: parent_id = null)
    │ head_user_id (0..1)
    ▼
  User ◀──user_id── EmployeeProfile ──department_id──▶ Department

Начальник(X)    = первый вверх от X.department, где head ≠ X
Подчинённые(R)  = профили в поддереве отделов, где head = R, кроме R
```

### 2. External Modules Interaction
```
tasks, transcription, agents ──▶ AccessScopeResolver (auth, фасад) ──▶ HierarchyQuery ──▶ PostgreSQL
admin API (portal) ──▶ auth use cases ──▶ DepartmentRepository / EmployeeQuery ──▶ PostgreSQL
scripts/seed-users.mjs ──▶ SeedDirectoryUseCase ──▶ репозитории auth
```
Внешних систем нет; другие модули видят изменение только через состав `OwnerScope`.

### 3. Layer Interaction
```
POST /admin/employees/:id/dismiss
  AdminEmployeesController ─▶ DismissEmployeeUseCase
      ActiveAdminGuard.run (tx):
          users.findByIdForUpdate → sessions.revokeAllForUser → users.setActive(false)
          departments.clearHeadOf(userId)      ← new (было profiles.clearManagerOfSubordinates)
          отмена открытой заявки на сброс пароля
  ─▶ EmployeeQuery.findById ─▶ EmployeeResponse (manager вычислен LATERAL)

GET /tasks (область subordinates)
  TasksController ─▶ use case ─▶ AccessScopeResolver.resolve
      ─▶ HierarchyQuery.subordinatesOf (CTE по auth_departments) ─▶ OwnerScope ─▶ WHERE owner = ANY($ids)
```

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
