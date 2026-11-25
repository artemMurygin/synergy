# syntax=docker/dockerfile:1
# Production-образ веб-портала: сборка Vite SPA и раздача статики через nginx.

ARG NODE_IMAGE=node:26-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:stable-alpine

# --- 1. Сборка ---
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Адрес backend API вшивается в сборку (переменные Vite подставляются на этапе build)
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || { echo "VITE_API_URL is required, e.g. https://api.example.com" >&2; exit 1; }
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

# --- 2. Runtime: nginx от непривилегированного пользователя, порт 8080 ---
FROM ${NGINX_IMAGE} AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz > /dev/null || exit 1
