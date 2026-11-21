export const FILE_KINDS = ['recording', 'document', 'image'] as const;

export type FileKind = (typeof FILE_KINDS)[number];
