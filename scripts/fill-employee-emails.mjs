#!/usr/bin/env node
/**
 * Проставляет email сотрудникам портала, у которых он пустой, по данным passwords.json.
 *
 * Работает через API портала (PATCH /admin/employees/:id), как форма сотрудника:
 * сервер сам проверяет формат и уникальность адреса (409 EMAIL_TAKEN).
 *
 * По умолчанию — пробный запуск: только показывает, что изменит. Запись — с флагом --apply.
 *
 * Запуск (из корня репозитория):
 *   ADMIN_LOGIN=admin node scripts/fill-employee-emails.mjs            # пробный, пароль спросит
 *   ADMIN_LOGIN=admin node scripts/fill-employee-emails.mjs --apply    # запись
 *
 * Переменные окружения:
 *   API_URL         адрес backend (по умолчанию https://api-kd-ai-agents.synergy.ru)
 *   ADMIN_LOGIN     логин администратора
 *   ADMIN_PASSWORD  пароль администратора (если не задан — спросит в терминале, ввод скрыт)
 *   ACCESS_TOKEN    вместо логина и пароля можно передать готовый access token
 *
 * Флаги:
 *   --apply         записать изменения (без него — пробный запуск)
 *   --file=<путь>   файл с сотрудниками (по умолчанию passwords.json в корне репозитория)
 *
 * Что делает с каждой записью файла:
 *   - запрашивает сотрудника по userId и сверяет логин: не совпал — пропуск, ничего не меняет;
 *   - уволенных пропускает;
 *   - если email на портале уже заполнен — не трогает (если отличается от файла, пишет в отчёт);
 *   - если пустой — ставит email из файла (а если в файле его нет — login@synergy.ru).
 * Пароли из файла не читаются и не выводятся.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_URL = (process.env.API_URL ?? 'https://api-kd-ai-agents.synergy.ru').replace(/\/+$/, '');
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FILE = resolve(args.find((a) => a.startsWith('--file='))?.slice('--file='.length) ?? `${ROOT}/passwords.json`);
const DOMAIN = 'synergy.ru';

let token = process.env.ACCESS_TOKEN ?? null;

function askHidden(question) {
    return new Promise((resolvePromise) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
        rl._writeToOutput = (s) => {
            if (s.includes(question)) rl.output.write(s);
        };
        rl.question(question, (answer) => {
            rl.close();
            process.stdout.write('\n');
            resolvePromise(answer);
        });
    });
}

async function login() {
    const loginName = process.env.ADMIN_LOGIN;
    if (!loginName) throw new Error('Задайте ADMIN_LOGIN (или ACCESS_TOKEN).');
    const password = process.env.ADMIN_PASSWORD ?? (await askHidden(`Пароль для ${loginName}: `));
    const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'desktop' },
        body: JSON.stringify({ login: loginName, password }),
    });
    if (!res.ok) throw new Error(`Вход не удался: HTTP ${res.status} ${await errorCode(res)}`);
    const body = await res.json();
    if (body.mustChangePassword) throw new Error('Администратору нужно сменить пароль на портале, затем повторить.');
    token = body.accessToken;
}

async function errorCode(res) {
    try {
        const body = await res.json();
        return body.code ?? body.error ?? body.message ?? '';
    } catch {
        return '';
    }
}

/** Запрос с токеном; при 401 один раз входит заново (access token живёт недолго). */
async function api(method, path, body) {
    for (let attempt = 0; attempt < 2; attempt++) {
        if (!token) await login();
        const res = await fetch(`${API_URL}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        if (res.status === 401 && attempt === 0 && !process.env.ACCESS_TOKEN) {
            token = null;
            continue;
        }
        return res;
    }
}

function normEmail(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function main() {
    const data = JSON.parse(await readFile(FILE, 'utf8'));
    const people = Array.isArray(data) ? data : data.passwords;
    if (!Array.isArray(people)) throw new Error(`В ${FILE} нет списка сотрудников (ожидался массив passwords).`);

    console.log(`API: ${API_URL}`);
    console.log(`Файл: ${FILE} (${people.length} записей)`);
    console.log(APPLY ? 'Режим: ЗАПИСЬ\n' : 'Режим: пробный (ничего не меняется). Для записи добавьте --apply\n');

    if (!token) await login();

    const report = { updated: [], wouldUpdate: [], alreadySet: [], differs: [], loginMismatch: [], notFound: [], dismissed: [], failed: [] };

    for (const [index, person] of people.entries()) {
        const { userId, login: fileLogin } = person;
        const label = `${fileLogin} (${person.fullName ?? userId})`;
        if (process.stdout.isTTY) process.stdout.write(`\r${index + 1}/${people.length}`);

        if (!userId || !fileLogin) {
            report.failed.push({ label, reason: 'в файле нет userId или login' });
            continue;
        }
        const targetEmail = normEmail(person.email) || `${fileLogin.trim().toLowerCase()}@${DOMAIN}`;

        const getRes = await api('GET', `/admin/employees/${encodeURIComponent(userId)}`);
        if (getRes.status === 404) {
            report.notFound.push({ label });
            continue;
        }
        if (!getRes.ok) {
            report.failed.push({ label, reason: `GET HTTP ${getRes.status} ${await errorCode(getRes)}` });
            continue;
        }
        const employee = await getRes.json();

        if (normEmail(employee.login) !== normEmail(fileLogin)) {
            report.loginMismatch.push({ label, prodLogin: employee.login });
            continue;
        }
        if (employee.isActive === false) {
            report.dismissed.push({ label });
            continue;
        }
        const current = normEmail(employee.email);
        if (current) {
            if (current === targetEmail) report.alreadySet.push({ label });
            else report.differs.push({ label, prod: employee.email, file: targetEmail });
            continue;
        }

        if (!APPLY) {
            report.wouldUpdate.push({ label, email: targetEmail });
            continue;
        }
        const patchRes = await api('PATCH', `/admin/employees/${encodeURIComponent(userId)}`, { email: targetEmail });
        if (patchRes.ok) {
            const saved = await patchRes.json();
            report.updated.push({ label, email: saved.email });
        } else {
            report.failed.push({ label, email: targetEmail, reason: `PATCH HTTP ${patchRes.status} ${await errorCode(patchRes)}` });
        }
    }
    process.stdout.write(process.stdout.isTTY ? '\n\n' : '\n');

    const section = (title, rows, format) => {
        console.log(`${title}: ${rows.length}`);
        for (const row of rows) console.log(`  - ${format(row)}`);
    };
    if (APPLY) section('Обновлено', report.updated, (r) => `${r.label} -> ${r.email}`);
    else section('Будет обновлено', report.wouldUpdate, (r) => `${r.label} -> ${r.email}`);
    console.log(`Email уже заполнен и совпадает: ${report.alreadySet.length}`);
    section('Email на портале отличается от файла (не трогаю)', report.differs, (r) => `${r.label}: портал ${r.prod}, файл ${r.file}`);
    section('Логин не совпал с порталом (пропуск)', report.loginMismatch, (r) => `${r.label}: на портале ${r.prodLogin}`);
    section('Не найдены на портале', report.notFound, (r) => r.label);
    section('Уволены (пропуск)', report.dismissed, (r) => r.label);
    section('Ошибки', report.failed, (r) => `${r.label}${r.email ? ` -> ${r.email}` : ''}: ${r.reason}`);

    const reportPath = resolve(ROOT, `fill-employee-emails-report-${APPLY ? 'apply' : 'dry-run'}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await writeFile(reportPath, JSON.stringify({ apiUrl: API_URL, apply: APPLY, at: new Date().toISOString(), ...report }, null, 2));
    console.log(`\nОтчёт: ${reportPath}`);
    if (report.failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
    console.error(`\nОшибка: ${error.message}`);
    process.exit(1);
});
