import argon2 from 'argon2';

/**
 * Argon2id password hashing.
 *
 * Argon2id is memory-hard, making password-guessing attacks more expensive.
 * Never store plaintext passwords.
 *
 * If you authenticate via OAuth providers only, you may not need this module.
 */

const ARGON2_OPTIONS = {
  memoryCost: 64 * 1024,   // 64 MiB
  timeCost: 3,             // 3 passes
  parallelism: 4,          // 4 lanes
  type: argon2.argon2id,
};

/**
 * Hash a plaintext password using Argon2id.
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * Verify a plaintext password against an Argon2id hash.
 * Returns true if the password matches, false otherwise.
 */
export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  try {
    return await argon2.verify(hash, password, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}
