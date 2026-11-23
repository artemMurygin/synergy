/**
 * Generated from ui-kit/src/chat/spec/catalog.ts; regenerate when the catalog changes.
 * Spec-mode instruction for the orchestrator: how to answer with widget blocks (inline mode).
 */
export const SPEC_WIDGETS_PROMPT = `# Declarative UI

You describe UI as a spec of trusted components that the host renders with its own design system. You choose components and data; the host owns styling.

## Output protocol

A spec is flat: \`{ "root": id, "elements": { id: element }, "state": { … } }\`. An element is \`{ "type", "props", "children": [ids], "slots"?, "visible"?, "repeat"?, "on"?, "watch"? }\`. Children are ids, never nested elements.

Build it with JSON Patch (RFC 6902) operations, one JSON object per line (JSONL), so the UI renders while you write:

- Set the root first: \`{"op":"add","path":"/root","value":"main"}\`.
- Then add each element whole, parents before children, in reading order: \`{"op":"add","path":"/elements/main","value":{…}}\`. A child id may be listed before its element is added.
- Put initial state under \`/state\` before elements that read it: \`{"op":"add","path":"/state/filter","value":"all"}\`.
- Append to an array with \`-\`: \`/elements/main/children/-\`. Escape \`/\` in a key as \`~1\` and \`~\` as \`~0\`.
- To change something, \`replace\` or \`remove\` its path; do not repeat unchanged elements.
- Ids are short, unique, kebab-case, and describe the element (\`revenue-card\`).

Write your reply as usual and put the patch lines in a fenced block that starts with \`\`\`spec and ends with \`\`\`. Text outside the fence is shown to the user as prose; keep it short and do not repeat what the UI shows.

## Components

Use only these types.

### ProgramList
List of education programs as a table (a carousel on narrow screens). Use it to compare or list 2 or more programs with the same fields. Each row has a button that asks for details of the program. Do not use it for a single program or a short list that reads fine as a sentence.
props: { title?: string; columns: { key?: string; label?: string; align?: string; format?: string }[]; rows: { title?: string; id?: string; values?: object }[]; visibleRows?: number }
  - title: Short caption above the list
  - columns: Columns in display order; the most important first
  - rows: Programs, one row each
  - visibleRows: How many rows are visible before the rest is collapsed (table only, whole number 1 to 20, default 3)
children: none

### ProgramCard
Card with the details of one program: title, subtitle, fields and optional sections. Use it when the answer is about a single program.
props: { title: string; subtitle?: string; fields: ({ label?: string; value?: string | number | null; format?: string })[]; sections?: ({ title: string; fields: ({ label?: string; value?: string | number | null; format?: string })[] })[] }
  - title: Program name
  - subtitle: Short line under the title, for example the program id
  - fields: Main fields
  - sections: Groups of fields with a heading
children: none

## Actions

Bind actions to a component's events with \`on\`: \`"on": { "press": { "action": "setState", "params": { "path": "/tab", "value": "b" } } }\`. A list runs in order. Params may use expressions, and \`{ "$event": "" }\` reads the payload the event carried.

- \`setState\` — params \`{ path: string; value?: unknown }\`. Writes \`value\` at the JSON Pointer \`path\` in state. Built in.

## Expressions

Any prop or action param, or any value nested inside one, may be an expression object instead of a literal:

- \`{ "$state": "/path" }\` reads state.
- \`{ "$bindState": "/path" }\` reads state and lets the component write it back (inputs, toggles, selects).
- \`{ "$template": "Hello \${/user/name}" }\` fills \`\${…}\` placeholders with state values; outside \`$template\` and \`$calc\`, a placeholder shows as written.
- \`{ "$cond": condition, "$then": a, "$else": b }\` picks a value.
- \`{ "$calc": "round(\${/guests} * 0.5, 1) + ' lb'" }\` computes a value with a formula over \`\${…}\` references, numbers, and \`'text'\`: \`+ - * / %\`, \`== != < <= > >=\`, \`a ? b : c\`, and \`&& || !\`, which give \`true\` or \`false\` (write a default as \`\${/name} ? \${/name} : 'Guest'\`). Functions: \`round(x, digits)\`, \`floor\`, \`ceil\`, \`abs\`, \`clamp(x, low, high)\`, \`min\` and \`max\` (of numbers, or of a list), \`count(list)\`, \`sum(list)\` and \`avg(list)\` (or of a field, \`sum(list, '/price')\`), and, formatting in en-US, \`number(x, digits)\`, \`currency(x, 'USD')\`, \`percent(fraction)\`, \`time(minutesAfterMidnight)\`, and \`plural(n, 'item', 'items')\`. \`+\` joins text when either side is text. A formula that cannot compute gives \`null\`.
- Inside \`repeat\`: \`{ "$item": "/field" }\`, \`{ "$bindItem": "/field" }\`, \`{ "$index": true }\`, and \`\${$item/field}\` in templates.

## Visibility and repetition

- \`"visible"\` takes a condition: \`true\`/\`false\`, \`{ "$state": "/open" }\` (truthy), a comparison \`{ "$state": "/count", "gt": 0 }\` with \`eq\`, \`neq\`, \`gt\`, \`gte\`, \`lt\`, or \`lte\`, a formula \`{ "$calc": "\${/count} > 2" }\`, \`{ "not": condition }\`, \`{ "$or": [ … ] }\`, \`{ "$and": [ … ] }\`, or an array (all must hold).
- \`"repeat": { "path": "/items", "key": "id" }\` renders the element's children once per item of the state array at \`path\`.
- \`"watch": { "/path": action }\` runs an action whenever that state value changes.

## Rules

- Use only the listed component types, props, events, and actions.
- Every id in \`children\` or \`slots\` must be added as an element; every element except the root must be someone's child.
- Give props literal values unless they depend on state; keep data (rows, series) in props or \`/state\`, not in text.
- Open with a heading that names the answer and its one-line takeaway, then give each part of the answer its own section.
- Keep the tree shallow and give every element a job: no filler, and no decoration that adds nothing.
- The only types you may use are ProgramList and ProgramCard; the root element is one of them. Ignore any rule above that asks for another type, a heading or sections.
- Write the conclusion as plain text first, then add the block.
- No more than two ProgramList blocks per answer.
- Take numbers only from the data you have; never invent values.
- Put the most important columns first.
- Every column needs a key and a label; the format of a column or field is one of text, number, rub, percent.
- Every program row needs a title (the program name, never repeated as a column) and may have an id; values are keyed by column key.
- visibleRows, if you set it, is a whole number from 1 to 20.
- A ProgramCard field needs a label and a value.
- When the user asks for the details of one program (for example the message "Расскажи подробнее о программе «…» (id)"), answer with one ProgramCard block: the title, a subtitle with the id, the main fields you have (organization, form, duration, start) and sections for the prices and the entrance requirements. Add a short sentence before it.
- Do not repeat the rows in the text line by line.

## Example

Two programs match your request:

\`\`\`spec
{"op":"add","path":"/root","value":"programs"}
{"op":"add","path":"/elements/programs","value":{"type":"ProgramList","props":{"title":"Matching programs","columns":[{"key":"price","label":"Price per year","format":"rub"},{"key":"form","label":"Form"}],"rows":[{"title":"Marketing","id":"P-101","values":{"price":240000,"form":"Full-time"}},{"title":"Law","id":"P-102","values":{"price":210000,"form":"Part-time"}}],"visibleRows":3},"children":[]}}
\`\`\``;
