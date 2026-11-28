import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from './env.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { User } from '../models/User.js';

const SALT_ROUNDS = 12;

export async function seedUsersFromEnv(envSource = process.env) {
  const candidates = [
    {
      role: 'admin',
      emailEnv: 'SEED_ADMIN_EMAIL',
      passwordEnv: 'SEED_ADMIN_PASSWORD',
      email: envSource.SEED_ADMIN_EMAIL,
      displayName: envSource.SEED_ADMIN_NAME || 'FlagGuard Admin',
      password: envSource.SEED_ADMIN_PASSWORD
    },
    {
      role: 'promoter',
      emailEnv: 'SEED_PROMOTER_EMAIL',
      passwordEnv: 'SEED_PROMOTER_PASSWORD',
      email: envSource.SEED_PROMOTER_EMAIL,
      displayName: envSource.SEED_PROMOTER_NAME || 'Release Promoter',
      password: envSource.SEED_PROMOTER_PASSWORD
    },
    {
      role: 'viewer',
      emailEnv: 'SEED_VIEWER_EMAIL',
      passwordEnv: 'SEED_VIEWER_PASSWORD',
      email: envSource.SEED_VIEWER_EMAIL,
      displayName: envSource.SEED_VIEWER_NAME || 'Audit Viewer',
      password: envSource.SEED_VIEWER_PASSWORD
    }
  ];

  const results = [];

  for (const candidate of candidates) {
    const email = (candidate.email || '').trim().toLowerCase();
    const password = (candidate.password || '').trim();

    if (!email || !password) {
      results.push({
        role: candidate.role,
        status: 'skipped_missing_env',
        reason: `Set ${candidate.emailEnv} and ${candidate.passwordEnv} (>= 8 chars) in .env to seed this role.`
      });
      continue;
    }

    if (password.length < 8) {
      results.push({
        role: candidate.role,
        email,
        status: 'skipped_password_too_short',
        reason: `${candidate.passwordEnv} must be at least 8 characters.`
      });
      continue;
    }

    const existing = await User.findOne({ email });
    if (existing) {
      results.push({ role: candidate.role, email, status: 'already_exists' });
      continue;
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    await User.create({
      email,
      displayName: candidate.displayName.trim(),
      passwordHash,
      role: candidate.role,
      isActive: true
    });

    results.push({ role: candidate.role, email, status: 'created' });
  }

  return results;
}

const isExecutedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isExecutedDirectly) {
  connectDatabase(config.mongodbUri)
    .then(() => seedUsersFromEnv(process.env))
    .then((summary) => {
      console.log('Seed summary:', JSON.stringify(summary, null, 2));

      const skipped = summary.filter((item) => item.status.startsWith('skipped_'));
      for (const item of skipped) {
        console.warn(`[Seed Notice] Skipped role '${item.role}' (${item.status}): ${item.reason}`);
      }

      const createdCount = summary.filter((item) => item.status === 'created').length;
      const existingCount = summary.filter((item) => item.status === 'already_exists').length;

      if (createdCount === 0 && existingCount === 0) {
        console.error(
          '[Seed Error] No users were created and no seeded accounts exist. Set passwords of at least 8 characters in .env (for example SEED_ADMIN_PASSWORD), then re-run npm run seed.'
        );
        process.exitCode = 1;
      } else if (createdCount === 0) {
        console.log('[Seed Notice] No new users were created; matching accounts already exist.');
      }
    })
    .catch((err) => {
      console.error('Failed to seed users:', err.message);
      process.exitCode = 1;
    })
    .finally(() => disconnectDatabase());
}
