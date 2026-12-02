import { Injectable } from '@nestjs/common';
import {
    OrgStructureReaderPort,
    type ActiveMembers,
} from '../domain/ports/org-structure-reader.port';

/** Active employees of exactly the given departments; ids that match no department are reported back. */
@Injectable()
export class ListDepartmentMembersUseCase {
    constructor(private readonly reader: OrgStructureReaderPort) {}

    execute(departmentIds: string[]): Promise<ActiveMembers> {
        return this.reader.findActiveMemberIds(departmentIds);
    }
}
