import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { db } from './db';
import {asUser} from './access';
import {HttpError} from './errors';
export {HttpError} from './errors';
export async function withUser<T>(headers:Headers,fn:(user:Awaited<ReturnType<typeof userFrom>>)=>Promise<T>){const user=await userFrom(headers);return asUser(user,()=>fn(user));}
let instance: ReturnType<typeof createAuth> | undefined;
export function origins() { return (process.env.WANDERLUST_ORIGINS || 'http://localhost:3226,http://127.0.0.1:3226').split(',').map(s=>s.trim()); }
export function authOptions() {
    if (!process.env.BETTER_AUTH_SECRET) throw new Error('Sign-in is not configured.');
    return {
      appName: 'Wanderlust', database: db(), secret: process.env.BETTER_AUTH_SECRET,
      baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3226',
      trustedOrigins: origins(), emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
      advanced: { cookiePrefix: 'wanderlust' },
      rateLimit: { enabled: true, storage: 'database', window: 60, max: 30 },
      session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 }
    } satisfies BetterAuthOptions;
}
function createAuth() { return betterAuth(authOptions()); }
export function auth() { return instance ??= createAuth(); }
export async function userFrom(headers: Headers) {
  const session = await auth().api.getSession({ headers });
  if (!session) throw new HttpError('Please sign in to continue.', 401);
  return session.user;
}

export function checkOrigin(request:Request) {
  const origin = request.headers.get('origin');
  if (!origin || !origins().includes(origin)) throw new HttpError('This request did not come from Wanderlust.', 403);
}
