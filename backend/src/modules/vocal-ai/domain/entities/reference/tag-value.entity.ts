import { Entity } from '../../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../../shared/errors';

export interface TagValueProps {
    tagId: string;
    value: string;
    description: string | null;
    color: string | null;
    position: number | null;
    isActive: boolean;
}

export interface CreateTagValueProps extends TagValueProps {
    tagValueId: string;
}

export class TagValue extends Entity<TagValueProps> {
    static create({ tagValueId, ...props }: CreateTagValueProps): TagValue {
        return new TagValue({ id: tagValueId, props });
    }

    get tagValueId(): string {
        return this.id;
    }

    get tagId(): string {
        return this.props.tagId;
    }

    get value(): string {
        return this.props.value;
    }

    get description(): string | null {
        return this.props.description;
    }

    get color(): string | null {
        return this.props.color;
    }

    get position(): number | null {
        return this.props.position;
    }

    get isActive(): boolean {
        return this.props.isActive;
    }

    validate(): void {
        if (this.id.trim() === '' || this.props.tagId.trim() === '') {
            throw new ArgumentInvalidError('Tag value and tag ids must not be blank');
        }
        if (this.props.value.trim() === '') {
            throw new ArgumentInvalidError('Tag value must not be blank');
        }
    }
}
