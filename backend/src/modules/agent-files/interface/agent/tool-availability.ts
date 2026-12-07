import type { IsolationMode } from '../../domain/isolation-mode';
import type { SandboxCapabilities } from '../../infrastructure/sandbox-probe';

export interface ToolAvailabilitySettings {
    readonly sandbox: {
        readonly enabled: boolean;
        readonly isolation: IsolationMode;
        readonly sandboxAllowed: boolean;
    };
    readonly office: { readonly enabled: boolean };
}

export interface ToolAvailability {
    /** Регистрировать ли `run_script`. */
    readonly script: boolean;
    /** Регистрировать ли `xlsx_recalc`, `file_preview`, `file_convert`. */
    readonly office: boolean;
}

/** Какие группы инструментов доступны: конфиг и итог пробы окружения при старте. */
export function resolveToolAvailability(
    { sandbox, office }: ToolAvailabilitySettings,
    caps: SandboxCapabilities,
): ToolAvailability {
    const modeAvailable =
        sandbox.isolation === 'strict' ? caps.strictAvailable : caps.softLimiter !== null;
    return {
        script:
            sandbox.enabled &&
            sandbox.sandboxAllowed &&
            modeAvailable &&
            (caps.pythonAvailable || caps.nodeAvailable),
        office: office.enabled && caps.officeAvailable,
    };
}
