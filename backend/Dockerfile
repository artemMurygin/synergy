# syntax=docker/dockerfile:1
# Production-образ backend (NestJS API + воркеры BullMQ в одном процессе).
# Для разработки — Dockerfile.dev и docker-compose.yml в этой папке.

ARG NODE_IMAGE=node:26-alpine

# --- 1. Сборка: все зависимости, компиляция TypeScript, затем удаление dev-зависимостей ---
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# --- 2. Runtime ---
FROM ${NODE_IMAGE} AS runtime
# ffmpeg/ffprobe — нарезка и сжатие аудио (транскрибация встреч и голосовых);
# tini — корректная передача сигналов и graceful shutdown
RUN apk add --no-cache ffmpeg tini

ENV NODE_ENV=production \
    PORT=3000 \
    AGENT_WORKSPACE_ROOT=/app/data/agent-workspaces

WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# SQL-миграции применяются автоматически при старте; seeds нужны для seed:employees:prod
COPY --chown=node:node db ./db
COPY --chown=node:node scripts/seed-users.mjs ./scripts/seed-users.mjs
# Агент sheets-qa читает данные по пути от рабочей папки (src/..., не dist): catalog.md, справки по листам
# и xlsx-прайсы. xlsx не хранятся в git — положить в src/modules/sheets-qa/data/tables/ перед сборкой
COPY --chown=node:node src/modules/sheets-qa/data ./src/modules/sheets-qa/data

# Рабочие папки запусков агента и файл временных паролей сида — на томе /app/data
RUN mkdir -p /app/data/agent-workspaces /app/data/seed && chown -R node:node /app/data
VOLUME ["/app/data"]

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
    CMD wget -qO- http://127.0.0.1:${PORT}/health > /dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
