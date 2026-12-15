import { describe, expect, it, vi } from 'vitest';
import type { AgentCapability, AgentCapabilityMode } from '../../../shared/agent-capability';
import { buildOrchestratorPrompt, PROGRAM_LIST_COLUMNS } from './orchestrator-prompt';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';
import { ABBREVIATIONS_PROMPT } from '../../../shared/glossary/abbreviations';

function capability(name: string, mode: AgentCapabilityMode): AgentCapability {
    return {
        name,
        description: `Описание ${name}`,
        mode,
        buildAgent: vi.fn<AgentCapability['buildAgent']>(),
    };
}

describe('buildOrchestratorPrompt', () => {
    it('is in Russian, routes by capability descriptions', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('tasks', 'fork'),
        ]);

        expect(prompt).toMatch(/[а-я]/i);
        expect(prompt).toContain('catalog');
        expect(prompt).toContain('Описание catalog');
        expect(prompt).toContain('Описание tasks');
    });

    describe('abbreviations', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        it('includes the glossary', () => {
            expect(prompt).toContain(ABBREVIATIONS_PROMPT);
        });

        it('answers what an abbreviation means by itself instead of refusing', () => {
            expect(prompt).toMatch(/что означает сокращение[^\n]*отвечай сам по словарю/i);
            expect(prompt).toMatch(/ни к сокращениям из словаря[^.\n]*коротко скажи/i);
        });

        it('spells out abbreviations in the task for the specialist', () => {
            expect(prompt).toMatch(/В поручении специалисту[^.\n]*сокращени[^.\n]*расшифровк/i);
        });

        it('keeps the glossary with spec widgets on', () => {
            expect(
                buildOrchestratorPrompt([capability('catalog', 'isolated')], { specWidgets: true }),
            ).toContain(ABBREVIATIONS_PROMPT);
        });
    });

    describe('recruiting', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('files', 'fork'),
            capability('recruiting', 'fork'),
        ]);

        it('routes resume screening requests to the recruiting specialist', () => {
            expect(prompt).toMatch(/подбор[а-я]* резюме[^.\n]*специалисту по подбору резюме/i);
            expect(prompt).toContain('recruiting');
        });

        it('sends a screenshot of the candidate portrait in such a request to recruiting, not to files', () => {
            expect(prompt).toMatch(/скриншот[^.\n]*портрет[^.\n]*специалисту по подбору резюме/i);
            expect(prompt).toMatch(/не к специалисту по файлам/i);
        });

        it('mentions resume screening in the fallback answer', () => {
            expect(prompt).toMatch(/ни к подбору резюме/i);
        });

        it('keeps the status, cancel and explain follow-ups with the recruiting specialist', () => {
            expect(prompt).toMatch(/статус[^.\n]*отмен[^.\n]*специалисту по подбору резюме/i);
        });
    });

    describe('site monitor', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('site-monitor', 'fork'),
        ]);

        it('routes questions about site changes to the site monitor', () => {
            expect(prompt).toMatch(/изменени\S* (на )?сайт\S* synergy\.ru/i);
            expect(prompt).toContain('site-monitor');
        });

        it('sends a program or price question without change words to the catalog', () => {
            expect(prompt).toMatch(/без слов об изменениях/i);
        });

        it('bans answering site changes from own knowledge and mentions the monitor in the fallback', () => {
            expect(prompt).toMatch(/из собственных знаний, а также по изменениям на сайте/);
            expect(prompt).toMatch(/ни к монитору сайта/);
        });

        it('keeps the links of the specialist answer', () => {
            expect(prompt).toMatch(/ссылки[^.\n]*сохран/i);
        });
    });

    describe('org structure', () => {
        const prompt = buildOrchestratorPrompt([
            capability('tasks', 'fork'),
            capability('vocal-ai', 'fork'),
        ]);

        it('makes an exception to "you search nothing" for the org structure tools', () => {
            expect(prompt).toContain('get_my_org_structure');
            expect(prompt).toContain('list_org_employees');
            expect(prompt).toMatch(/сам ты ничего не ищешь[^.]*кроме[^.]*оргструктур/i);
        });

        it('orders tool first, then the task with ids', () => {
            expect(prompt).toMatch(
                /сначала[^.\n]*(get_my_org_structure|list_org_employees)[^.\n]*затем[^.\n]*поручени/i,
            );
            expect(prompt).toMatch(/id[^.\n]*в (тексте )?поручени/i);
        });

        it('answers org structure questions itself, without a specialist', () => {
            expect(prompt).toMatch(/кто мой начальник[^.\n]*отвечай сам/i);
            expect(prompt).toMatch(/специалисту их не передавай/i);
        });

        it('names the org structure among the topics of the refusal rule', () => {
            expect(prompt).toMatch(/ни к оргструктуре[^.\n]*коротко скажи/i);
        });

        it('passes departmentIds, not employee lists, and excludes the user for subordinates', () => {
            expect(prompt).toMatch(
                /departmentIds[^.\n]*с вложенными[^.\n]*а не список сотрудников/i,
            );
            expect(prompt).toMatch(/departmentIds всех вариантов[^.\n]*исключить/i);
        });

        it('passes ids of the employees named by the user instead of the whole department', () => {
            expect(prompt).toMatch(
                /назвал конкретных сотрудников[^.\n]*list_org_employees[^.\n]*query/i,
            );
            expect(prompt).toMatch(/employeeIds для звонков[^.\n]*assigneeIds для задач/i);
            expect(prompt).toMatch(/departmentIds всего отдела вместо них не передавай/i);
        });

        it('does not present a part of the list as the whole one', () => {
            expect(prompt).toMatch(/hasMore: true[^.\n]*не выдавай[^.\n]*total/i);
        });

        it('does not pass a task when there is no department', () => {
            expect(prompt).toMatch(/нет отдела[^.\n]*поручение специалисту не передавай/i);
        });

        it('reports a tool error without inventing data', () => {
            expect(prompt).toMatch(/вернул error[^.\n]*ничего не придумывай/i);
        });

        it('asks to clarify when several variants exist', () => {
            expect(prompt).toMatch(/нескольк\S* (вариант|отдел)[^.\n]*уточни/i);
        });

        it('defines subordinates as departments plus "except me"', () => {
            expect(prompt).toMatch(/подчинённые[^.\n]*отдел[^.\n]*кроме меня/i);
        });

        it('calls the tool anew on every request and hides ids', () => {
            expect(prompt).toMatch(/на каждый (новый )?запрос[^.\n]*заново/i);
            expect(prompt).toMatch(
                /идентификатор\S* (сотрудников и отделов )?пользователю не показывай/i,
            );
        });
    });

    it('routes recordings and transcripts to meetings', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('meetings', 'fork'),
        ]);

        expect(prompt).toContain('Описание meetings');
        expect(prompt).toMatch(/запис\S* встреч/i);
    });

    it('hands the meeting task list to tasks by reference, without retelling it', () => {
        const prompt = buildOrchestratorPrompt([
            capability('tasks', 'fork'),
            capability('meetings', 'fork'),
        ]);

        expect(prompt).toMatch(/список задач/i);
        expect(prompt).toMatch(/из предыдущего ответа/i);
        expect(prompt).toMatch(/не пересказывай/i);
        expect(prompt).toMatch(/основани/i);
    });

    it('bans answering programs, courses, prices and admission from memory', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toMatch(
            /программам, курсам, ценам, поступлению, задачам, встречам и звонкам из собственных знаний/,
        );
        expect(prompt).toMatch(/ни к программам, курсам, ценам и поступлению/);
        expect(prompt).toMatch(/программами, курсами, ценами и поступлением, задачами/);
        expect(prompt).not.toMatch(/ценовой политикой/);
    });

    it('passes source_id from the "Записи:" block of the previous answer to the catalog agent', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toContain('source_id');
        expect(prompt).toContain('«Записи:»');
        expect(prompt).toMatch(/предыдущего ответа/);
    });

    it('does not show the "Записи:" block to the user', () => {
        const prompt = buildOrchestratorPrompt([capability('catalog', 'isolated')]);

        expect(prompt).toMatch(/блок «Записи:» (?:пользователю )?не показывай/i);
    });

    describe('spec widgets', () => {
        const capabilities = [capability('tasks', 'fork')];

        it('leaves the prompt unchanged when spec widgets are off', () => {
            const base = buildOrchestratorPrompt(capabilities);

            expect(buildOrchestratorPrompt(capabilities, { specWidgets: false })).toBe(base);
            expect(base).not.toContain(SPEC_WIDGETS_PROMPT);
            expect(
                base.endsWith(`Не упоминай специалистов и инструменты.\n\n${ABBREVIATIONS_PROMPT}`),
            ).toBe(true);
        });

        it('appends the spec instruction after the base prompt when spec widgets are on', () => {
            const base = buildOrchestratorPrompt(capabilities);
            const prompt = buildOrchestratorPrompt(capabilities, { specWidgets: true });

            expect(prompt.startsWith(`${base}\n\n${SPEC_WIDGETS_PROMPT}`)).toBe(true);
            expect(prompt.startsWith(`${base}\n\n`)).toBe(true);
            expect(prompt).toContain('ProgramList');
            expect(prompt).toContain('```spec');
        });

        describe('program list instruction', () => {
            const on = (): string => buildOrchestratorPrompt(capabilities, { specWidgets: true });

            it('asks the specialist to return programs structurally', () => {
                expect(on()).toMatch(/специалист.*по каталогу/i);
                expect(on()).toContain('идентификатор');
                expect(on()).toContain('название');
                expect(on()).toMatch(/поля по колонкам/);
            });

            it('forbids retelling numbers from memory and puts important columns first', () => {
                expect(on()).toContain('ProgramList');
                expect(on()).toMatch(/без пересказа цифр по памяти/);
                expect(on()).toMatch(/важные колонки.*первыми/);
                expect(on()).not.toMatch(/только первые три/);
            });

            it('requires a ProgramList block for two or more records with group and column dictionary', () => {
                expect(on()).toMatch(/две и более записей.*обязательно содержит блок/);
                expect(on()).toMatch(/group/);
                expect(on()).toContain('government_support -> «Господдержка»');
                expect(on()).toContain('flag');
                expect(on()).toMatch(/только из заполненных значений/);
            });

            it('puts the mandatory-block rule first and keeps the column dictionary order', () => {
                const rules = on().slice(on().indexOf('Список программ в блоке:'));
                const firstItem = rules.split('\n')[1];

                expect(firstItem).toMatch(/две и более записей.*обязательно содержит блок/);
                const labels = [
                    'Организация',
                    'Господдержка',
                    'Направление',
                    'Код направления',
                    'Специализация',
                    'Профиль',
                    'Квалификация',
                    'Примечания',
                    'Срок',
                    'Форма',
                    'База поступления',
                    'Примечания варианта',
                    'Вид и часы',
                    'Стоимость',
                ].map((label) => rules.indexOf(`-> «${label}»`));
                expect(labels.every((index) => index >= 0)).toBe(true);
                expect(labels).toEqual([...labels].sort((a, b) => a - b));
                expect(rules).not.toContain('«Уровень»');
            });

            it('dictionary uses the literal keys course_info and price', () => {
                const rules = on();
                expect(rules).toContain('- course_info -> «Вид и часы»');
                expect(rules).toContain('- price -> «Стоимость»');
            });

            it('column dictionary has formats_short as «Форма» and formats as «Форма полностью»', () => {
                expect(PROGRAM_LIST_COLUMNS).toContain('- formats_short -> «Форма»');
                expect(PROGRAM_LIST_COLUMNS).toContain('- formats -> «Форма полностью»');
                expect(PROGRAM_LIST_COLUMNS.indexOf('formats_short')).toBeLessThan(
                    PROGRAM_LIST_COLUMNS.indexOf('- formats ->'),
                );
            });

            it('puts the group «Подходящие курсы» last and copies the card id', () => {
                expect(on()).toMatch(/«Подходящие курсы»[^\n]*последни/);
                expect(on()).toMatch(/id карточки|идентификатор[^\n]*в `id`/);
            });

            it('values are plain strings: lists already joined by comma', () => {
                expect(on()).toMatch(/Значения в values — строки/);
            });

            it('copies list rows verbatim, answers ProgramCard from card data, hides service sections', () => {
                expect(on()).toMatch(/в `rows` дословно/);
                expect(on()).toMatch(/`ProgramCard` из «Данных карточки:»/);
                expect(on()).toMatch(
                    /«Данные списка:» и «Данные карточки:» пользователю не показывай/,
                );
            });

            it('does not add it when the flag is off', () => {
                expect(buildOrchestratorPrompt(capabilities)).not.toContain('поля по колонкам');
            });
        });
    });

    it('routes image attachments and office file requests to the files specialist', () => {
        const prompt = buildOrchestratorPrompt([
            capability('catalog', 'isolated'),
            capability('files', 'fork'),
        ]);

        expect(prompt).toContain('Описание files');
        expect(prompt).toMatch(/вложени\S* вида image/i);
        expect(prompt).toMatch(/xlsx/i);
        expect(prompt).toMatch(/docx/i);
        expect(prompt).toMatch(/собрать таблицу/i);
        expect(prompt).toMatch(/только из картинки/i);
    });

    it('routes presentations and pptx edits to the presentations specialist, docx and xlsx to files', () => {
        const prompt = buildOrchestratorPrompt([
            capability('files', 'fork'),
            capability('presentations', 'fork'),
        ]);

        expect(prompt).toMatch(/презентаци[^.]*к специалисту по презентациям/i);
        expect(prompt).toMatch(/pptx[^.]*к специалисту по презентациям/i);
        expect(prompt).toMatch(/данны[^.]*чата[^.]*к специалисту по презентациям/i);
        expect(prompt).toMatch(/правк[^.]*docx[^.]*xlsx[^.]*к специалисту по файлам/i);
        expect(prompt).toMatch(/не говори, что не умеешь[^.]*презентаци/i);
        expect(prompt).not.toMatch(/Google/i);
    });

    it('does not claim that image content is not analysed', () => {
        const prompt = buildOrchestratorPrompt([capability('files', 'fork')]);

        expect(prompt).not.toMatch(/не анализирую/i);
        expect(prompt).not.toMatch(/не умею смотреть/i);
    });
});
