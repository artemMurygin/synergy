import { randomUUID } from 'node:crypto';

export type IdGenerator = () => string;

export const generateUuid: IdGenerator = () => randomUUID();
