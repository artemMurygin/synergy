/** Каркас редактора каталога: вход, «Нет доступа», разделы, SaveStatus, тосты и баннер конфликта. */
import {
    getAccessToken,
    hasCatalogEdit,
    login,
    logout,
    refreshAccessToken,
    restoreSession,
} from './auth.js';
import { createApiClient } from './api.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Иконки lucide: список элементов `[тег, атрибуты]`. */
const ICONS = {
    'circle-alert': [
        ['circle', { cx: 12, cy: 12, r: 10 }],
        ['line', { x1: 12, x2: 12, y1: 8, y2: 12 }],
        ['line', { x1: 12, x2: 12.01, y1: 16, y2: 16 }],
    ],
    'circle-check': [
        ['circle', { cx: 12, cy: 12, r: 10 }],
        ['path', { d: 'm9 12 2 2 4-4' }],
    ],
    'loader-circle': [['path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' }]],
    'triangle-alert': [
        ['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
        ['line', { x1: 12, x2: 12, y1: 9, y2: 13 }],
        ['line', { x1: 12, x2: 12.01, y1: 17, y2: 17 }],
    ],
    'log-out': [
        ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
        ['polyline', { points: '16 17 21 12 16 7' }],
        ['line', { x1: 21, x2: 9, y1: 12, y2: 12 }],
    ],
    lock: [
        ['rect', { width: 18, height: 11, x: 3, y: 11, rx: 2, ry: 2 }],
        ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
    ],
    eye: [
        ['path', { d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0' }],
        ['circle', { cx: 12, cy: 12, r: 3 }],
    ],
};

function iconNode(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of ICONS[name] ?? []) {
        const node = document.createElementNS(SVG_NS, tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
        svg.append(node);
    }
    return svg;
}

function setIcon(host, name) {
    host.replaceChildren(iconNode(name));
}

function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const $ = (id) => document.getElementById(id);

const SECTIONS = [
    { id: 'programs', title: 'Программы', load: () => import('./records-grid.js'), mount: 'mountRecordsGrid', options: { kind: 'program' } },
    { id: 'courses', title: 'Курсы', load: () => import('./records-grid.js'), mount: 'mountRecordsGrid', options: { kind: 'course' } },
    { id: 'organisations', title: 'Организации', load: () => import('./organisations-grid.js'), mount: 'mountOrganisationsGrid', options: {} },
    { id: 'qualification', title: 'Квалификация', load: () => import('./qualification-grid.js'), mount: 'mountQualificationGrid', options: {} },
    { id: 'dictionaries', title: 'Справочники', load: () => import('./dictionaries-grid.js'), mount: 'mountDictionariesGrid', options: {} },
];

const VIEWS = ['view-login', 'view-noaccess', 'view-app'];

function showView(id) {
    for (const view of VIEWS) $(view).hidden = view !== id;
}

// ---- Тосты, SaveStatus, баннер конфликта ------------------------------------------------------

const TOAST_MS = 7000;

export function showToast(title, lines = []) {
    const toast = make('div', 'toast');
    toast.append(make('span', 'icon icon-alert'));
    setIcon(toast.firstChild, 'circle-alert');
    const body = make('div', 'toast-body');
    body.append(make('div', 'toast-title', title));
    for (const line of lines) body.append(make('div', 'toast-line', line));
    const close = make('button', 'toast-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть');
    const dismiss = () => toast.remove();
    close.addEventListener('click', dismiss);
    toast.append(body, close);
    $('toasts').append(toast);
    setTimeout(dismiss, TOAST_MS);
    return toast;
}

const SAVE_STATES = {
    saved: { icon: 'circle-check', text: 'Все изменения сохранены' },
    saving: { icon: 'loader-circle', text: 'Сохраняем…' },
    unsaved: { icon: 'circle-alert', text: 'Правка не сохранена' },
    error: { icon: 'circle-alert', text: 'Не удалось сохранить' },
};

export function createSaveStatus(root) {
    const iconHost = root.querySelector('[data-slot="icon"]');
    const textHost = root.querySelector('[data-slot="text"]');
    const set = (state) => {
        const spec = SAVE_STATES[state];
        root.dataset.state = state;
        setIcon(iconHost, spec.icon);
        iconHost.classList.toggle('icon-spin', state === 'saving');
        textHost.textContent = spec.text;
    };
    set('saved');
    return { set };
}

export function describeConflict(error) {
    const entity = error.entity && typeof error.entity === 'object' ? error.entity : {};
    const subject = typeof entity.sourceId === 'string' ? entity.sourceId : 'Запись';
    const author =
        typeof entity.updatedBy === 'string' && entity.updatedBy !== ''
            ? entity.updatedBy
            : 'другой пользователь';
    return {
        title: `${subject} только что изменил ${author}`,
        body: 'Ваша правка не сохранена. Показана актуальная версия записи, внесите правку ещё раз.',
    };
}

function fieldErrorLines(error) {
    const lines = Object.entries(error.fieldErrors ?? {}).map(([field, message]) => `${field}: ${message}`);
    return lines.length > 0 ? lines : [error.message];
}

// ---- Состояние приложения ---------------------------------------------------------------------

let me = null;
let api = null;
let saveStatus = null;
let active = null;
let activeSection = null;
const counts = new Map();

function clearConflict() {
    $('conflict').hidden = true;
}

function showConflict(error) {
    const { title, body } = describeConflict(error);
    $('conflict-title').textContent = title;
    $('conflict-body').textContent = body;
    $('conflict').hidden = false;
}

/** Единая обработка ошибок API для всех разделов; возвращает `fieldErrors` для подсветки ячеек. */
function handleError(error) {
    if (error && error.name === 'ApiError') {
        if (error.status === 401) {
            enterLogin();
            return {};
        }
        saveStatus.set('error');
        if (error.status === 400) {
            showToast('Проверьте значения', fieldErrorLines(error));
            return error.fieldErrors ?? {};
        }
        if (error.status === 409 && error.code === 'CATALOG_EDIT_CONFLICT') {
            saveStatus.set('unsaved');
            showConflict(error);
            return {};
        }
        showToast(error.message || 'Не удалось выполнить действие');
        return {};
    }
    saveStatus.set('error');
    showToast('Нет связи с сервером', ['Проверьте соединение и повторите действие.']);
    return {};
}

/** Оборачивает запрос правки: «Сохраняем…» -> «Сохранено» или ошибка. */
async function track(work) {
    saveStatus.set('saving');
    try {
        const result = await work();
        saveStatus.set('saved');
        clearConflict();
        return result;
    } catch (error) {
        const fieldErrors = handleError(error);
        if (error && typeof error === 'object') error.handledFieldErrors = fieldErrors;
        throw error;
    }
}

const ui = {
    saveStatus: { set: (state) => saveStatus.set(state) },
    track,
    handleError,
    toast: showToast,
    showConflict,
    clearConflict,
    setCount(sectionId, value) {
        counts.set(sectionId, value);
        renderTabs();
    },
};

function renderTabs() {
    const nav = $('tabs');
    nav.replaceChildren();
    for (const section of SECTIONS) {
        const tab = make('button', 'tab');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(section.id === activeSection));
        tab.append(make('span', undefined, section.title));
        if (counts.has(section.id)) tab.append(make('span', 'tab-count', String(counts.get(section.id))));
        tab.addEventListener('click', () => void openSection(section.id));
        nav.append(tab);
    }
}

let sectionToken = 0;

async function openSection(id) {
    const section = SECTIONS.find((item) => item.id === id);
    if (!section) return;
    const token = ++sectionToken;
    if (active && typeof active.destroy === 'function') active.destroy();
    active = null;
    activeSection = id;
    renderTabs();
    clearConflict();
    saveStatus.set('saved');
    const host = $('section');
    const toolbar = $('section-toolbar');
    host.replaceChildren();
    toolbar.replaceChildren();
    try {
        const module = await section.load();
        if (token !== sectionToken) return;
        const dictionaries =
            id === 'programs' || id === 'courses' ? await api.getDictionaries() : undefined;
        if (token !== sectionToken) return;
        active =
            (await module[section.mount](host, { ...section.options, api, dictionaries, ui, toolbar, sectionId: id })) ??
            null;
    } catch (error) {
        if (token !== sectionToken) return;
        if (error && error.name === 'ApiError') {
            handleError(error);
        } else {
            host.append(make('div', 'section-note', 'Раздел пока недоступен.'));
        }
    }
}

// ---- Экраны входа и доступа -------------------------------------------------------------------

function setLoginAlert(title, text) {
    $('login-alert').hidden = title === null;
    $('login-alert-title').textContent = title ?? '';
    $('login-alert-text').textContent = text ?? '';
}

function loginErrorMessage(error) {
    if (error && error.status === 401) {
        return ['Неверный логин или пароль', 'Проверьте раскладку и Caps Lock и попробуйте снова.'];
    }
    if (error && error.status === 429) {
        return ['Слишком много попыток', 'Подождите немного и попробуйте снова.'];
    }
    if (error && typeof error.status === 'number') {
        return ['Не удалось войти', 'Сервер ответил ошибкой, попробуйте позже.'];
    }
    return ['Нет связи с сервером', 'Проверьте соединение и попробуйте снова.'];
}

function enterLogin() {
    me = null;
    api = null;
    if (active && typeof active.destroy === 'function') active.destroy();
    active = null;
    sectionToken += 1;
    setLoginAlert(null);
    $('login-form').reset();
    showView('view-login');
    $('login-name').focus();
}

function enterNoAccess(user) {
    const name = user.fullName || user.login || 'пользователь';
    $('noaccess-text').textContent =
        `Вы вошли как ${name}. Чтобы править каталог, попросите администратора выдать вам роль с правом «Просмотр и правка каталога программ и курсов».`;
    showView('view-noaccess');
}

function enterApp(user) {
    me = user;
    api = createApiClient({ getToken: getAccessToken, refresh: refreshAccessToken });
    $('user-name').textContent = user.fullName || user.login || '';
    showView('view-app');
    void openSection(activeSection ?? SECTIONS[0].id);
}

function route(user) {
    if (user === null) enterLogin();
    else if (hasCatalogEdit(user)) enterApp(user);
    else enterNoAccess(user);
}

async function onLoginSubmit(event) {
    event.preventDefault();
    const loginName = $('login-name').value.trim();
    const password = $('login-password').value;
    if (loginName === '' || password === '') {
        setLoginAlert('Введите логин и пароль', 'Оба поля обязательны.');
        return;
    }
    const submit = $('login-submit');
    submit.disabled = true;
    submit.textContent = 'Входим…';
    setLoginAlert(null);
    try {
        route(await login(loginName, password));
    } catch (error) {
        const [title, text] = loginErrorMessage(error);
        setLoginAlert(title, text);
    } finally {
        submit.disabled = false;
        submit.textContent = 'Войти';
    }
}

async function onLogout() {
    await logout();
    activeSection = null;
    enterLogin();
}

function wire() {
    for (const host of document.querySelectorAll('[data-icon]')) setIcon(host, host.dataset.icon);
    saveStatus = createSaveStatus($('save-status'));
    $('login-form').addEventListener('submit', (event) => void onLoginSubmit(event));
    $('logout').addEventListener('click', () => void onLogout());
    $('noaccess-switch').addEventListener('click', () => void onLogout());
    $('conflict-dismiss').addEventListener('click', clearConflict);
    $('login-eye').addEventListener('click', () => {
        const input = $('login-password');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        $('login-eye').setAttribute('aria-pressed', String(show));
        $('login-eye').setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    });
}

async function boot() {
    wire();
    try {
        route(await restoreSession());
    } catch {
        enterLogin();
        setLoginAlert('Нет связи с сервером', 'Проверьте соединение и попробуйте снова.');
    }
}

void boot();
