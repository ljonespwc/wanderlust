import {isTransportCategory,type Category} from './types';

// Callers pass only ideas visible in this view; sharing is projected first.
export function daySummary(ideas:readonly {category:Category}[]){
 const counts:Partial<Record<Category,number>>={};
 let stops=0,travel=0;
 for(const {category} of ideas){
  counts[category]=(counts[category]||0)+1;
  if(isTransportCategory(category))travel++;else stops++;
 }
 return {counts,stops,travel};
}
export type DaySummary=ReturnType<typeof daySummary>;
