import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { db } from './db';
import {magicLink,emailOTP} from 'better-auth/plugins';
import {createAuthMiddleware,APIError} from 'better-auth/api';
import {emailReady,publicSignupEnabled,sendSignInLink,sendSignInCode} from './email';
import {asUser} from './access';
import {HttpError} from './errors';
export {HttpError} from './errors';
export async function withUser<T>(headers:Headers,fn:(user:Awaited<ReturnType<typeof userFrom>>)=>Promise<T>){const user=await userFrom(headers);return asUser(user,()=>fn(user));}
let instance: ReturnType<typeof createAuth> | undefined;
async function deliverEmail(send:()=>Promise<void>){try{await send();}catch{throw new APIError('SERVICE_UNAVAILABLE',{message:'That email could not be sent. Please try again shortly.'});}}
export function origins() { return (process.env.WANDERLUST_ORIGINS || 'http://localhost:3226,http://127.0.0.1:3226').split(',').map(s=>s.trim()); }
export function authOptions() {
    if (!process.env.BETTER_AUTH_SECRET) throw new Error('Sign-in is not configured.');
    return {
      appName: 'Wanderlust', database: db(), secret: process.env.BETTER_AUTH_SECRET,
      baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3226',
      trustedOrigins: origins(), emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
      advanced: { cookiePrefix: 'wanderlust' },
      plugins:[magicLink({expiresIn:600,storeToken:'hashed',disableSignUp:!emailReady(),rateLimit:{window:60,max:3},sendMagicLink:async({email,token,url})=>deliverEmail(()=>sendSignInLink(email,token,new URL(url).searchParams.get('callbackURL')))}),
        emailOTP({expiresIn:600,otpLength:6,allowedAttempts:5,storeOTP:'hashed',disableSignUp:!emailReady(),rateLimit:{window:60,max:3},sendVerificationOTP:async({email,otp,type})=>{if(type!=='sign-in')throw new APIError('BAD_REQUEST',{message:'Use email sign-in.'});await deliverEmail(()=>sendSignInCode(email,otp));}})],
      hooks:{before:createAuthMiddleware(async ctx=>{
        const path=ctx.path||'';
        if(!['/sign-in/magic-link','/magic-link/verify','/sign-in/email-otp'].includes(path)&&!path.startsWith('/email-otp/'))return;
        if(!emailReady())throw new APIError('SERVICE_UNAVAILABLE',{message:'Email sign-in is not available yet. Use your password for now.'});
        if(path.startsWith('/email-otp/')&&(path!=='/email-otp/send-verification-otp'||ctx.body?.type!=='sign-in'))throw new APIError('BAD_REQUEST',{message:'Use email sign-in.'});
        const email=typeof ctx.body?.email==='string'?ctx.body.email.trim().toLowerCase():'';
        if(email.endsWith('.local'))throw new APIError('BAD_REQUEST',{message:'Use a real email address.'});
        if(email&&!publicSignupEnabled()&&!db().prepare('SELECT 1 FROM user WHERE lower(email)=?').get(email)&&!db().prepare("SELECT 1 FROM trip_invitations i JOIN trip_members m ON m.trip_id=i.trip_id AND m.user_id=i.invited_by AND m.role='owner' WHERE i.email=? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>?").get(email,new Date().toISOString()))throw new APIError('FORBIDDEN',{message:'Use your trip invitation to get started.'});
      })},
      rateLimit: { enabled: true, storage: 'database', window: 60, max: 30 },
      session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 }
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
