import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { passwordResetFailure, returnToFrom, useRequestPasswordReset, useSession } from '@/features/auth'
import { AuthShell, Glyph, IconField, ServerUnavailableView, SessionRestoringView } from '@/features/auth/ui/auth-ui'
import { cn } from '@/lib/utils'

const COMMENT_MAX = 500
const DEFAULT_RETRY_SECONDS = 60
const LOGIN_REQUIRED = 'Введите логин'
const LOGIN_INVALID = 'Проверьте логин: не длиннее 64 символов'
const COMMENT_TOO_LONG = 'Сократите комментарий до 500 символов'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const spoken = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return [minutes > 0 ? `${minutes} мин` : null, rest > 0 || minutes === 0 ? `${rest} с` : null].filter(Boolean).join(' ')
}

function SentView() {
  return (
    <div className="flex w-full flex-1 flex-col gap-5 min-[900px]:max-w-[400px] min-[900px]:flex-none">
      <div className="flex size-14 items-center justify-center rounded-pill bg-success-soft text-success">
        <Glyph name="send" size={26} />
      </div>
      <div role="status" className="flex flex-col gap-2">
        <h1 className="font-display text-[24px] font-bold leading-[31px] tracking-[-0.4px] text-ink min-[900px]:text-[32px] min-[900px]:leading-[normal]">Запрос отправлен</h1>
        <p className="text-[14px] leading-5 text-ink-60">
          Если такой логин есть, администратор получит запрос и передаст вам временный пароль. При первом входе его нужно будет сменить.
        </p>
      </div>
      <Button asChild variant="outline" className="w-full">
        <Link to="/login">Вернуться ко входу</Link>
      </Button>
      <div className="mt-auto flex items-start gap-2 border-t border-border pt-3.5 min-[900px]:mt-0 min-[900px]:pt-4">
        <Glyph name="info" size={16} className="mt-px text-ink-40" />
        <p className="text-[12px] leading-[1.4] text-ink-60 min-[900px]:text-[13px]">
          Повторно отправлять запрос не нужно: администратор уже видит его. Если пароль долго не приходит, свяжитесь с администратором напрямую.
        </p>
      </div>
    </div>
  )
}

function ForgotPasswordForm({ initialLogin }: { initialLogin: string }) {
  const request = useRequestPasswordReset()
  const [login, setLogin] = useState(initialLogin)
  const [comment, setComment] = useState('')
  const [errors, setErrors] = useState<{ login?: string; comment?: string }>({})
  const [until, setUntil] = useState(0)
  const [cooldown, setCooldown] = useState(0)

  // the countdown follows the deadline, so a throttled background tab still unlocks on time
  useEffect(() => {
    if (until === 0) return
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setCooldown(left)
      if (left === 0) clearInterval(timer)
    }
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [until])

  if (request.isSuccess) return <SentView />

  // the server trims the comment and counts 500 characters after that
  const commentLength = comment.trim().length
  const tooLong = commentLength > COMMENT_MAX
  const failure = request.isError ? passwordResetFailure(request.error) : null
  const waiting = failure?.kind === 'rate_limited' && cooldown > 0
  const unavailable = failure?.kind === 'unavailable'
  const rejectedGenerally = failure?.kind === 'rejected' && failure.fields.length === 0
  const pending = request.isPending

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (waiting || pending) return
    const next = {
      login: login.trim() ? undefined : LOGIN_REQUIRED,
      comment: tooLong ? COMMENT_TOO_LONG : undefined
    }
    setErrors(next)
    if (next.login || next.comment) return
    request.mutate(
      { login: login.trim(), ...(comment.trim() ? { comment } : {}) },
      {
        onError: (error) => {
          const failed = passwordResetFailure(error)
          if (failed.kind === 'rate_limited') {
            const seconds = failed.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS
            setCooldown(seconds)
            setUntil(Date.now() + seconds * 1000)
          }
          if (failed.kind === 'rejected') {
            setErrors({
              login: failed.fields.includes('login') ? LOGIN_INVALID : undefined,
              comment: failed.fields.includes('comment') ? COMMENT_TOO_LONG : undefined
            })
          }
        }
      }
    )
  }

  const commentId = 'forgot-comment'
  const commentError = errors.comment ?? (tooLong ? COMMENT_TOO_LONG : undefined)

  return (
    <form noValidate onSubmit={handleSubmit} className="flex w-full flex-1 flex-col gap-[18px] min-[900px]:max-w-[400px] min-[900px]:flex-none min-[900px]:gap-6">
      <Link to="/login" className="flex min-h-9 items-center gap-1.5 self-start text-[13px] font-semibold text-ink-60 hover:text-ink">
        <Glyph name="arrow-left" size={16} />
        Ко входу
      </Link>
      <div className="flex flex-col gap-1.5 min-[900px]:gap-2">
        <h1 className="font-display text-[24px] font-bold leading-[31px] tracking-[-0.4px] text-ink min-[900px]:text-[32px] min-[900px]:leading-[normal] min-[900px]:tracking-[-0.6px]">Восстановление пароля</h1>
        <p className="text-[13px] leading-[19px] text-ink-60 min-[900px]:text-[14px] min-[900px]:leading-5">
          Сменить пароль самостоятельно нельзя: запрос получит администратор портала и передаст вам временный пароль. При первом входе его нужно будет сменить.
        </p>
      </div>
      {waiting ? (
        <Alert tone="warning" title="Слишком много запросов">
          Повторить можно через {spoken(cooldown)}. Если запрос уже отправлен, администратор его видит — повторять не нужно.
        </Alert>
      ) : null}
      {unavailable ? (
        <Alert title="Не удалось отправить запрос">Проверьте соединение и повторите — логин и комментарий сохранены.</Alert>
      ) : null}
      {rejectedGenerally ? (
        <Alert title="Запрос не принят">Проверьте логин и комментарий и отправьте запрос ещё раз.</Alert>
      ) : null}
      <IconField
        label="Логин"
        icon="user"
        placeholder="Например, ivanov"
        autoComplete="username"
        value={login}
        error={errors.login}
        disabled={pending}
        onChange={(e) => setLogin(e.target.value)}
      />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <label htmlFor={commentId} className="text-[13px] font-semibold text-ink">
            Комментарий для администратора
          </label>
          <span className="text-[12px] text-ink-40">необязательно</span>
        </div>
        <textarea
          id={commentId}
          value={comment}
          disabled={pending}
          aria-invalid={commentError ? true : undefined}
          aria-describedby={`${commentId}-hint`}
          onChange={(e) => setComment(e.target.value)}
          className={cn(
            'min-h-28 w-full resize-y rounded-md border bg-surface px-[15px] py-3 text-[15px] text-ink outline-none placeholder:text-ink-40 focus:border-ink',
            commentError ? 'border-brand-red' : 'border-border-strong'
          )}
        />
        <div id={`${commentId}-hint`} className="flex items-start justify-between gap-2 text-[12px]">
          <span className={commentError ? 'text-brand-red' : 'text-ink-40'}>{commentError ?? 'Например, как с вами связаться'}</span>
          <span className={cn('shrink-0', tooLong ? 'text-brand-red' : 'text-ink-40')}>{commentLength} / {COMMENT_MAX}</span>
        </div>
      </div>
      <Button type="submit" disabled={pending || waiting} className="w-full">
        {pending ? (
          <>
            <Glyph name="loader-circle" size={18} className="motion-safe:animate-spin" />
            Отправляем…
          </>
        ) : waiting ? (
          <>
            <Glyph name="clock" size={18} />
            Отправить через {clock(cooldown)}
          </>
        ) : unavailable ? (
          <>
            <Glyph name="refresh-cw" size={18} />
            Повторить
          </>
        ) : (
          <>
            Отправить запрос
            <Glyph name="send" size={18} />
          </>
        )}
      </Button>
    </form>
  )
}

export function ForgotPasswordPage() {
  const location = useLocation()
  const { status } = useSession()

  if (status === 'signedIn') return <Navigate to={returnToFrom(location.state)} replace />
  if (status === 'restoring') return <SessionRestoringView />
  if (status === 'unavailable') return <ServerUnavailableView />

  const initialLogin = (location.state as { login?: unknown } | null)?.login
  return (
    <AuthShell>
      <ForgotPasswordForm initialLogin={typeof initialLogin === 'string' ? initialLogin : ''} />
    </AuthShell>
  )
}
