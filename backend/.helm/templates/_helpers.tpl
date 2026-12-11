{{/* vim: set filetype=mustache: */}}
{{/*
Expand the name of the chart.
*/}}
{{- define "dev-env.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "kube-namespace" -}}
{{- printf "%s-%s" .Values.git.tag .Values.git.name | lower | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "ingressDomain" -}}
{{- printf "%s.%s.%s" .Values.git.tag .Values.git.name .Values.devDomain | lower | trunc 255 | trimSuffix "-" -}}
{{- end -}}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "dev-env.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "dev-env.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "corrected.environment" -}}
{{- if eq .Values.global.env_name "prod" -}}
{{- printf "production" -}}
{{- end -}}
{{- if eq .Values.global.env_name "dev" -}}
{{- printf "development" -}}
{{- end -}}
{{- end -}}

{{- define "apps-env-var-values" -}}
{{- $globals := ternary .Values.global.prod .Values.global.dev (eq .Values.global.env_name "prod") -}}


- name: REDIS_HOST
  value: "{{ $globals.redis.host }}"
- name: REDIS_PORT
  value: "{{ $globals.redis.port }}"
- name: REDIS_PASSWORD
  valueFrom:
    secretKeyRef:
      name: secrets
      key: redisPassword
- name: POSTGRES_URL
  value: "postgresql://{{ $globals.postgres.user }}:{{ $globals.postgres.password }}@{{ $globals.postgres.host }}:{{ $globals.postgres.port }}/{{ $globals.postgres.database }}"
- name: DB_CONNECTION
  value: "pgsql"
- name: DB_DATABASE
  value: "{{ $globals.postgres.database }}"
- name: DB_HOST
  value: "{{ $globals.postgres.host }}"
- name: DB_PORT
  value: "{{ $globals.postgres.port }}"
- name: DB_USERNAME
  valueFrom:
    secretKeyRef:
      name: secrets
      key: postgresUser
- name: DB_PASSWORD
  valueFrom:
    secretKeyRef:
      name: secrets
      key: postgresPassword
- name: PG_CONNECTION
  value: "pgsql"
- name: PG_DATABASE
  value: "{{ $globals.postgres.database }}"
- name: PG_HOST
  value: "{{ $globals.postgres.host }}"
- name: PG_PORT
  value: "{{ $globals.postgres.port }}"
- name: PG_USERNAME
  valueFrom:
    secretKeyRef:
      name: secrets
      key: postgresUser
- name: PG_PASSWORD
  valueFrom:
    secretKeyRef:
      name: secrets
      key: postgresPassword

- name: S3_ACCESS_KEY
  valueFrom:
    secretKeyRef:
      name: secrets
      key: s3AccessKey
- name: S3_SECRET_KEY
  valueFrom:
    secretKeyRef:
      name: secrets
      key: s3SecretKey
- name: S3_ENDPOINT
  value: "{{ $globals.s3.endpoint }}"
- name: S3_BUCKET
  value: "{{ $globals.s3.bucket }}"
- name: S3_REGION
  value: "{{ $globals.s3.region }}"
- name: JWT_SECRET
  valueFrom:
    secretKeyRef:
      name: secrets
      key: authJwtSecret
- name: AUTH_ALLOWED_ORIGINS
  value: "{{ $globals.auth.allowedOrigins }}"
- name: PORTAL_PUBLIC_URL
  value: "{{ $globals.frontendUrl }}"
- name: TRUST_PROXY
  value: "1"
- name: AUTH_SEED_PASSWORDS_FILE
  value: "/app/data/seed/passwords.json"
- name: FILES_DOWNLOAD_TOKEN_SECRET
  valueFrom:
    secretKeyRef:
      name: secrets
      key: fileSecret
- name: OPENROUTER_BASE_URL
  value: "{{ $globals.openrouter.endpoint }}"
- name: OPENROUTER_API_KEY
  valueFrom:
    secretKeyRef:
      name: secrets
      key: openrouterApiKey
- name: TELEGRAM_API_BASE_URL
  value: "{{ $globals.telegram.endpoint }}"
- name: TELEGRAM_WEBHOOK_URL
  value: "https://{{ .Values.global.ci_url }}{{- if and (ne .Values.global.ci_path "") (ne .Values.global.ci_path "/") }}/{{ .Values.global.ci_path | trimAll "/" }}{{- end }}/telegram/webhook"
- name: TELEGRAM_WEBHOOK_SECRET
  valueFrom:
    secretKeyRef:
      name: secrets
      key: telegramBotSecret
- name: TELEGRAM_BOT_TOKEN
  valueFrom:
    secretKeyRef:
      name: secrets
      key: telegramBotToken
- name: VOCAL_AI_BASE_URL
  value: "{{ $globals.vocalai.endpoint }}"
- name: VOCAL_AI_SYNERGY_LOGIN
  value: "{{ $globals.vocalai.login }}"
- name: VOCAL_AI_SYNERGY_PASSWORD
  valueFrom:
    secretKeyRef:
      name: secrets
      key: vocalaiPassword
- name: GOOGLE_SERVICE_ACCOUNT_EMAIL
  value: "{{ $globals.google.serviceAccountEmail }}"
- name: GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  valueFrom:
    secretKeyRef:
      name: secrets
      key: googleServiceAccountPrivateKey
- name: LANGSMITH_TRACING
  value: "{{ $globals.langsmith.tracing }}"
- name: LANGSMITH_ENDPOINT
  value: "{{ $globals.langsmith.endpoint }}"
- name: LANGSMITH_PROJECT
  value: "{{ $globals.langsmith.project }}"
- name: LANGSMITH_API_KEY
  valueFrom:
    secretKeyRef:
      name: secrets
      key: langsmithApiKey
- name: SITE_MONITOR_SHOT_URL_SECRET
  valueFrom:
    secretKeyRef:
      name: secrets
      key: siteMonitorShotUrlSecret
- name: SITE_MONITOR_INGEST_TOKEN
  valueFrom:
    secretKeyRef:
      name: secrets
      key: siteMonitorIngestToken
- name: CATALOG_MCP_TOKEN
  valueFrom:
    secretKeyRef:
      name: secrets
      key: catalogMcpToken
- name: APP_ENV
  value: {{ ternary "prod" "dev" (eq .Values.global.env_name "prod") | quote }}

{{- end -}}
