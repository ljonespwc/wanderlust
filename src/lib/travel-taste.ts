// Explicit choices shared by the survey, editor, validation, and Scout.
// Photos illustrate these labels; no preferences are inferred from the images.
export const priorities = [
 {id:'food',label:'Really good food',image:'market',value:'Give food quality and memorable meals extra weight.',categories:['food','day','tour']},
 {id:'value',label:'Money well spent',image:'apartment',value:'Prioritize good value and explain what a higher price buys.',categories:['stay','food','activity','tour','hike','other','day']},
 {id:'location',label:'A great location',image:'streets',value:'Give convenient locations and sensible travel time extra weight.',categories:['stay','food','activity','tour','hike','other','day']},
 {id:'comfort',label:'A comfortable base',image:'small-hotel',value:'Give accommodation comfort and time spent at the base extra weight.',categories:['stay']},
 {id:'experiences',label:'Memorable experiences',image:'water',value:'Prioritize distinctive, worthwhile experiences over simply adding more stops.',categories:['activity','tour','hike','other','day']},
 {id:'flexibility',label:'Room to be spontaneous',image:'coast',value:'Leave room for spontaneous choices and avoid unnecessary advance commitments.',categories:['stay','food','activity','tour','hike','other','day']},
] as const;
export const interests = [
 {id:'markets',label:'Food and markets',image:'market',value:'Local food markets and food experiences.',categories:['food','activity','tour','day']},
 {id:'coast',label:'Coastal walks',image:'coast',value:'Coastal scenery and walks.',categories:['activity','hike','tour','day']},
 {id:'art',label:'Art and museums',image:'art',value:'Art, galleries, and museums.',categories:['activity','tour','day']},
 {id:'hikes',label:'A proper hike',image:'hike',value:'Hiking, subject to the stated duration, terrain, and access requirements.',categories:['activity','hike','tour','day']},
 {id:'neighbourhoods',label:'Neighbourhood wandering',image:'streets',value:'Exploring neighbourhoods and independent shops.',categories:['activity','tour','day']},
 {id:'history',label:'History and architecture',image:'history',value:'History and architecture.',categories:['activity','tour','day']},
 {id:'water',label:'Out on the water',image:'water',value:'Boat trips and time on the water; do not infer swimming ability.',categories:['activity','tour','day']},
 {id:'slow',label:'Time to unwind',image:'dinner-quiet',value:'Unhurried cafes, leisurely meals, and time to relax.',categories:['food','activity','tour','day']},
] as const;
export const stayTypes = [
 {id:'apartment',label:'An apartment or condo',image:'apartment',value:'Apartments and condos; verify facilities rather than assuming a kitchen.'},
 {id:'small-hotel',label:'A small hotel',image:'small-hotel',value:'Small hotels and guesthouses.'},
 {id:'resort',label:'A hotel with more to enjoy',image:'resort',value:'Larger hotels or resorts with on-site facilities.'},
] as const;
export const stayQualities = [
 {id:'character',label:'Some character',value:'Characterful accommodation with its own personality.'},
 {id:'comfort',label:'Dependable comfort',value:'Comfortable, well-maintained accommodation with dependable facilities.'},
] as const;
export const stayFeatures = [
 {id:'kitchen',label:'A kitchen'}, {id:'outdoor',label:'Private outdoor space'},
 {id:'pool',label:'A pool'}, {id:'parking',label:'Parking'},
 {id:'aircon',label:'Air conditioning'}, {id:'workspace',label:'A place to work'},
] as const;
export const walkDurations = [
 {id:'short',label:'Up to an hour',value:'Prefer walks up to about one hour, allowing extra time for stops.'},
 {id:'medium',label:'One to three hours',value:'Comfortable with walks of roughly one to three hours.'},
 {id:'long',label:'Three to six hours',value:'Open to walking or hiking for roughly three to six hours, with realistic breaks.'},
] as const;
export const walkTerrains = [
 {id:'level',label:'Mostly level',value:'Prefer mostly level, straightforward paths; verify surface and access.'},
 {id:'hills',label:'Some hills are fine',value:'Some hills are welcome; do not assume steep or technical terrain is suitable.'},
 {id:'climbs',label:'Happy with a climb',value:'Open to sustained climbs on walking trails; do not assume scrambling or technical climbing is suitable.'},
] as const;
export type TravelTaste = {
 priorities:(typeof priorities[number]['id'])[];
 interests:(typeof interests[number]['id'])[];
 stayTypes:(typeof stayTypes[number]['id'])[];
 stayQualities:(typeof stayQualities[number]['id'])[];
 stayFeatures:Partial<Record<typeof stayFeatures[number]['id'],'prefer'|'require'>>;
 walkDuration:typeof walkDurations[number]['id']|null;
 walkTerrain:typeof walkTerrains[number]['id']|null;
};
export const emptyTaste=():TravelTaste=>({priorities:[],interests:[],stayTypes:[],stayQualities:[],stayFeatures:{},walkDuration:null,walkTerrain:null});
export function tasteValues(style:{taste?:TravelTaste}):TravelTaste {return {...emptyTaste(),...style.taste};}
export function labels(options:readonly {id:string;label:string}[],selected:readonly string[]){return options.filter(o=>selected.includes(o.id)).map(o=>o.label);}
export function tasteContext(taste:TravelTaste,category?:string){
 const relevant=(categories:readonly string[])=>!category||categories.includes(category);
 const result:{preference:string;value:string}[]=[];
 for(const p of priorities)if(taste.priorities.includes(p.id)&&relevant(p.categories))result.push({preference:p.label,value:p.value});
 const selected=interests.filter(i=>taste.interests.includes(i.id)&&relevant(i.categories));
 if(selected.length)result.push({preference:'Interests we prioritize',value:selected.map(i=>i.value).join(' ')});
 if(!category||category==='stay'){
  const types=stayTypes.filter(o=>taste.stayTypes.includes(o.id));
  if(types.length)result.push({preference:'Places we like to stay',value:types.map(o=>o.value).join(' ')});
  for(const quality of stayQualities)if(taste.stayQualities.includes(quality.id))result.push({preference:quality.label,value:quality.value});
  for(const feature of stayFeatures)if(taste.stayFeatures[feature.id])result.push({preference:feature.label,value:taste.stayFeatures[feature.id]==='require'?'Required for accommodation. Verify it explicitly; an unverified property is not a confirmed match.':'Preferred for accommodation, but optional. Explain a compromise if absent.'});
 }
 if(!category||['day','activity','hike','tour'].includes(category)){
  const duration=walkDurations.find(o=>o.id===taste.walkDuration),terrain=walkTerrains.find(o=>o.id===taste.walkTerrain);
  if(duration)result.push({preference:'Walking time',value:duration.value});
  if(terrain)result.push({preference:'Walking terrain',value:terrain.value});
 }
 return result;
}
