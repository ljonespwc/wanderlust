import { createHash } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import {first,commit} from '@/lib/sql';
import {query} from '@/lib/sql-types';
import {writableGuard} from '@/lib/sql-access';
import { checkOrigin, HttpError } from '@/lib/auth';
import { failure, jsonBody } from '@/lib/http';
import {parse} from '@/lib/validation';
export const runtime='nodejs';
export async function POST(request:Request){try{
  checkOrigin(request);const p=parse(z.object({token:z.string().min(40).max(150),password:z.string().min(12).max(128)}),await jsonBody(request));
  const tokenHash=createHash('sha256').update(p.token).digest('hex');
  const live=query("SELECT e.*,u.name,u.email FROM enrollments e JOIN user u ON u.id=e.user_id WHERE token_hash=? AND used_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')",tokenHash);
  const invite=await first<{user_id:string;name:string;email:string}>(live);
  if(!invite)throw new HttpError('This setup link has expired or already been used. Ask Lance for a new one.');
  const password=await hashPassword(p.password);
  await commit([
    query('UPDATE enrollments SET used_at=? WHERE token_hash=?',new Date().toISOString(),tokenHash),
    query("UPDATE account SET password=?,updatedAt=? WHERE userId=? AND providerId='credential'",password,Date.now(),invite.user_id),
    query('DELETE FROM session WHERE userId=?',invite.user_id),
    query('DELETE FROM push_subscriptions WHERE user_id=?',invite.user_id)
  ],[writableGuard(),{query:query(`SELECT 1 FROM (${live.sql}) WHERE user_id=?`,...live.values,invite.user_id),error:new HttpError('This setup link has expired or already been used. Ask Lance for a new one.')}]);
  return Response.json({name:invite.name,email:invite.email});
}catch(e){return failure(e);}}
