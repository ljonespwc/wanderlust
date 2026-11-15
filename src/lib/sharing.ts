import {randomUUID,randomBytes} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {z} from 'zod';
import {all,first,commit} from '@/lib/sql';
import {query,type Statement,type WriteGuard} from './sql-types';
import {emailReady} from './email';
import {HttpError} from './errors';
import {emailSchema,tokenHash} from './account-values';
import type {Person} from './types';
type Invitation={id:string;trip_id:string;email:string;invited_by:string;expires_at:string;title:string;inviter:string;existing:number};
const now=()=>new Date().toISOString();
const unavailable=()=>new HttpError('This invitation has expired or been used. Ask for a new link.',404);
const memberQuery=(userId:string,tripId:string)=>query('SELECT role FROM trip_members WHERE user_id=? AND trip_id=?',userId,tripId);
const ownerQuery=(userId:string,tripId:string)=>query("SELECT 1 FROM trip_members WHERE user_id=? AND trip_id=? AND role='owner'",userId,tripId);
const writableGuard=():WriteGuard=>({query:query("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM app_settings WHERE key='maintenance' AND value='1')"),error:new HttpError('A backup is in progress. Please try again shortly.',503)});
const ownerGuard=(userId:string,tripId:string):WriteGuard=>({query:ownerQuery(userId,tripId),error:new HttpError('Only the trip owner can manage sharing.',403)});
async function requireOwner(user:Person,tripId:string){
  const member=await first<{role:string}>(memberQuery(user.id,tripId));
  if(!member)throw new HttpError('This trip was not found.',404);
  if(member.role!=='owner')throw new HttpError('Only the trip owner can manage sharing.',403);
}
function invitationQuery(token:string,expected?:Invitation){
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new HttpError('This invitation is no longer available.',404);
  return query(`SELECT i.*,t.title,u.name inviter,EXISTS(SELECT 1 FROM user WHERE lower(email)=i.email) existing
    FROM trip_invitations i JOIN trips t ON t.id=i.trip_id JOIN user u ON u.id=i.invited_by
    JOIN trip_members m ON m.trip_id=i.trip_id AND m.user_id=i.invited_by AND m.role='owner'
    WHERE i.token_hash=? AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    AND i.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
    ${expected?'AND i.id=? AND i.trip_id=? AND i.email=? AND i.invited_by=?':''}`,tokenHash(token),...(expected?[expected.id,expected.trip_id,expected.email,expected.invited_by]:[]));
}
async function invitation(token:string){
  const invite=await first<Invitation>(invitationQuery(token));
  if(!invite)throw unavailable();
  return invite;
}
export async function sharingState(user:Person,tripId:string){
  const members=await all<{id:string;name:string;image:string|null;role:string}>(query(`SELECT u.id,u.name,u.image,m.role FROM trip_members m JOIN user u ON u.id=m.user_id
    WHERE m.trip_id=? AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=?) ORDER BY m.role DESC,u.name`,tripId,tripId,user.id));
  const invitations=await all<{id:string;email:string;expires_at:string}>(query(`SELECT id,email,expires_at FROM trip_invitations WHERE trip_id=?
    AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?
    AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=? AND role='owner') ORDER BY created_at DESC`,tripId,now(),tripId,user.id));
  // Recheck after I/O; a revoked member must not receive the fetched state.
  const member=await first<{role:string}>(memberQuery(user.id,tripId));
  if(!member)throw new HttpError('This trip was not found.',404);
  const owner=member.role==='owner';
  return {members,invitations:owner?invitations:[],owner};
}
export async function inviteToTrip(user:Person,tripId:string,rawEmail:string){
  await requireOwner(user,tripId);const email=emailSchema.parse(rawEmail);
  const trip=await first<{title:string}>(query('SELECT title FROM trips WHERE id=?',tripId));
  if(!trip)throw new HttpError('This trip was not found.',404);
  const token=randomBytes(32).toString('base64url'),id=randomUUID(),stamp=now();
  await commit([
    query('UPDATE trip_invitations SET revoked_at=? WHERE trip_id=? AND email=? AND accepted_at IS NULL AND revoked_at IS NULL',stamp,tripId,email),
    query('INSERT INTO trip_invitations(id,trip_id,email,invited_by,token_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?)',id,tripId,email,user.id,tokenHash(token),new Date(Date.now()+7*86400_000).toISOString(),stamp)
  ],[writableGuard(),ownerGuard(user.id,tripId),{
    query:query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM trip_members m JOIN user u ON u.id=m.user_id WHERE m.trip_id=? AND lower(u.email)=?)',tripId,email),
    error:new HttpError('This person is already part of the trip.')
  }]);
  return {url:`${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/join#token=${token}`,tripTitle:trip.title};
}
export async function revokeInvitation(user:Person,tripId:string,id:string){
  await requireOwner(user,tripId);
  await commit([query('UPDATE trip_invitations SET revoked_at=? WHERE id=? AND trip_id=? AND accepted_at IS NULL',now(),id,tripId)],[writableGuard(),ownerGuard(user.id,tripId)]);
}
export async function removeMember(user:Person,tripId:string,userId:string){
  await requireOwner(user,tripId);
  await commit([
    query('DELETE FROM trip_members WHERE trip_id=? AND user_id=?',tripId,userId),
    query('DELETE FROM activity WHERE trip_id=? AND recipient_id=?',tripId,userId),
    query("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE trip_id=? AND user_id=? AND status IN ('queued','researching')",now(),tripId,userId)
  ],[writableGuard(),ownerGuard(user.id,tripId),{
    query:query("SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=? AND role='editor'",tripId,userId),error:new HttpError('Trip owners cannot be removed.')
  }]);
}
export async function invitationInfo(token:string){
  const invite=await invitation(token);
  return {title:invite.title,inviter:invite.inviter,email:invite.email,existing:!!invite.existing};
}
export async function acceptInvitation(token:string,user:{id:string;email:string}|null,details?:{name:string;password:string}){
  const invite=await invitation(token),verifiedEmail=emailReady();
  const verified=query('SELECT 1 FROM user WHERE id=? AND lower(email)=? AND emailVerified=1',user?.id||'',invite.email);
  if(verifiedEmail&&(!user||!await first(verified)))throw new HttpError('Verify the email on this invitation before joining.',403);
  const existing=await first<{id:string}>(query('SELECT id FROM user WHERE lower(email)=?',invite.email));
  if(existing&&(!user||user.id!==existing.id||user.email.toLowerCase()!==invite.email))throw new HttpError('Sign in with the email on this invitation to join.',403);
  if(!existing&&user)throw new HttpError('Sign out before setting up the invited account.',409);
  const input=existing?null:z.object({name:z.string().trim().min(1).max(80),password:z.string().min(12).max(128)}).parse(details);
  const password=input?await hashPassword(input.password):null;
  const personId=existing?.id||randomUUID(),stamp=Date.now(),statements:Statement[]=[];
  const guards=[writableGuard(),{query:invitationQuery(token,invite),error:unavailable()}];
  if(verifiedEmail)guards.push({query:verified,error:new HttpError('Verify the email on this invitation before joining.',403)});
  if(existing)guards.push({query:query('SELECT 1 FROM user WHERE id=? AND lower(email)=?',personId,invite.email),error:new HttpError('Sign in with the email on this invitation to join.',403)});
  else{
    guards.push({query:query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM user WHERE lower(email)=?)',invite.email),error:new HttpError('This account now exists. Sign in to join.',409)});
    statements.push(
      query('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)',personId,input!.name,invite.email,stamp,stamp),
      query("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)",randomUUID(),personId,personId,password,stamp,stamp)
    );
  }
  statements.push(query("INSERT INTO trip_members(trip_id,user_id,role) VALUES(?,?,'editor') ON CONFLICT(trip_id,user_id) DO NOTHING",invite.trip_id,personId),query('UPDATE trip_invitations SET accepted_at=? WHERE id=?',now(),invite.id));
  await commit(statements,guards);
  return {tripId:invite.trip_id,email:invite.email,created:!existing};
}
