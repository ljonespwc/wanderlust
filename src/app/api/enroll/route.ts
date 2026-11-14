import { createHash } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { db, now, maintenance } from '@/lib/db';
import { checkOrigin, HttpError } from '@/lib/auth';
import { failure, jsonBody } from '@/lib/http';
import { parse } from '@/lib/store';
export const runtime='nodejs';
export async function POST(request:Request){try{
  checkOrigin(request);const p=parse(z.object({token:z.string().min(40).max(150),password:z.string().min(12).max(128)}),await jsonBody(request));
  const tokenHash=createHash('sha256').update(p.token).digest('hex');
  const invite=db().prepare('SELECT e.*,u.name,u.email FROM enrollments e JOIN user u ON u.id=e.user_id WHERE token_hash=? AND used_at IS NULL AND expires_at>?').get(tokenHash,now()) as {user_id:string;name:string;email:string}|undefined;
  if(!invite)throw new HttpError('This setup link has expired or already been used. Ask Lance for a new one.');
  const password=await hashPassword(p.password);
  db().transaction(()=>{
    if(maintenance())throw new HttpError('A backup is in progress. Please try again shortly.',503);
    const result=db().prepare('UPDATE enrollments SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?').run(now(),tokenHash,now());
    if(!result.changes)throw new HttpError('This setup link has already been used.');
    db().prepare('UPDATE account SET password=?,updatedAt=? WHERE userId=? AND providerId=\'credential\'').run(password,Date.now(),invite.user_id);
    db().prepare('DELETE FROM session WHERE userId=?').run(invite.user_id);
    db().prepare('DELETE FROM push_subscriptions WHERE user_id=?').run(invite.user_id);
  })();return Response.json({name:invite.name,email:invite.email});
}catch(e){return failure(e);}}
