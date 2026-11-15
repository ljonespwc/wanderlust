import type {HttpError} from './errors';
export type SqlValue=string|number|null;
export type Statement={sql:string;values:SqlValue[]};
export type WriteGuard={query:Statement;error:HttpError};
export const query=(sql:string,...values:SqlValue[]):Statement=>({sql,values});

// A lost D1 response does not prove rollback. Callers must preserve newly
// uploaded objects until the database outcome can be reconciled.
const uncertainWrites=new WeakSet<object>();
export function uncertainWrite(error:unknown){const value=error instanceof Error?error:new Error(String(error));uncertainWrites.add(value);return value;}
export const hasUncertainWrite=(error:unknown)=>typeof error==='object'&&error!==null&&uncertainWrites.has(error);
