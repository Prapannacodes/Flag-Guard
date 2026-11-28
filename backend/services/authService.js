import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { AppError, AuthenticationError } from '../utils/errors.js';
import { recordActivity } from './historyService.js';

export async function loginWithEmailAndPassword({ email, password }, appConfig = config) {
  if (!appConfig.hasValidJwtSecret) {
    throw new AppError(
      500,
      'AUTH_CONFIG_ERROR',
      'Server JWT_SECRET is missing or uses an unsafe placeholder.'
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user || !user.isActive) {
    await recordActivity({
      actionType: 'auth_login',
      status: 'failed',
      actorEmail: normalizedEmail,
      details: { reason: 'unknown_or_inactive_user' }
    });
    throw new AuthenticationError('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    await recordActivity({
      actionType: 'auth_login',
      status: 'failed',
      actor: user._id,
      actorEmail: user.email,
      actorRole: user.role,
      details: { reason: 'password_mismatch' }
    });
    throw new AuthenticationError('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = jwt.sign(
    {
      sub: String(user._id),
      role: user.role
    },
    appConfig.jwtSecret,
    { expiresIn: appConfig.jwtExpiresIn }
  );

  await recordActivity({
    actionType: 'auth_login',
    status: 'succeeded',
    actor: user._id,
    actorEmail: user.email,
    actorRole: user.role
  });

  return {
    token,
    user: {
      id: String(user._id),
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      lastLoginAt: user.lastLoginAt
    }
  };
}

export async function recordLogout(actor) {
  if (!actor) return;

  await recordActivity({
    actionType: 'auth_logout',
    status: 'succeeded',
    actor: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role
  });
}
