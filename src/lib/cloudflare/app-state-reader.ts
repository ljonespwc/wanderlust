import {databaseBinding} from './bindings';
import {appStateQueries,assembleAppState} from '../app-state-data';
import type {Person} from '../types';

export async function readAppState(user:Person,tripId?:string){
  const db=databaseBinding(),queries=Object.entries(appStateQueries(user.id,tripId));
  const results=await db.batch(queries.map(([,q])=>db.prepare(q.sql).bind(...q.values)));
  return assembleAppState(user,tripId,Object.fromEntries(queries.map(([key],index)=>[key,results[index].results])));
}
