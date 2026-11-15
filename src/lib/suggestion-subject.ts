import type {Candidate,IdeaDraft} from './types';
type Subject=Pick<IdeaDraft,'title'|'location'|'category'|'url'>;
const words=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const link=(s:string)=>{try{const u=new URL(s);for(const key of [...u.searchParams.keys()])if(/^utm_|^(gclid|fbclid)$/.test(key))u.searchParams.delete(key);u.searchParams.sort();return u.toString().replace(/\/$/,'');}catch{return s.trim();}};
export function suggestionSubjectEdited(before:Subject,after:Subject){
 return words(before.title)!==words(after.title)||words(before.location)!==words(after.location)||before.category!==after.category||link(before.url)!==link(after.url);
}
export function differentSubjectDetails(candidate:Candidate,edited:IdeaDraft['details']={}){
 // Keep only deliberate manual edits, never unchanged facts from the old place.
 return Object.fromEntries(Object.entries(edited).filter(([key,value])=>!key.startsWith('_')&&!['evidenceDate','evidenceNotes','photoCredit'].includes(key)&&value!==candidate.details[key]));
}
