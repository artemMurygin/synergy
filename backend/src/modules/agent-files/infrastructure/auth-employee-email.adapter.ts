import { Injectable } from '@nestjs/common';
import { EmployeeNotFoundError } from '../../auth/domain/errors';
import type { GetEmployeeUseCase } from '../../auth/application/get-employee.use-case';
import { EmployeeEmailPort } from '../domain/ports/employee-email.port';

/** Почта сотрудника из модуля auth; нет сотрудника или почты — `null`. */
@Injectable()
export class AuthEmployeeEmailAdapter extends EmployeeEmailPort {
    constructor(private readonly getEmployee: GetEmployeeUseCase) {
        super();
    }

    async findEmail(userId: string): Promise<string | null> {
        try {
            const employee = await this.getEmployee.execute(userId);
            return employee.email;
        } catch (error) {
            if (error instanceof EmployeeNotFoundError) return null;
            throw error;
        }
    }
}
