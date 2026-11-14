import {hasRestaurantTips,restaurantTipFields,restaurantTipsOnly} from './restaurant-tips';
import {activityTipFields,supportsActivityTips} from './activity-tips';
import type {Candidate,Details} from './types';

// Preview retained fields and the replacement tip set without changing Scout's words.
// Accepting the proposal remains an explicit action.
export function detailUpdateFields(candidate:Candidate):Details {
 return hasRestaurantTips(candidate.details)?restaurantTipsOnly(candidate.details):Object.fromEntries(
  Object.entries(candidate.details).filter(([key,value])=>!key.startsWith('_')&&value!==''&&value!==null)
 );
}
export function detailUpdatePreview(current:Details,candidate:Candidate):Details {
 const previous={...current},fields=detailUpdateFields(candidate);
 delete fields.planTime;delete fields.beforeBookedIdeaId;
 if(candidate.category==='food'&&hasRestaurantTips(candidate.details)){
  for(const [key] of restaurantTipFields(previous))delete previous[key];
  return {...previous,...fields,_restaurantTipsVersion:'1',_restaurantTipsCheckedAt:candidate.evidence_date,_restaurantTipsNotes:candidate.gaps||''};
 }
 const activity=supportsActivityTips(candidate.category)&&candidate.details._activityTipsVersion==='1';
 if(activity)for(const [key] of activityTipFields(previous))delete previous[key];
 return {...previous,...fields,evidenceDate:candidate.evidence_date,...(activity?{_activityTipsVersion:'1',evidenceNotes:candidate.gaps||''}:candidate.gaps?{evidenceNotes:candidate.gaps}:{})};
}
