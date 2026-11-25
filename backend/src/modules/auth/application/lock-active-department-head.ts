import { DepartmentHeadInactiveError, EmployeeNotFoundError } from '../domain/errors';
import type { UserRepository } from '../domain/ports/user-repository.port';

// The row lock serializes the assignment with DismissEmployeeUseCase, which locks the same row.
export async function lockActiveDepartmentHead(
    users: UserRepository,
    userId: string,
): Promise<void> {
    const head = await users.findByIdForUpdate(userId);
    if (head === null) throw new EmployeeNotFoundError();
    if (!head.isActive) throw new DepartmentHeadInactiveError();
}
