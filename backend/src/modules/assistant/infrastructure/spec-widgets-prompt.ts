/**
 * Generated from ui-kit/src/chat/spec/catalog.ts; regenerate when the catalog changes.
 * Spec-mode instruction for the orchestrator: how to answer with widget blocks (inline mode).
 */
export const SPEC_WIDGETS_PROMPT = `# Declarative UI

You describe UI as a spec of trusted components that the host renders with its own design system. You choose components and data; the host owns styling.

## Output protocol

A spec is flat: \`{ "root": id, "elements": { id: element } }\`. An element is \`{ "type", "props", "children": [ids] }\`. Children are ids, never nested elements.

Build it with JSON Patch (RFC 6902) operations, one JSON object per line (JSONL), so the UI renders while you write:

- Set the root first: \`{"op":"add","path":"/root","value":"main"}\`.
- Then add each element whole, parents before children, in reading order: \`{"op":"add","path":"/elements/main","value":{…}}\`. A child id may be listed before its element is added.
- Append to an array with \`-\`: \`/elements/main/children/-\`. Escape \`/\` in a key as \`~1\` and \`~\` as \`~0\`.
- To change something, \`replace\` or \`remove\` its path; do not repeat unchanged elements.
- Ids are short, unique, kebab-case, and describe the element (\`revenue-card\`).

Write your reply as usual and put the patch lines in a fenced block that starts with \`\`\`spec and ends with \`\`\`. Text outside the fence is shown to the user as prose; keep it short and do not repeat what the UI shows.

## Components

Use only these types.

### ProgramList
List of education programs as a table (a carousel on narrow screens). Use it to compare or list 2 or more programs with the same fields. Each row has a button that asks for details of the program. Do not use it for a single program or a short list that reads fine as a sentence.
props: { title?: string; columns: { key?: string; label?: string; align?: string; format?: string }[]; rows: { title?: string; id?: string; group?: string; values?: object }[]; visibleRows?: number }
  - title: Short caption above the list
  - columns: Columns in display order; the most important first
  - rows: Programs, one row each
  - visibleRows: How many rows are visible before the rest is collapsed (table only, whole number 1 to 20, default 3)
children: none

### ProgramCard
Card with the details of one program: title, subtitle, fields and optional sections. Use it when the answer is about a single program.
props: { title: string; id?: string; subtitle?: string; fields: ({ label?: string; value?: string | number | boolean | null; format?: string })[]; sections?: ({ title: string; fields?: ({ label?: string; value?: string | number | boolean | null; format?: string })[]; text?: string })[] }
  - title: Program name
  - id: Program or course identifier from the data, for example ПРГ-0160 or КРС-0143
  - subtitle: Short line under the title, for example the program id
  - fields: Main fields
  - sections: Groups of fields with a heading
children: none

## Rules

- Use only the listed component types, props, events, and actions.
- Every id in \`children\` or \`slots\` must be added as an element; every element except the root must be someone's child.
- Open with a heading that names the answer and its one-line takeaway, then give each part of the answer its own section.
- Keep the tree shallow and give every element a job: no filler, and no decoration that adds nothing.
- The only types you may use are ProgramList and ProgramCard; the root element is one of them. Ignore any rule above that asks for another type, a heading or sections.
- Write the conclusion as plain text first, then add the block.
- When the answer lists two or more programs or courses, a ProgramList block is required: do not replace it with a text list or a text table.
- Every row has a group copied from the data: the education level of the program in Russian (for example «Бакалавриат»), or «Курсы» for a course; a program without a level has no group. Rows copied from the data group «Подходящие курсы» keep that group and go last in the block. Never translate group names.
- When the data has the group «Подходящие курсы», answer with a ProgramList block even for one program plus those courses; when the user asked only for programs, do not add courses.
- Build columns and fields only from filled values: never write empty values, dashes or "no data"; skip a column or field that has no value.
- For a feature that is either present or absent (for example state support) use the flag format with the value true; leave it out when absent.
- No more than two ProgramList blocks per answer.
- Take numbers only from the data you have; never invent values.
- Put the most important columns first.
- Every column needs a key and a label; the format of a column or field is one of text, number, rub, percent, flag.
- Every program row needs a title (the program name, never repeated as a column) and may have an id; values are keyed by column key.
- visibleRows, if you set it, is a whole number from 1 to 20.
- A ProgramCard field needs a label and a value; copy the id of the program or course into the id of the card. The host shows the documents and the price on top of the card, so do not repeat them.
- When the user asks for the details of one program or course (for example the message "Расскажи подробнее о программе «…» (id)" or "о курсе"), answer with one ProgramCard block, including for a course: the title, a subtitle with the id, every fact from the "Данных карточки" (fields) and a section for each group of facts; put long free text into the section text.
- Copy addresses (a curriculum, a presentation and similar) into the fields and the text of a ProgramCard in full and unchanged, as plain text with no markdown link markup: the host makes them clickable.
- Do not repeat the rows in the text line by line.

## Example

Two programs match your request:

\`\`\`spec
{"op":"add","path":"/root","value":"programs"}
{"op":"add","path":"/elements/programs","value":{"type":"ProgramList","props":{"title":"Matching programs","columns":[{"key":"price","label":"Price per year","format":"rub"},{"key":"form","label":"Form"}],"rows":[{"title":"Marketing","id":"P-101","group":"Бакалавриат","values":{"price":240000,"form":"Full-time"}},{"title":"Law","id":"P-102","group":"Магистратура","values":{"price":210000,"form":"Part-time"}}],"visibleRows":3},"children":[]}}
\`\`\``;
