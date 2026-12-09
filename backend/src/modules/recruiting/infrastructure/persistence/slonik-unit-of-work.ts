import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import { UnitOfWorkPort } from '../../domain/ports/unit-of-work.port';

@Injectable()
export class SlonikUnitOfWork extends UnitOfWorkPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    run<T>(work: () => Promise<T>): Promise<T> {
        return this.transactions.run(work);
    }
}
