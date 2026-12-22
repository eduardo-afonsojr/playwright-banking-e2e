import bcrypt from "bcryptjs";

const COST = 10;

/** Hash of a random password that was thrown away. Same cost as real ones. */
const DECOY_HASH =
  "$2b$10$MaZ7Lr.jZFMBkE/.q.pqYO.u04E7K/.ME.B0znEcdBzSITSKD.nGu";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}

/**
 * Checks a password against a user's hash. When there is no such user, pass
 * undefined: the check always fails, but takes as long as a real one, so the
 * response time does not reveal which usernames exist.
 */
export async function verifyPassword(
  password: string,
  hash: string | undefined,
): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? DECOY_HASH);
  return hash !== undefined && matches;
}
