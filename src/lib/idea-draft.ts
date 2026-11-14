import type {Idea,IdeaDraft} from './types';

export type FormDraft=IdeaDraft&{booked:boolean;jobId:string;candidateId:string;saved?:{id:string;revision:number}};

export function ideaFormDraft(idea?:Idea):FormDraft{
 const details={...idea?.details};
 if(typeof details.amount_minor==='number')details.price=String(details.amount_minor/10**Number(details.currency_digits??2));
 return {title:idea?.title||'',category:idea?.category||'other',url:idea?.url||'',location:idea?.location||'',note:idea?.note||'',details,booked:Boolean(idea?.booked),jobId:'',candidateId:''};
}

export function unchangedIdeaDraft(form:FormDraft,idea?:Idea):boolean{
 if(!idea||form.saved||form.jobId||form.candidateId)return false;
 const base=ideaFormDraft(idea);
 return form.title===base.title&&form.category===base.category&&form.url===base.url&&form.location===base.location&&form.note===base.note&&form.booked===base.booked
  &&Object.keys(form.details).length===Object.keys(base.details).length
  &&Object.entries(base.details).every(([key,value])=>Object.hasOwn(form.details,key)&&form.details[key]===value);
}

export function recoverIdeaDraft(current:Idea|undefined,base:Idea|undefined,form:FormDraft){
 // Untouched forms should follow saved changes. Real edits keep their original
 // revision so a concurrent change is caught by the server, never overwritten.
 if(current&&(!base||current.id!==base.id||unchangedIdeaDraft(form,base)))return {idea:current,form:ideaFormDraft(current)};
 return {idea:base,form};
}
