import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { AppError, NotFoundError, ValidationError } from '../utils/errors.js';
import { recordActivity } from './historyService.js';

const SALT_ROUNDS = 12;

export async function listUsers() {
  return User.find().sort({ createdAt: 1 }).lean();
}

export async function createUser({ email, displayName, password, role }, actor) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });

  if (existing) {
    throw new AppError(409, 'DUPLICATE_USER', 'A user with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const created = await User.create({
    email: normalizedEmail,
    displayName: displayName.trim(),
    passwordHash,
    role,
    isActive: true
  });

  await recordActivity({
    actionType: 'user_create',
    status: 'succeeded',
    actor: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    newValue: { email: created.email, role: created.role }
  });

  return created.toJSON();
}

export async function updateUser(userId, updates, actor) {
  const target = await User.findById(userId);
  if (!target) {
    throw new NotFoundError('User not found.', 'USER_NOT_FOUND');
  }

  const demotingOrDeactivatingAdmin =
    target.role === 'admin' &&
    ((updates.role && updates.role !== 'admin') || updates.isActive === false);

  if (demotingOrDeactivatingAdmin) {
    const remainingActiveAdmins = await User.countDocuments({
      _id: { $ne: target._id },
      role: 'admin',
      isActive: true
    });

    if (remainingActiveAdmins === 0) {
      throw new ValidationError('Cannot remove or deactivate the last active Admin account.');
    }
  }

  const previousValue = {
    role: target.role,
    isActive: target.isActive,
    displayName: target.displayName
  };

  if (updates.role !== undefined) target.role = updates.role;
  if (updates.isActive !== undefined) target.isActive = updates.isActive;
  if (updates.displayName !== undefined) target.displayName = updates.displayName.trim();

  await target.save();

  await recordActivity({
    actionType: 'user_update',
    status: 'succeeded',
    actor: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    previousValue,
    newValue: {
      role: target.role,
      isActive: target.isActive,
      displayName: target.displayName
    },
    details: { targetUserId: String(target._id), targetEmail: target.email }
  });

  return target.toJSON();
}
