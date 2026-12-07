# syntax=docker/dockerfile:1
# Образ backend (NestJS API + воркеры BullMQ в одном процессе).

ARG NODE_IMAGE=node:26-alpine

# --- 1. Сборка: все зависимости, компиляция TypeScript, затем удаление dev-зависимостей ---
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# --- 2. Python-окружение для скриптов агента (песочница run_script) ---
FROM ${NODE_IMAGE} AS agent-python
RUN apk add --no-cache python3 py3-pip
COPY docker/agent-python-requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/agent-python \
    && /opt/agent-python/bin/pip install --no-cache-dir --only-binary=:all: -r /tmp/requirements.txt

# --- 3. Node-библиотеки для скриптов агента (docx, exceljs тех же версий, что в backend) ---
FROM ${NODE_IMAGE} AS agent-node
WORKDIR /opt/agent-node
COPY docker/agent-node/package.json docker/agent-node/package-lock.json ./
RUN npm ci --omit=dev

# --- 4. Runtime ---
FROM ${NODE_IMAGE} AS runtime
# ffmpeg/ffprobe — нарезка и сжатие аудио (транскрибация встреч и голосовых);
# tini — корректная передача сигналов и graceful shutdown;
# libreoffice-calc/-writer — пересчёт формул xlsx, конвертация doc/xls/docx/xlsx -> pdf/docx/xlsx;
# poppler-utils — pdftoppm/pdftotext: страницы документа в изображения и текст (file_preview);
# python3 — интерпретатор скриптов агента (библиотеки в /opt/agent-python);
# libstdc++ — нужна колёсам numpy/pandas (musl);
# bubblewrap — изоляция процесса скрипта (namespaces, ограничение файловой системы и сети);
# util-linux-misc — prlimit/setsid: лимиты памяти и CPU, завершение группы процессов;
# font-liberation, font-dejavu — метрически совместимые шрифты для корректного рендера документов (в т.ч. кириллица)
RUN apk add --no-cache ffmpeg tini libreoffice-calc libreoffice-writer poppler-utils \
    python3 libstdc++ bubblewrap util-linux-misc font-liberation font-dejavu
COPY --from=agent-python /opt/agent-python /opt/agent-python
COPY --from=agent-node /opt/agent-node /opt/agent-node

ENV NODE_ENV=production \
    PORT=3000 \
    AGENT_WORKSPACE_ROOT=/app/data/agent-workspaces

WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# SQL-миграции применяются автоматически при старте; seeds нужны для seed:employees:prod
COPY --chown=node:node db ./db
COPY --chown=node:node static ./static

COPY --chown=node:node scripts/seed-users.mjs scripts/seed-portal.mjs ./scripts/

# Рабочие папки запусков агента и файл временных паролей сида — на томе /app/data
RUN mkdir -p /app/data/agent-workspaces /app/data/seed && chown -R node:node /app/data
VOLUME ["/app/data"]

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
    CMD wget -qO- http://127.0.0.1:${PORT}/health > /dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
