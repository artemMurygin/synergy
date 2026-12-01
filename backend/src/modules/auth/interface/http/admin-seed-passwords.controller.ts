import { Controller, Header, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
    apiErrorResponse,
    apiUnauthorizedResponse,
} from '../../../../shared/http/api-error-response.decorator';
import { ClaimSeedPasswordsUseCase } from '../../application/claim-seed-passwords.use-case';
import { type AuthenticatedUser, CurrentUser, Public } from './decorators';
import { SeedPasswordsGuard } from './seed-passwords.guard';
import { SeedPasswordsResponse } from './seed-passwords.responses';

@ApiTags('admin-seed-passwords')
@ApiBearerAuth()
@Public()
@UseGuards(SeedPasswordsGuard)
@Controller('admin/seed-passwords')
export class AdminSeedPasswordsController {
    constructor(private readonly claimPasswords: ClaimSeedPasswordsUseCase) {}

    @Post('claim')
    @HttpCode(HttpStatus.OK)
    @Header('Content-Disposition', 'attachment; filename="seed-passwords.json"')
    @Header('Cache-Control', 'no-store')
    @Header('Pragma', 'no-cache')
    @ApiOperation({
        summary:
            'Seed departments and employees (only new ones) and download the generated passwords as a JSON file. Open without a token while there are no users, afterwards only for an admin',
    })
    @ApiResponse({ status: HttpStatus.OK, type: SeedPasswordsResponse })
    @apiUnauthorizedResponse
    @apiErrorResponse(HttpStatus.FORBIDDEN, 'Not an admin')
    @apiErrorResponse(
        HttpStatus.NOT_FOUND,
        'Nothing to claim: no employees were created and there are no unclaimed passwords (code SEED_PASSWORDS_NOT_FOUND)',
    )
    @apiErrorResponse(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'The seed file cannot be loaded (SEED_INPUT_INVALID, nothing is created); the passwords file is corrupted (SEED_PASSWORDS_CORRUPTED) or could not be deleted (SEED_PASSWORDS_CLEANUP_FAILED), it is kept on the server',
    )
    async claim(
        @CurrentUser() user: AuthenticatedUser | undefined,
    ): Promise<SeedPasswordsResponse> {
        const batch = await this.claimPasswords.execute(
            user === undefined ? {} : { actorId: user.id },
        );
        return new SeedPasswordsResponse(batch);
    }
}
