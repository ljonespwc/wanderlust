import {z} from 'zod';
import {HttpError} from './errors';
export function parse<T>(schema:z.ZodType<T>,value:unknown):T {const r=schema.safeParse(value);if(!r.success)throw new HttpError(r.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join(' · '));return r.data;}
