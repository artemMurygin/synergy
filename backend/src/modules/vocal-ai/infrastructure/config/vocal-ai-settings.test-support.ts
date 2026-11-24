import { VOCAL_AI_CONFIG } from '../../vocal-ai.config';
import { VocalAiSettings, type VocalAiSettingsValues } from './vocal-ai-settings';

/** Настройки для тестов: значения конфига модуля плюс фиктивные URL и учётные данные; поля можно переопределить. */
export function createVocalAiSettings(
    overrides: Partial<VocalAiSettingsValues> = {},
): VocalAiSettings {
    return new VocalAiSettings({
        ...VOCAL_AI_CONFIG.base,
        baseUrl: 'https://vocal-ai.test',
        synergyLogin: 'login',
        synergyPassword: 'password',
        ...overrides,
    });
}
