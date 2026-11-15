import {randomUUID,randomBytes} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {z} from 'zod';
import {db,now} from './db';
import {emailReady} from './email';
import {HttpError} from './errors';
import {requireOwner,requireTrip,isMember} from './access';
import {emailSchema,tokenHash,insertAccount,checkWritable} from './accounts';
import type {Person} from './types';
type Invitation={id:string;trip_id:string;email:string;invited_by:string;expires_at:string;accepted_at:string|null;revoked_at:string|null};
function invitation(token:string){
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new HttpError('This invitation is no longer available.',404);
 const row=db().prepare('SELECT * FROM trip_invitations WHERE token_hash=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?').get(tokenHash(token),now()) as Invitation|undefined;
 if(!row||!db().prepare("SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=? AND role='owner'").get(row.trip_id,row.invited_by))throw new HttpError('This invitation has expired or been used. Ask for a new link.',404);
 return row;
}
export function sharingState(user:Person,tripId:string){
 requireTrip(tripId,user);
 const owner=!!db().prepare("SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=? AND role='owner'").get(tripId,user.id);
 const members=db().prepare('SELECT u.id,u.name,u.image,m.role FROM trip_members m JOIN user u ON u.id=m.user_id WHERE m.trip_id=? ORDER BY m.role DESC,u.name').all(tripId);
 const invitations=owner?db().prepare('SELECT id,email,expires_at FROM trip_invitations WHERE trip_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC').all(tripId,now()):[];
 return {members,invitations,owner};
}
export function inviteToTrip(user:Person,tripId:string,rawEmail:string){
 requireOwner(user,tripId);const email=emailSchema.parse(rawEmail);
 return db().transaction(()=>{
  checkWritable();
  if(db().prepare('SELECT 1 FROM trip_members m JOIN user u ON u.id=m.user_id WHERE m.trip_id=? AND lower(u.email)=?').get(tripId,email))throw new HttpError('This person is already part of the trip.');
  db().prepare('UPDATE trip_invitations SET revoked_at=? WHERE trip_id=? AND email=? AND accepted_at IS NULL AND revoked_at IS NULL').run(now(),tripId,email);
  const token=randomBytes(32).toString('base64url'),id=randomUUID();
  db().prepare('INSERT INTO trip_invitations(id,trip_id,email,invited_by,token_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?)').run(id,tripId,email,user.id,tokenHash(token),new Date(Date.now()+7*86400_000).toISOString(),now());
  return {url:`${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/join#token=${token}`};
 })();
}
export function revokeInvitation(user:Person,tripId:string,id:string){
 requireOwner(user,tripId);checkWritable();db().prepare('UPDATE trip_invitations SET revoked_at=? WHERE id=? AND trip_id=? AND accepted_at IS NULL').run(now(),id,tripId);
}
export function removeMember(user:Person,tripId:string,userId:string){
 requireOwner(user,tripId);checkWritable();
 const member=db().prepare('SELECT role FROM trip_members WHERE trip_id=? AND user_id=?').get(tripId,userId) as {role:string}|undefined;
 if(!member||member.role==='owner')throw new HttpError('Trip owners cannot be removed.');
 db().transaction(()=>{
  db().prepare('DELETE FROM trip_members WHERE trip_id=? AND user_id=?').run(tripId,userId);
  db().prepare('DELETE FROM activity WHERE trip_id=? AND recipient_id=?').run(tripId,userId);
  db().prepare("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE trip_id=? AND user_id=? AND status IN ('queued','researching')").run(now(),tripId,userId);
 })();
}
export function invitationInfo(token:string){
 const invite=invitation(token);
 const trip=db().prepare('SELECT title FROM trips WHERE id=?').get(invite.trip_id) as {title:string};
 const inviter=db().prepare('SELECT name FROM user WHERE id=?').get(invite.invited_by) as {name:string};
 const existing=!!db().prepare('SELECT 1 FROM user WHERE lower(email)=?').get(invite.email);
 return {title:trip.title,inviter:inviter.name,email:invite.email,existing};
}
export async function acceptInvitation(token:string,user:{id:string;email:string}|null,details?:{name:string;password:string}){
 const first=invitation(token);
 if(emailReady()&&(!user||!db().prepare('SELECT 1 FROM user WHERE id=? AND lower(email)=? AND emailVerified=1').get(user.id,first.email)))throw new HttpError('Verify the email on this invitation before joining.',403);
 const existing=db().prepare('SELECT id FROM user WHERE lower(email)=?').get(first.email) as {id:string}|undefined;
 if(existing&&(!user||user.id!==existing.id||user.email.toLowerCase()!==first.email))throw new HttpError('Sign in with the email on this invitation to join.',403);
 if(!existing&&user)throw new HttpError('Sign out before setting up the invited account.',409);
 const input=existing?null:z.object({name:z.string().trim().min(1).max(80),password:z.string().min(12).max(128)}).parse(details);
 const password=input?await hashPassword(input.password):null;
 return db().transaction(()=>{
  checkWritable();const invite=invitation(token);
  // Recheck after password hashing: two simultaneous accepts cannot create or join twice.
  if(!existing&&db().prepare('SELECT 1 FROM user WHERE lower(email)=?').get(invite.email))throw new HttpError('This account now exists. Sign in to join.',409);
  const person=existing||insertAccount(input!.name,invite.email,password!);
  if(!isMember(person.id,invite.trip_id))db().prepare("INSERT INTO trip_members VALUES (?,?,'editor')").run(invite.trip_id,person.id);
  db().prepare('UPDATE trip_invitations SET accepted_at=? WHERE id=?').run(now(),invite.id);
  return {tripId:invite.trip_id,email:invite.email,created:!existing};
 })();
}
