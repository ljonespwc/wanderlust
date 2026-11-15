import {createHash} from 'node:crypto';
import {z} from 'zod';
export const emailSchema=z.string().trim().toLowerCase().email().max(254);
export const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
