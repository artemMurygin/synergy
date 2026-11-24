/** DI tokens of the essay-check module: ports are interfaces, so they are injected by symbol. */
export const ESSAY_CHECK_SETTINGS = Symbol('ESSAY_CHECK_SETTINGS');
export const ESSAY_CHECK_REPOSITORY = Symbol('ESSAY_CHECK_REPOSITORY');
export const ESSAY_CHECK_QUEUE = Symbol('ESSAY_CHECK_QUEUE');
export const ESSAY_CHECK_RATE_LIMITER = Symbol('ESSAY_CHECK_RATE_LIMITER');
export const ESSAY_TEXT_EXTRACTOR = Symbol('ESSAY_TEXT_EXTRACTOR');
export const ESSAY_GRADER = Symbol('ESSAY_GRADER');
export const ESSAY_INDEPENDENCE_CHECKER = Symbol('ESSAY_INDEPENDENCE_CHECKER');
export const ESSAY_REPORT_RENDERER = Symbol('ESSAY_REPORT_RENDERER');
export const ESSAY_CHECK_REDIS = Symbol('ESSAY_CHECK_REDIS');
