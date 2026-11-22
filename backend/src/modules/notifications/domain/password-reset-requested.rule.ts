import type { PasswordResetRequestedEvent } from '../../auth/contracts/password-reset-requested.event';
import { fitTitle } from './fit-text';
import { NotificationContent } from './notification-content';
import type { NotificationDraft } from './notification-draft';
import { NotificationTarget } from './notification-target';

export interface PasswordResetEmployee {
    fullName: string;
    login: string;
}

/** An employee asked to reset the password: every active administrator except the employee is notified. */
export class PasswordResetRequestedRule {
    apply(
        event: PasswordResetRequestedEvent,
        employee: PasswordResetEmployee,
        adminIds: readonly string[],
    ): NotificationDraft[] {
        return adminIds
            .filter((id) => id !== event.userId)
            .map((recipientId) => ({
                recipientId,
                type: 'password-reset.requested',
                content: NotificationContent.of({
                    title: 'Запрос на сброс пароля',
                    body: fitTitle(
                        `${employee.fullName} (${employee.login}) просит сбросить пароль. `,
                        'Откройте карточку сотрудника в портале',
                    ),
                }),
                target: NotificationTarget.of({ type: 'employee', id: event.userId }),
                actorId: event.userId,
            }));
    }
}
