import {db} from './db';
import type {Statement,WriteGuard} from './sql-types';

export async function first<T>(query:Statement):Promise<T|undefined>{
  return db().prepare(query.sql).get(...query.values) as T|undefined;
}
export async function all<T>(query:Statement):Promise<T[]>{
  return db().prepare(query.sql).all(...query.values) as T[];
}
export function readBatchSync(queries:Statement[]):unknown[][]{
  return db().transaction(()=>queries.map(query=>db().prepare(query.sql).all(...query.values)))();
}
export async function readBatch(queries:Statement[]):Promise<unknown[][]>{return readBatchSync(queries);}
export function commitSync(statements:Statement[],guards:WriteGuard[]=[]){
  return db().transaction(()=>{
    for(const guard of guards)if(!db().prepare(guard.query.sql).get(...guard.query.values))throw guard.error;
    return statements.map(statement=>{
      const prepared=db().prepare(statement.sql);
      if(prepared.reader)return prepared.all(...statement.values);
      prepared.run(...statement.values);return [];
    });
  })();
}
export async function commit(statements:Statement[],guards:WriteGuard[]=[]){return commitSync(statements,guards);}
