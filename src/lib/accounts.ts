import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {z} from 'zod';
import {db,now,maintenance} from './db';
import {HttpError} from './errors';
export const emailSchema=z.string().trim().toLowerCase().email().max(254);
export const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
export function checkWritable(){if(maintenance())throw new HttpError('A backup is in progress. Please try again shortly.',503);}
export function insertAccount(name:string,email:string,passwordHash:string){
 const id=randomUUID(),stamp=Date.now();
 db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(id,name,email,stamp,stamp);
 db().prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)").run(randomUUID(),id,id,passwordHash,stamp,stamp);
 return {id,name};
}
// Operator-only provisioning. Existing accounts are never reset implicitly.
export async function createAccount(name:string,email:string){
 email=emailSchema.parse(email);name=z.string().trim().min(1).max(80).parse(name);
 if(db().prepare('SELECT 1 FROM user WHERE lower(email)=?').get(email))throw new HttpError('This email already has an account. It was left unchanged.',409);
 const password=await hashPassword(randomBytes(48).toString('base64url')),token=randomBytes(32).toString('base64url');
 return db().transaction(()=>{
  checkWritable();const user=insertAccount(name,email,password);
  db().prepare('INSERT INTO enrollments(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash(token),user.id,new Date(Date.now()+7*86400_000).toISOString());
  return {user,email,url:`${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/setup#token=${token}`,createdAt:now()};
 })();
}
