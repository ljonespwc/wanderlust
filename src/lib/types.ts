import type { CompanionState } from './companion-types';
import type {TravelStyle} from './travel-style';
import type { Dining } from './place-types';
import type {ScoutScope} from './scout';
export type Category = 'stay'|'flight'|'train'|'activity'|'tour'|'hike'|'food'|'other';
export type Source = { title:string; url:string };
export type Details = Record<string,string|number|null>;
export type Person = {id:string;name:string;image?:string|null};
export type Trip = {id:string;title:string;destination:string;description:string;start_date:string|null;end_date:string|null;cover_id:string|null;archived:number;revision:number;idea_count?:number;both_count?:number};
export type Reaction = {idea_id:string;user_id:string;response:'love'|'interested'|'pass'|null;must_do:number};
export type Media = {id:string;idea_id:string|null;alt:string;source_url:string};
export type Idea = {id:string;trip_id:string;title:string;category:Category;url:string;location:string;note:string;details:Details;sources:Source[];contributor_id:string;origin:'human'|'ai';enriched:number;booked:number;revision:number;media:Media[];reactions:Reaction[];unscheduled_timing?:string};
export type Comment = {id:string;idea_id:string;user_id:string;body:string;created_at:string};
export type Day = {id:string;trip_id:string;title:string;date:string|null;position:number;auto_title?:string};
export type DayItem = {id:string;day_id:string;idea_id:string;timing:string;position:number};
export type PlanStop = {same_subject?:boolean;idea_id?:string;candidate_id?:string;title:string;timing:string};
export type DayDraft = {title:string;date:string|null;stops:PlanStop[]};
export type Planning = {day_id:string|null;title:string;date:string|null;draft?:DayDraft;version:number;applied_day_id?:string;dismissed?:boolean};
export type Candidate = {photo?:Media|null;photo_checked?:boolean;id:string;job_id:string;trip_id:string;title:string;category:Category;url:string;location:string;reason:string;details:Details;sources:Source[];gaps:string;status:'pending'|'accepted'|'dismissed';idea_id:string|null;target_idea_id:string|null;evidence_date:string;position:number;existing_idea_id?:string|null};
export type IdeaDraft = Pick<Idea,'title'|'category'|'url'|'location'|'note'|'details'>;
export type Job = {plan_conflict?:boolean;id:string;trip_id:string;kind:string;brief:string;status:'queued'|'researching'|'ready'|'failed'|'cancelled';summary:string;error:string;trip_revision:number;created_at:string;selected_ids:string[];sources:Source[];planning?:Planning;dining?:Dining;capture?:IdeaDraft;scout?:ScoutScope};
export type AppState = {canShare?:boolean;travelStyle:TravelStyle;user:Person;people:Person[];trips:Trip[];trip:Trip|null;ideas:Idea[];comments:Comment[];days:Day[];dayItems:DayItem[];jobs:Job[];candidates:Candidate[];aiReady:boolean;placesReady?:boolean;mapsReady?:boolean;companion:CompanionState};
export const categories:Category[] = ['stay','flight','train','activity','tour','hike','food','other'];
export const categoryLabels:Record<Category,string> = {stay:'Stays',flight:'Flights',train:'Trains',activity:'Activities',tour:'Tours',hike:'Hikes',food:'Food',other:'Other'};
export const detailFields:Record<Category,[string,string][]> = {
 stay:[['dates','Stay dates'],['nights','Nights'],['cancellation','Cancellation notes']],
 flight:[['airports','Airports'],['departure','Local departure date and time'],['departureZone','Departure time zone'],['arrival','Local arrival date and time'],['arrivalZone','Arrival time zone'],['stops','Stops'],['duration','Duration'],['baggage','Baggage / fare notes']],
 train:[],
 activity:[['duration','Duration'],['startTime','Required start time']],tour:[['duration','Duration'],['startTime','Required start time']],
 hike:[['distance','Distance'],['elevation','Elevation gain'],['difficulty','Difficulty'],['duration','Typical duration'],['access','Seasonal / access notes']],food:[],other:[]
};

export const isTransportCategory=(category:string)=>category==='flight'||category==='train';
