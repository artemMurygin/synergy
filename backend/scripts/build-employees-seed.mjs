// Builds the seed file {departments, users} (format: db/seeds/users.example.json) from the HR
// export. Usage:
//   node scripts/build-employees-seed.mjs --main <employees.xlsx> [--emails <emails.xlsx>] [--out db/seeds/employees.json]
// --main: sheet 1 has the columns Сотрудник, Руководитель ФИО, Подразделение, Должность, Роль,
//   SCRM_ID, LOGIN, EMAIL; sheet 2 (optional) is the SCRM directory with EMPLOYEES,
//   id_empl_scrm, LOGIN, used to fill #N/A logins and ids.
// --emails: a sheet with the columns Сотрудник and «...Email» (EMAIL in --main is often #NAME?).
// Departments form a tree from the paths in «Подразделение» (name = last segment, `parent` = id of
// the path one level up, `id` = stable UUID of the full path); heads are derived from the «Руководитель ФИО» links (used only to find heads, the file has no `manager`); `position` is the «Роль»
// column; `head` is a user id (stable UUID of the login); an employee's manager follows from the department tree.
// Manual corrections come from db/seeds/employees.overrides.json (see backend/README.md).
// Warnings go to stderr, the file is written only when there are no errors.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import ExcelJS from 'exceljs';

const ROOTS = ['Коммерческий департамент', 'Воронежский филиал', 'Ярославский филиал', 'Исполнительная дирекция'];
const ORPHAN_PARENT = 'Коммерческий департамент';
const USER_ID_NAMESPACE = 'synergy-employees-seed';
const DEPARTMENT_ID_NAMESPACE = 'synergy-employees-seed-department';
/** Name-based UUID (v5 layout over SHA-1) of `namespace:name`. */
const nameUuid = (namespace, name) => {
    const hex = createHash('sha1').update(`${namespace}:${name}`).digest('hex');
    const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
};
/** Stable user id from the lower-cased login. */
const userId = (login) => nameUuid(USER_ID_NAMESPACE, login.toLowerCase());
/** Stable department id from its full path; the namespace differs from users, so ids never collide. */
const departmentId = (path) => nameUuid(DEPARTMENT_ID_NAMESPACE, path);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TRANSLIT = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};
const translit = (text) =>
    [...text.toLowerCase()].map((char) => TRANSLIT[char] ?? char).join('');

function argument(name) {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? undefined : process.argv[index + 1];
}

const cellText = (value) => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
        if (value.richText) return value.richText.map((part) => part.text).join('');
        if (value.error) return '';
        return String(value.text ?? value.result ?? '');
    }
    return String(value);
};
const clean = (value) => cellText(value).replace(/\s+/g, ' ').trim();
const isNa = (value) => value === '' || value.startsWith('#');
/** Key for matching people across sheets: ё = е, case and spaces ignored, trailing number dropped. */
const personKey = (name) => name.replace(/ё/gi, 'е').replace(/\s+\d+$/, '').toLowerCase();

async function readSheet(path, index) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(path);
    const sheet = workbook.worksheets[index];
    if (sheet === undefined) return [];
    const rows = [];
    let header;
    sheet.eachRow((row, number) => {
        const cells = row.values.slice(1).map(clean);
        if (number === 1) header = cells;
        else if (cells.some((cell) => cell !== '')) {
            rows.push(Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])));
        }
    });
    return rows;
}

function splitName(fullName) {
    const parts = fullName.replace(/\s+\d+$/, '').split(' ');
    const [lastName, firstName, ...rest] = parts;
    return { lastName, firstName, ...(rest.length > 0 ? { middleName: rest.join(' ') } : {}) };
}

function normalizeDepartment(path) {
    const segments = path.split('/').map((segment) => segment.trim()).filter(Boolean);
    if (segments.length > 0 && !ROOTS.includes(segments[0])) segments.unshift(ORPHAN_PARENT);
    return segments.join('/');
}

const mainPath = argument('main');
const emailsPath = argument('emails');
const outPath = argument('out') ?? 'db/seeds/employees.json';
const overridesPath = argument('overrides') ?? 'db/seeds/employees.overrides.json';
const overrides = existsSync(overridesPath)
    ? JSON.parse(readFileSync(overridesPath, 'utf8'))
    : { departmentMoves: [] };
if (mainPath === undefined) {
    process.stderr.write('Usage: node scripts/build-employees-seed.mjs --main <xlsx> [--emails <xlsx>] [--out <json>]\n');
    process.exit(1);
}

const warnings = [];
const errors = [];
const source = await readSheet(mainPath, 0);
const scrmDirectory = await readSheet(mainPath, 1);
const emailRows = emailsPath === undefined ? [] : await readSheet(emailsPath, 0);

const scrmByPerson = new Map();
for (const row of scrmDirectory) {
    const name = row.EMPLOYEES;
    if (!name || isNa(row.LOGIN ?? '')) continue;
    const key = personKey(name);
    scrmByPerson.set(key, [...(scrmByPerson.get(key) ?? []), row]);
}
const emailColumn = emailRows.length > 0 ? Object.keys(emailRows[0]).find((c) => /email/i.test(c)) : undefined;
const emailByPerson = new Map();
for (const row of emailRows) {
    const email = emailColumn === undefined ? '' : row[emailColumn];
    if (EMAIL_RE.test(email)) emailByPerson.set(personKey(row['Сотрудник']), email);
}

// Pass 1: people with login, SCRM id and e-mail.
const people = [];
for (const row of source) {
    const fullName = row['Сотрудник'];
    const key = personKey(fullName);
    let login = isNa(row.LOGIN) ? '' : row.LOGIN;
    let scrmId = isNa(row.SCRM_ID) ? '' : row.SCRM_ID;
    const email = EMAIL_RE.test(row.EMAIL ?? '') ? row.EMAIL : (emailByPerson.get(key) ?? '');
    if (login === '') {
        const matches = scrmByPerson.get(key) ?? [];
        if (matches.length === 1) {
            login = matches[0].LOGIN;
            scrmId = scrmId || matches[0].id_empl_scrm;
            warnings.push(`${fullName}: login ${login} and SCRM id ${scrmId} taken from the SCRM directory`);
        } else if (email !== '') {
            login = email.split('@')[0];
            warnings.push(`${fullName}: login ${login} taken from e-mail, no SCRM id`);
        } else {
            const { lastName, firstName } = splitName(fullName);
            const initial = translit(firstName.charAt(0)).charAt(0).toUpperCase();
            const surname = translit(lastName);
            login = `${initial}${surname.charAt(0).toUpperCase()}${surname.slice(1)}`;
            warnings.push(`${fullName}: GENERATED login ${login}, no SCRM id and no e-mail — check it`);
        }
    }
    people.push({
        key,
        fullName,
        managerName: row['Руководитель ФИО'],
        sourceManagerName: row['Руководитель ФИО'],
        department: normalizeDepartment(row['Подразделение']),
        sourceDepartment: row['Подразделение'],
        position: row['Должность'],
        role: row['Роль'],
        login,
        scrmId,
        email,
    });
}

const byKey = new Map();
const logins = new Map();
for (const person of people) {
    if (byKey.has(person.key)) errors.push(`duplicate employee name: ${person.fullName}`);
    byKey.set(person.key, person);
    const login = person.login.toLowerCase();
    if (logins.has(login)) errors.push(`duplicate login ${person.login}: ${logins.get(login)} and ${person.fullName}`);
    logins.set(login, person.fullName);
    if (person.department !== person.sourceDepartment) {
        warnings.push(`${person.fullName}: department «${person.sourceDepartment}» → «${person.department}»`);
    }
}

// The `managers` section is no longer supported: the manager of an employee follows from the department heads.
if (overrides.managers !== undefined) {
    errors.push('overrides: section «managers» is not supported, set the department head in «departmentHeads»');
}

// Pass 2: managers.
for (const person of people) {
    if (person.managerName === null) continue;
    const manager = byKey.get(personKey(person.managerName));
    if (manager === undefined) {
        warnings.push(`${person.fullName}: manager «${person.managerName}» is not in the table, left empty`);
    } else if (manager !== person) {
        person.manager = manager;
    }
}

// A path without a root that matches no one else's department (e.g. «Колл-центр 1/Отдел продаж 9»
// when that department exists only under «Колл-центр 4») goes to the manager's department if
// its last segment is the same.
const regularPaths = new Set(people.filter((p) => p.department === p.sourceDepartment).map((p) => p.department));
for (const person of people) {
    if (person.department === person.sourceDepartment || regularPaths.has(person.department)) continue;
    const leaf = person.department.slice(person.department.lastIndexOf('/') + 1);
    const target = person.manager?.department;
    if (target && target !== person.department && target.endsWith(`/${leaf}`)) {
        warnings.push(`${person.fullName}: department «${person.department}» does not exist, moved to the manager's «${target}»`);
        person.department = target;
    }
}

// Manual corrections from the overrides file: the department `from` with its subtree gets the new
// full path `to` (move, rename or dropping a level). Moves apply in the file order.
for (const move of overrides.departmentMoves ?? []) {
    let moved = 0;
    for (const person of people) {
        if (person.department !== move.from && !person.department.startsWith(`${move.from}/`)) continue;
        person.department = `${move.to}${person.department.slice(move.from.length)}`;
        moved += 1;
    }
    if (moved === 0) errors.push(`overrides: department «${move.from}» has no employees`);
    else warnings.push(`department «${move.from}» → «${move.to}» (overrides, ${String(moved)} employees)`);
}

// Manual corrections from the overrides file: everyone with a role from `roleDepartments`, then
// the people listed in `employeeDepartments` (by full name), go to the given department path.
for (const [role, path] of Object.entries(overrides.roleDepartments ?? {})) {
    const staff = people.filter((p) => p.role === role);
    if (staff.length === 0) errors.push(`overrides: nobody has the role «${role}»`);
    for (const person of staff) person.department = path;
    warnings.push(`role «${role}» → department «${path}» (overrides, ${String(staff.length)} employees)`);
}
for (const [employee, path] of Object.entries(overrides.employeeDepartments ?? {})) {
    const person = byKey.get(personKey(employee));
    if (person === undefined) errors.push(`overrides: employee «${employee}» is not in the table`);
    else {
        warnings.push(`${person.fullName}: department «${person.department}» → «${path}» (overrides)`);
        person.department = path;
    }
}

// Department tree: every prefix of a path is a department named by its last segment, with the
// prefix one level up as the parent. Head of a department with members: the only member who has
// subordinates and whose own manager is outside the department, otherwise the most frequent
// manager of the members. Head of a department without members: the nearest common manager of
// the heads of its child departments (the heads themselves included).
const members = new Map();
for (const person of people) members.set(person.department, [...(members.get(person.department) ?? []), person]);
const subordinates = new Map();
for (const person of people) {
    if (person.manager) subordinates.set(person.manager, (subordinates.get(person.manager) ?? 0) + 1);
}
const paths = new Set();
for (const path of members.keys()) {
    const segments = path.split('/');
    for (let i = 1; i <= segments.length; i += 1) paths.add(segments.slice(0, i).join('/'));
}
const parentPath = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : undefined);
const subtree = (path) =>
    people.filter((p) => p.department === path || p.department.startsWith(`${path}/`));
const chain = (person) => {
    const result = [];
    for (let current = person; current; current = current.manager) result.push(current);
    return result;
};

function headOfStaffed(path, staff) {
    const inside = new Set(staff);
    const leaders = staff.filter((p) => subordinates.has(p) && !(p.manager && inside.has(p.manager)));
    if (leaders.length === 1) return leaders[0];
    const counts = new Map();
    for (const p of staff) if (p.manager) counts.set(p.manager, (counts.get(p.manager) ?? 0) + 1);
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    if (ranked.length > 0 && (ranked.length === 1 || ranked[0][1] > ranked[1][1])) return ranked[0][0];
    warnings.push(`department «${path}»: head is ambiguous, left empty`);
    return undefined;
}

function headOfEmpty(path) {
    const childHeads = [...heads]
        .filter(([child]) => parentPath(child) === path)
        .map(([, head]) => head);
    const [first, ...rest] = (childHeads.length > 0 ? childHeads : subtree(path)).map(chain);
    const common = first.filter((boss) => rest.every((other) => other.includes(boss)));
    if (common.length === 0) warnings.push(`department «${path}» (no own staff): no common manager, head left empty`);
    return common[0];
}

const heads = new Map();
const departmentIds = new Map();
for (const path of [...paths].sort((a, b) => a.localeCompare(b, 'ru'))) {
    departmentIds.set(path, departmentId(path));
}
const departments = [];
const depth = (path) => path.split('/').length;
const headOverrides = new Map(Object.entries(overrides.departmentHeads ?? {}));
for (const [path, headName] of headOverrides) {
    if (!departmentIds.has(path)) errors.push(`overrides: department «${path}» does not exist`);
    if (!byKey.has(personKey(headName))) errors.push(`overrides: head «${headName}» is not in the table`);
}
for (const path of [...departmentIds.keys()].sort((a, b) => depth(b) - depth(a))) {
    const override = headOverrides.get(path);
    if (override !== undefined && byKey.has(personKey(override))) {
        heads.set(path, byKey.get(personKey(override)));
        warnings.push(`department «${path}»: head «${override}» (overrides)`);
        continue;
    }
    const staff = members.get(path);
    const head = staff ? headOfStaffed(path, staff) : headOfEmpty(path);
    if (head) heads.set(path, head);
}
for (const path of departmentIds.keys()) {
    const head = heads.get(path);
    const parent = parentPath(path);
    departments.push({
        id: departmentIds.get(path),
        name: path.slice(path.lastIndexOf('/') + 1),
        ...(parent ? { parent: departmentIds.get(parent) } : {}),
        ...(head ? { head: userId(head.login) } : {}),
    });
}

// Roles from the overrides file: `employeeRoles` maps a full name or a login to the role list.
const rolesByPerson = new Map();
for (const [key, roles] of Object.entries(overrides.employeeRoles ?? {})) {
    const person = byKey.get(personKey(key)) ?? people.find((p) => p.login.toLowerCase() === key.toLowerCase());
    if (person === undefined) errors.push(`overrides: employee «${key}» for roles is not in the table`);
    else {
        rolesByPerson.set(person, roles);
        warnings.push(`${person.fullName}: roles ${roles.join(', ')} (overrides)`);
    }
}

const users = people.map((person) => {
    const roles = rolesByPerson.get(person);
    return {
        id: userId(person.login),
        login: person.login,
        ...splitName(person.fullName),
        departmentId: departmentIds.get(person.department),
        position: person.role,
        ...(person.email ? { email: person.email } : {}),
        ...(person.scrmId ? { scrmEmployeeId: person.scrmId } : {}),
        ...(roles ? { roles } : {}),
    };
});

// Users outside the HR table (e.g. the technical admin): full records, the id comes from the login.
for (const extra of overrides.extraUsers ?? []) {
    if (typeof extra.login !== 'string' || extra.login === '') {
        errors.push('overrides: extra user without a login');
        continue;
    }
    if (extra.id !== undefined) errors.push(`overrides: extra user ${extra.login} must not set an id`);
    if (logins.has(extra.login.toLowerCase())) {
        errors.push(`overrides: extra user ${extra.login} duplicates a login from the table`);
        continue;
    }
    users.push({ id: userId(extra.login), ...extra });
    warnings.push(`extra user ${extra.login} (overrides)`);
}

for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`);
if (errors.length > 0) {
    for (const error of errors) process.stderr.write(`error: ${error}\n`);
    process.exit(1);
}
writeFileSync(outPath, `${JSON.stringify({ departments, users }, null, 2)}\n`);
process.stdout.write(
    `${outPath}: ${String(departments.length)} departments, ${String(users.length)} users, ` +
        `${String(warnings.length)} warnings\n`,
);
