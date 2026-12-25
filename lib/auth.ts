import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { z } from "zod";
import { query } from "./db";
import { AppError } from "./errors";
import { type Allergen, CITIES, type City, type credentialsSchema, type Profile } from "./schemas";

export type User = {
  id: string; email: string | null; diet: Profile["diet"]; allergens: Allergen[]; city: City;
  address: string; lat: number; lng: number; budget: number | null;
};
export const USER_COLUMNS = "u.id, u.email, u.diet, u.allergens, u.city, u.address, u.lat, u.lng, u.budget";
export const SESSION_COOKIE = "twiggy_session";
export const TOKEN_DAYS = 45;

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(":").map((h) => Buffer.from(h, "hex"));
  return timingSafeEqual(await derive(password, salt, 64), hash);
}

// shortcut: delivery distance is measured from the city centre, geocode the address when a maps key exists
const location = (p: Profile) => ({ ...CITIES[p.city], address: p.address ?? `${p.city} city centre` });

export async function createUser(profile: Profile, login?: z.infer<typeof credentialsSchema>) {
  const { lat, lng, address } = location(profile);
  const [user] = await query<{ id: string }>(
    `INSERT INTO users (email, password_hash, diet, allergens, city, address, lat, lng, budget)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (email) DO NOTHING RETURNING id`,
    [login?.email ?? null, login ? await hashPassword(login.password) : null, profile.diet, profile.allergens, profile.city, address, lat, lng, profile.budget],
  );
  if (!user) throw new AppError("email_taken", "An account with this email already exists", 409);
  return user.id;
}

export async function updateProfile(userId: string, profile: Profile) {
  const { lat, lng, address } = location(profile);
  await query("UPDATE users SET diet=$2, allergens=$3, city=$4, address=$5, lat=$6, lng=$7, budget=$8 WHERE id=$1", [
    userId, profile.diet, profile.allergens, profile.city, address, lat, lng, profile.budget,
  ]);
}

export async function logIn({ email, password }: z.infer<typeof credentialsSchema>) {
  const [user] = await query<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE email=$1", [email]);
  // Hash even when the email is unknown, so response time does not reveal which emails exist.
  const ok = await passwordMatches(password, user?.password_hash ?? `${"0".repeat(32)}:${"0".repeat(128)}`);
  if (!user || !ok) throw new AppError("bad_login", "Wrong email or password", 401);
  return user.id;
}

export async function issueToken(userId: string) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await query("INSERT INTO tokens (hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))", [sha256(token), userId, TOKEN_DAYS]);
  return token;
}

export const revokeToken = (token: string) => query("DELETE FROM tokens WHERE hash=$1", [sha256(token)]);

export async function userForToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const [user] = await query<User>(
    `SELECT ${USER_COLUMNS} FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.hash=$1 AND t.expires_at > now()`,
    [sha256(token)],
  );
  return user ?? null;
}

export const bearerToken = (req: Request) => req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
