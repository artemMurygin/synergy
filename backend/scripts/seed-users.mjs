// Initial load of departments and employees. Source: `--file <path>` or AUTH_SEED_FILE (JSON
// {"departments":[...],"users":[...]}, see db/seeds/users.example.json); the legacy AUTH_SEED_USERS
// (JSON array of {"login","password?","roles?"}) still works. `--file` wins over both variables;
// without it, setting both AUTH_SEED_FILE and AUTH_SEED_USERS is an error. Only new records are created, existing
// ones are skipped. Run after `npm run build`. Generated passwords go to stdout once and are never
// written to the application log. With `--passwords-out <path>` (or AUTH_SEED_PASSWORDS_FILE) they are
// merged into that file (0600) instead, to be claimed once via POST /admin/seed-passwords/claim.
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AuthSeedModule } from '../dist/modules/auth/auth-seed.module.js';
import {
    loadSeedInput,
    publishSeedReport,
    resolvePasswordsOut,
} from '../dist/modules/auth/application/seed-users.cli.js';
import { SeedPasswordVault } from '../dist/modules/auth/infrastructure/seed-password-vault.js';
import { SeedDirectoryUseCase } from '../dist/modules/auth/application/seed-users.use-case.js';

try {
    process.loadEnvFile();
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}

function fileArgument(args) {
    const inline = args.find((arg) => arg.startsWith('--file='));
    if (inline !== undefined) return inline.slice('--file='.length);
    const index = args.indexOf('--file');
    return index === -1 ? undefined : args[index + 1];
}

let input;
let passwordsOut;
try {
    passwordsOut = resolvePasswordsOut(
        process.argv.slice(2),
        process.env.AUTH_SEED_PASSWORDS_FILE,
    );
    input = loadSeedInput({
        cliFilePath: fileArgument(process.argv.slice(2)),
        filePath: process.env.AUTH_SEED_FILE,
        legacyUsers: process.env.AUTH_SEED_USERS,
        readFile: (path) => readFileSync(path, 'utf8'),
    });
} catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
}

const app = await NestFactory.createApplicationContext(AuthSeedModule, { logger: false });
try {
    const result = await app.get(SeedDirectoryUseCase).execute(input);
    const output = await publishSeedReport({
        result,
        passwordsFile:
            passwordsOut === undefined
                ? undefined
                : { path: passwordsOut, vault: new SeedPasswordVault(passwordsOut) },
        now: new Date(),
    });
    if (output.warning !== undefined) process.stderr.write(`${output.warning}\n`);
    process.stdout.write(`${output.report}\n`);
} catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
} finally {
    await app.close();
}
