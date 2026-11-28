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
      email: envSource.SEED_ADMIN_EMAIL,
      displayName: envSource.SEED_ADMIN_NAME || 'FlagGuard Admin',
      password: envSource.SEED_ADMIN_PASSWORD
    },
    {
      role: 'promoter',
      email: envSource.SEED_PROMOTER_EMAIL,
      displayName: envSource.SEED_PROMOTER_NAME || 'Release Promoter',
      password: envSource.SEED_PROMOTER_PASSWORD
    },
    {
      role: 'viewer',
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
      results.push({ role: candidate.role, status: 'skipped_missing_env' });
      continue;
    }

    if (password.length < 8) {
      results.push({ role: candidate.role, email, status: 'skipped_password_too_short' });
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
    })
    .catch((err) => {
      console.error('Failed to seed users:', err.message);
      process.exitCode = 1;
    })
    .finally(() => disconnectDatabase());
}
