import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { TagValue } from './tag-value.entity';

export interface TagProps {
    projectId: string;
    title: string;
    type: string | null;
    prompt: string | null;
    isActive: boolean;
    isVisibleToManager: boolean;
    createdAt: Date | null;
    updatedAt: Date | null;
    values: readonly TagValue[];
}

export interface CreateTagProps extends TagProps {
    tagId: string;
}

export class Tag extends Entity<TagProps> {
    static create({ tagId, ...props }: CreateTagProps): Tag {
        return new Tag({ id: tagId, props: { ...props, values: [...props.values] } });
    }

    get tagId(): string {
        return this.id;
    }

    get projectId(): string {
        return this.props.projectId;
    }

    get title(): string {
        return this.props.title;
    }

    get type(): string | null {
        return this.props.type;
    }

    get prompt(): string | null {
        return this.props.prompt;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    get isVisibleToManager(): boolean {
        return this.props.isVisibleToManager;
    }

    get sourceCreatedAt(): Date | null {
        return this.props.createdAt;
    }

    get sourceUpdatedAt(): Date | null {
        return this.props.updatedAt;
    }

    get values(): readonly TagValue[] {
        return [...this.props.values];
    }

    validate(): void {
        if (this.id.trim() === '' || this.props.projectId.trim() === '') {
            throw new ArgumentInvalidError('Tag and project ids must not be blank');
        }
        if (this.props.title.trim() === '') {
            throw new ArgumentInvalidError('Tag title must not be blank');
        }
        const seen = new Set<string>();
        for (const value of this.props.values) {
            if (value.tagId !== this.id) {
                throw new ArgumentInvalidError(
                    `Tag value ${value.tagValueId} belongs to tag ${value.tagId}, not ${this.id}`,
                );
            }
            if (seen.has(value.tagValueId)) {
                throw new ArgumentInvalidError(
                    `Tag ${this.id} has duplicate value ${value.tagValueId}`,
                );
            }
            seen.add(value.tagValueId);
        }
    }
}
