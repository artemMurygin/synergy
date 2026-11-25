import type { Department } from '../department';
import type { DepartmentName } from '../department-name';

export abstract class DepartmentRepository {
    abstract findById(id: string): Promise<Department | null>;
    /** Inserts or updates by id, including the head. */
    abstract save(department: Department): Promise<void>;
    /**
     * Case-insensitive, among the departments of the same parent (top level when parentId is
     * undefined); the department exceptId is ignored.
     */
    abstract isNameTaken(
        name: DepartmentName,
        options?: { parentId?: string; exceptId?: string },
    ): Promise<boolean>;
    /** Number of employees whose profile points at the department. */
    abstract countEmployees(departmentId: string): Promise<number>;
    /** Sets head_user_id to NULL in every department headed by the user; one statement. */
    abstract clearHeadOf(userId: string): Promise<void>;
    abstract delete(id: string): Promise<void>;
}
