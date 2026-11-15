import {db} from './db';
import {appStateQueries,assembleAppState} from './app-state-data';
import type {Person} from './types';

// Synchronous Node callers (including mutations) retain their existing API.
export function appState(user:Person,tripId?:string){
  return db().transaction(()=>{
    const data=Object.fromEntries(Object.entries(appStateQueries(user.id,tripId)).map(([key,q])=>[key,db().prepare(q.sql).all(...q.values)]));
    return assembleAppState(user,tripId,data);
  })();
}
