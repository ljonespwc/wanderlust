import {restaurantTipFields,restaurantTipLabels,hasRestaurantTips,isGoogleRestaurantFact} from '@/lib/restaurant-tips';
import {activityTipFields,activityTipLabels,hasActivityTips} from '@/lib/activity-tips';
import type {Details,Idea} from '@/lib/types';

export function practicalLabel(key:string){return (Object.hasOwn(restaurantTipLabels,key)?restaurantTipLabels[key]:undefined)||(Object.hasOwn(activityTipLabels,key)?activityTipLabels[key]:undefined)||key.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase());}
export function PracticalFacts({idea,details=idea.details,googleRestaurant=false,emptyMessage}:{idea:Idea;details?:Details;googleRestaurant?:boolean;emptyMessage?:string}){
 const restaurant=idea.category==='food';
 const tips=restaurant&&hasRestaurantTips(details)?restaurantTipFields(details):hasActivityTips(details)?activityTipFields(details):[];
 const rawPrice=details.price!==undefined&&details.price!==null&&details.price!=='';
 const facts=Object.entries(details).filter(([k,v])=>!(idea.category==='train'&&['origin','destination','operator','trainNumber','departure','arrival'].includes(k))&&!k.startsWith('_')&&!['amount_minor','currency_digits','evidenceDate','evidenceNotes','checkedAt','photoCredit'].includes(k)&&(k!=='currency'||rawPrice)&&v!==''&&v!==null&&!tips.some(([key])=>key===k)&&!(googleRestaurant&&isGoogleRestaurantFact(k)));
 const amount=!rawPrice&&typeof details.amount_minor==='number',booking=Boolean(idea.booked)||['stay','flight','train','tour'].includes(idea.category);
 const notes=restaurant&&details._restaurantTipsVersion==='1'?details._restaurantTipsNotes:details.evidenceNotes;
 return <div className="practical-content">
  {facts.length||amount||booking?<section className="idea-facts"><dl>
   {facts.map(([k,v])=><div key={k}><dt>{practicalLabel(k)}</dt><dd>{String(v)}</dd></div>)}
   {amount?<div><dt>Price</dt><dd>{new Intl.NumberFormat('en-CA',{style:'currency',currency:String(details.currency||'CAD')}).format(Number(details.amount_minor)/10**Number(details.currency_digits??2))}</dd></div>:null}
   {booking?<div><dt>Booking</dt><dd>{idea.booked?'Booked by you':'Not booked'}</dd></div>:null}
  </dl></section>:!tips.length&&!googleRestaurant&&emptyMessage?<p className="muted">{emptyMessage}</p>:null}
  {tips.length?<section className="idea-facts" aria-label={restaurant?'Scout’s tips':'A few things worth knowing'}><h3>{restaurant?'Scout’s tips':'A few things worth knowing'}</h3><dl>{tips.map(([key,value])=><div key={key}><dt>{practicalLabel(key)}</dt><dd>{String(value)}</dd></div>)}</dl></section>:null}
  {notes?<p className="evidence-gap">{String(notes)}</p>:null}
 </div>;
}
