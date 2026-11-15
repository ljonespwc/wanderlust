import {randomUUID} from 'node:crypto';
import {databaseBinding} from './bindings';
import {HttpError} from '../errors';
import type {Statement,WriteGuard} from '../sql-types';
import {uncertainWrite} from '../sql-types';

export async function first<T>(query:Statement):Promise<T|undefined>{
  return await databaseBinding().prepare(query.sql).bind(...query.values).first<T>()??undefined;
}
export async function all<T>(query:Statement):Promise<T[]>{
  return (await databaseBinding().prepare(query.sql).bind(...query.values).all<T>()).results;
}
export async function readBatch(queries:Statement[]):Promise<unknown[][]>{
  const db=databaseBinding();
  return (await db.batch(queries.map(query=>db.prepare(query.sql).bind(...query.values)))).map(result=>result.results);
}
// Guards and dependent writes commit together. A zero-row UPDATE alone is not
// a guard: D1 would still commit the following membership/activity writes.
export async function commit(statements:Statement[],guards:WriteGuard[]=[]){
  const db=databaseBinding(),id=randomUUID();
  const checks=guards.map((guard,index)=>db.prepare(`INSERT INTO cloudflare_write_guards(id,valid) VALUES (?,CASE WHEN EXISTS(${guard.query.sql}) THEN 1 ELSE 0 END)`).bind(`${id}:${index}`,...guard.query.values));
  try{
    const results=await db.batch([
      ...checks,
      ...statements.map(statement=>db.prepare(statement.sql).bind(...statement.values)),
      ...guards.map((_,index)=>db.prepare('DELETE FROM cloudflare_write_guards WHERE id=?').bind(`${id}:${index}`))
    ]);
    return results.slice(guards.length,guards.length+statements.length).map(result=>result.results);
  }catch(error){
    if(!String(error).includes('wanderlust_write_guard')){
      // A reported SQL constraint/statement failure aborts the batch. Transport
      // errors and unclassified failures may follow a successful commit.
      if(/D1_ERROR:.*\bSQLITE_(?:CONSTRAINT|ERROR|MISMATCH|TOOBIG|RANGE)\b/s.test(String(error)))throw error;
      throw uncertainWrite(error);
    }
    // The batch already rolled back. Fresh reads are for the user-facing error,
    // never to decide whether an earlier partial write should be kept.
    for(const guard of guards)if(!await first(guard.query))throw guard.error;
    throw new HttpError('This changed while you were saving. Refresh and try again.',409);
  }
}
