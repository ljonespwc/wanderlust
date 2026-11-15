import type {HttpError} from './errors';
export type SqlValue=string|number|null;
export type Statement={sql:string;values:SqlValue[]};
export type WriteGuard={query:Statement;error:HttpError};
export const query=(sql:string,...values:SqlValue[]):Statement=>({sql,values});
