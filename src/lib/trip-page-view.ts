import {dayName,dayContentsLabel} from './day-order';
import {isTransportCategory,type Category} from './types';

export type TripPageOptions={mode:'plan'|'highlights';showDates:boolean;showPhotos:boolean;includeStays:boolean;includeFlights:boolean;excludedIdeas:string[];excludedDays:string[];selectedIdeas:string[];sharedBy:string;intro:string;captions:Record<string,string>};
export const emptyTripPageOptions=():TripPageOptions=>({mode:'plan',showDates:true,showPhotos:false,includeStays:false,includeFlights:true,excludedIdeas:[],excludedDays:[],selectedIdeas:[],sharedBy:'',intro:'',captions:{}});
export type PagePhoto={id:string;credit:string;source:string;license:string};
export type PageIdea={id:string;title:string;category:Category;location:string;photo:PagePhoto|null;facts:string[];dates:string;caption?:string;flight?:{origin:string;destination:string;number:string;departure:string;arrival:string};train?:{origin:string;destination:string;number:string;departure:string;arrival:string}};
export type TripPageSource={title:string;destination:string;dates:string;cover:PagePhoto|null;ideas:PageIdea[];days:{id:string;title:string;date:string|null;items:string[];auto_title?:string}[]};
export type PublicTripPage={title:string;destination:string;dates:string;sharedBy:string;intro:string;cover:PagePhoto|null;stays:PageIdea[];days:{number:number;title:string;date:string|null;ideas:PageIdea[]}[]};
export function pageIdeaAllowed(idea:PageIdea,o:TripPageOptions){return (idea.category!=='stay'||o.includeStays)&&(!isTransportCategory(idea.category)||o.includeFlights)&&(o.mode==='highlights'?o.selectedIdeas.includes(idea.id):!o.excludedIdeas.includes(idea.id));}
export function projectTripPage(source:TripPageSource,o:TripPageOptions):PublicTripPage{
 const clean=(i:PageIdea):PageIdea=>({...i,photo:o.showPhotos&&!isTransportCategory(i.category)?i.photo:null,caption:o.captions?.[i.id]||'',dates:o.showDates?i.dates:''});
 const stays=source.ideas.filter(i=>i.category==='stay'&&pageIdeaAllowed(i,o)).map(clean);
 // Flight names can depend on the trip's outward route. Do not reuse that
 // context when another flight/day has been withheld from the shared page.
 const allFlightsVisible=source.ideas.filter(i=>i.category==='flight'&&source.days.some(d=>d.items.includes(i.id))).every(i=>pageIdeaAllowed(i,o)&&source.days.some(d=>d.items.includes(i.id)&&(o.mode!=='plan'||!o.excludedDays.includes(d.id))));
 const days=source.days.flatMap((d,index)=>{
  if(o.mode==='plan'&&o.excludedDays.includes(d.id))return [];
  const ideas=d.items.map(id=>source.ideas.find(i=>i.id===id)).filter((i):i is PageIdea=>Boolean(i&&i.category!=='stay'&&pageIdeaAllowed(i,o))).map(clean);
  // An automatic private name can mention an excluded stop. Reuse it only
  // when every source stop is visible; otherwise summarize visible titles.
  const canReuse=ideas.length===d.items.length&&(!ideas.some(i=>i.category==='flight')||allFlightsVisible);
  const title=dayName(d)||(canReuse?d.auto_title:'')||(ideas.length&&ideas.every(i=>i.category==='flight')?'Travel day':dayContentsLabel(ideas));
  return ideas.length||o.mode==='plan'?[{number:index+1,title,date:o.showDates?d.date:null,ideas}]:[];
 });
 return {title:source.title,destination:source.destination,dates:o.showDates?source.dates:'',sharedBy:o.sharedBy||'',intro:o.intro,cover:source.cover,stays,days};
}
export function pagePhotos(page:PublicTripPage){return [page.cover,...page.stays.map(i=>i.photo),...page.days.flatMap(d=>d.ideas.map(i=>i.photo))].filter((p):p is PagePhoto=>Boolean(p));}
export function pageCount(page:PublicTripPage){return page.stays.length+page.days.reduce((sum,d)=>sum+Math.max(1,d.ideas.length),0);}
