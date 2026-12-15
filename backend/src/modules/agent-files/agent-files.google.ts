import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import type { GetEmployeeUseCase } from '../auth/application/get-employee.use-case';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import type { GoogleSettings } from './agent-files.config';
import { DeliverGoogleFileUseCase } from './application/google/deliver-google-file.use-case';
import { GoogleDocsUseCases } from './application/google/google-docs.use-cases';
import { GoogleFilesUseCases } from './application/google/google-files.use-cases';
import { GoogleSheetsUseCases } from './application/google/google-sheets.use-cases';
import { GoogleSlidesUseCases } from './application/google/google-slides.use-cases';
import { SlideChangeJournal } from './application/google/slide-change-journal';
import { VerificationLedgers } from './application/google/verification-ledgers';
import { VerifyGoogleFileUseCase } from './application/google/verify-google-file.use-case';
import type { PublishFileUseCase } from './application/publish-file.use-case';
import type { WorkspaceFactory } from './application/workspace-factory';
import type { ImageResizerPort } from './domain/ports/image-resizer.port';
import type { UserFilesPort } from './domain/ports/user-files.port';
import type { WorkspaceStoragePort } from './domain/ports/workspace-storage.port';
import { AuthEmployeeEmailAdapter } from './infrastructure/auth-employee-email.adapter';
import { GoogleApiClients } from './infrastructure/google/google-api-clients';
import { GoogleDocsAdapter } from './infrastructure/google/google-docs.adapter';
import { GoogleDriveAdapter } from './infrastructure/google/google-drive.adapter';
import { GoogleSheetsAdapter } from './infrastructure/google/google-sheets.adapter';
import { GoogleSlidesAdapter } from './infrastructure/google/google-slides.adapter';
import { OpenAiDocumentReview } from './infrastructure/openai-document-review';
import { PdfJsPageRasterizer } from './infrastructure/pdfjs-page-rasterizer';
import type { FilesAgentGoogle } from './interface/agent/files-agent.capability';

export interface FilesAgentGoogleInput {
    readonly config: ConfigService<Env, true>;
    readonly google: GoogleSettings;
    readonly publish: PublishFileUseCase;
    readonly userFiles: UserFilesPort;
    readonly factory: WorkspaceFactory;
    readonly storage: WorkspaceStoragePort;
    readonly resizer: ImageResizerPort;
    readonly getEmployee: GetEmployeeUseCase;
    readonly logger: PinoLogger;
}

/**
 * Собирает адаптеры и use cases Google. Вызывается только при `GoogleSettings.enabled`:
 * при выключенной интеграции клиенты Google не создаются.
 */
export function createFilesAgentGoogle(input: FilesAgentGoogleInput): FilesAgentGoogle {
    const { google, config } = input;
    const clientEmail: string | undefined = config.get('GOOGLE_SERVICE_ACCOUNT_EMAIL', {
        infer: true,
    });
    const privateKey: string | undefined = config.get('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY', {
        infer: true,
    });
    if (
        !google.enabled ||
        clientEmail === undefined ||
        clientEmail === '' ||
        privateKey === undefined ||
        privateKey === '' ||
        google.sharedDriveId === null
    )
        throw new Error('Google integration is not configured');

    const clients = new GoogleApiClients({ clientEmail, privateKey });
    const retry = { maxRetries: google.maxRetries };
    const drive = new GoogleDriveAdapter({
        drive: clients.drive,
        sharedDriveId: google.sharedDriveId,
        folderId: google.folderId,
        retry,
        accessToken: () => clients.accessToken(),
    });
    const docsPort = new GoogleDocsAdapter({ docs: clients.docs, drive: clients.drive, retry });
    const sheetsPort = new GoogleSheetsAdapter({ sheets: clients.sheets, retry });
    const slidesPort = new GoogleSlidesAdapter({ slides: clients.slides, retry });
    const rasterizer = new PdfJsPageRasterizer();
    const reviewModel = createChatModel(config, google.reviewModel);
    const review = new OpenAiDocumentReview(
        { invoke: (messages) => reviewModel.invoke(messages) },
        input.logger,
    );
    const ledgers = new VerificationLedgers(google.reviewMaxRounds);
    const journal = new SlideChangeJournal();

    const files = new GoogleFilesUseCases(drive, input.userFiles, google.templates, ledgers);
    const deps = {
        files,
        docs: new GoogleDocsUseCases(drive, docsPort, files, google.templates),
        sheets: new GoogleSheetsUseCases(drive, sheetsPort, files, google.templates),
        slides: new GoogleSlidesUseCases(
            drive,
            slidesPort,
            files,
            google.templates,
            input.factory,
            input.storage,
            journal,
            input.logger,
        ),
        verify: new VerifyGoogleFileUseCase(
            files,
            drive,
            slidesPort,
            sheetsPort,
            docsPort,
            rasterizer,
            review,
            input.resizer,
            ledgers,
            journal,
            {
                reviewMaxPages: google.reviewMaxPages,
                reviewImageMaxSidePx: google.reviewImageMaxSidePx,
            },
            input.logger,
        ),
        deliver: new DeliverGoogleFileUseCase(
            files,
            drive,
            ledgers,
            new AuthEmployeeEmailAdapter(input.getEmployee),
            input.publish,
            input.factory,
            input.storage,
        ),
    };
    return { deps, templates: google.templates.list() };
}
