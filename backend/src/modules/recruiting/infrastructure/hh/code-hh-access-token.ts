import { HhAccessTokenPort } from '../../domain/ports/hh-access-token.port';
import { HH_TEST_ACCESS_TOKEN } from './hh-test-token';

/** Временный адаптер токена тестового этапа: токен берётся из константы. */
export class CodeHhAccessToken extends HhAccessTokenPort {
    getAccessToken(): string | null {
        return HH_TEST_ACCESS_TOKEN === '' ? null : HH_TEST_ACCESS_TOKEN;
    }
}
