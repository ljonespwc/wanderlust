import {AsyncLocalStorage} from 'node:async_hooks';
import {db} from './db';
import {HttpError} from './errors';
import type {Person} from './types';

// HTTP handlers establish this scope before reading any trip-owned data.
// Operator scripts and the queue worker are trusted internal callers.
const identity=new AsyncLocalStorage<Person>();
export const asUser=<T>(user:Person,fn:()=>T):T=>identity.run(user,fn);
export const currentUser=()=>identity.getStore();
export function isMember(userId:string,tripId:string){
 return Boolean(db().prepare('SELECT 1 FROM trip_members WHERE user_id=? AND trip_id=?').get(userId,tripId));
}
export function requireTrip(tripId:string,user=currentUser()){
 if(user&&!isMember(user.id,tripId))throw new HttpError('This trip was not found.',404);
}
export function requireOwner(user:Person,tripId:string){
 const member=db().prepare('SELECT role FROM trip_members WHERE trip_id=? AND user_id=?').get(tripId,user.id) as {role:string}|undefined;
 if(!member)throw new HttpError('This trip was not found.',404);
 if(member.role!=='owner')throw new HttpError('Only the trip owner can manage sharing.',403);
}
export function homePeople(userId:string):Person[]{
 return db().prepare(`SELECT id,name,image FROM user WHERE id=? OR
 (profile_group IS NOT NULL AND profile_group=(SELECT profile_group FROM user WHERE id=?)) ORDER BY name`).all(userId,userId) as Person[];
}
export function tripPeople(tripId:string):Person[]{
 return db().prepare('SELECT u.id,u.name,u.image FROM user u JOIN trip_members m ON m.user_id=u.id WHERE m.trip_id=? ORDER BY u.name').all(tripId) as Person[];
}
export function canSeeAvatar(viewerId:string,ownerId:string){
 return viewerId===ownerId||homePeople(viewerId).some(p=>p.id===ownerId)||Boolean(db().prepare('SELECT 1 FROM trip_members a JOIN trip_members b ON a.trip_id=b.trip_id WHERE a.user_id=? AND b.user_id=?').get(viewerId,ownerId));
}
