import {z} from 'zod';
import {bookingError} from './bookings';
import {HttpError} from './errors';
import type {Details} from './types';

export const text = (max=2000) => z.string().trim().max(max);
export const id = z.string().min(1).max(80);
export const category = z.enum(['stay','flight','train','activity','tour','hike','food','other']);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v,'Enter a valid date.').nullable();
export const url = text(3000).refine(v=>!v || validUrl(v),'Use a public http or https link without a username or password.');
function validUrl(v:string) { try {const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;} }
export const ideaFields = z.object({title:text(160).min(1),category,url:url.default(''),location:text(200).default(''),note:text(8000).default(''),details:z.record(z.string(),z.union([z.string().max(2000),z.number().finite(),z.null()])).default({})});
export function normalizeDetails(input:Details):Details {
  const d={...input};
  if(typeof d.price==='string'){
    if(d.price.trim()===''){d.amount_minor=null;delete d.price;}
    else {
    const currency=String(d.currency||'').toUpperCase();
    if(!/^[A-Z]{3}$/.test(currency))throw new HttpError('Add a three-letter currency, such as CAD or EUR.');
    const digits=new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits ?? 2;
    if(!new RegExp(`^\\d{1,9}(?:\\.\\d{1,${Math.max(digits,1)}})?$`).test(d.price) || (digits===0 && d.price.includes('.')))throw new HttpError('Use a non-negative price with the correct decimal places for this currency.');
    const parts=d.price.split('.');d.amount_minor=Number(parts[0])*10**digits+Number((parts[1]||'').padEnd(digits,'0'));d.currency=currency;d.currency_digits=digits;delete d.price;
    }
  }
  for(const key of ['departureZone','arrivalZone']) if(d[key]) {try {new Intl.DateTimeFormat('en',{timeZone:String(d[key])});}catch{throw new HttpError('Use a valid time zone such as America/Vancouver or Europe/Lisbon.');}}
  const error=bookingError(d);if(error)throw new HttpError(error);
  return d;
}
