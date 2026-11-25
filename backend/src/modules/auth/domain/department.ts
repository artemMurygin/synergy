import type { DepartmentName } from './department-name';

export interface DepartmentProps {
    id: string;
    name: DepartmentName;
    /** Parent department id; a top-level department has none. */
    parentId?: string;
    headUserId?: string;
}

/** Department of the directory tree with an optional parent and head. */
export class Department {
    private constructor(private props: DepartmentProps) {}

    static create(props: DepartmentProps): Department {
        return new Department({ ...props });
    }

    static restore(props: DepartmentProps): Department {
        return new Department({ ...props });
    }

    get id(): string {
        return this.props.id;
    }
    get name(): DepartmentName {
        return this.props.name;
    }
    get parentId(): string | undefined {
        return this.props.parentId;
    }
    get headUserId(): string | undefined {
        return this.props.headUserId;
    }

    rename(name: DepartmentName): void {
        this.props.name = name;
    }

    assignHead(userId: string): void {
        this.props.headUserId = userId;
    }

    clearHead(): void {
        this.props.headUserId = undefined;
    }
}
