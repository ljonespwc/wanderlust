import type {Guide,Preferences} from './companion-types';
const defaultGuide:Guide={mode:'new',step:0,reacted:false,added:false,reactionsSeen:false,starSeen:false,planSeen:false,scoutSeen:false,notificationsAsked:false,travelStyleAsked:false};
export function readPreferences(r?:Record<string,string>):Preferences{
  return r?{timezone:r.timezone,quietStart:r.quiet_start,quietEnd:r.quiet_end,categories:JSON.parse(r.categories),mutedTrips:JSON.parse(r.muted_trips),dismissedCards:JSON.parse(r.dismissed_cards),guide:{...defaultGuide,...JSON.parse(r.guide)}}:{timezone:'America/Vancouver',quietStart:'22:00',quietEnd:'08:00',categories:['ideas','comments','priorities','plan'],mutedTrips:[],dismissedCards:{},guide:{...defaultGuide}};
}
export const activityPageSql=`SELECT a.id,a.trip_id,t.title trip_title,a.actor_id,u.name actor_name,a.kind,a.entity_id,a.title,a.detail,a.created_at,a.updated_at,a.read_at,
 (SELECT id FROM media WHERE idea_id=a.entity_id LIMIT 1) media_id FROM activity a JOIN trips t ON t.id=a.trip_id LEFT JOIN user u ON u.id=a.actor_id
 WHERE a.recipient_id=? AND EXISTS(SELECT 1 FROM trip_members m WHERE m.trip_id=a.trip_id AND m.user_id=a.recipient_id) AND a.updated_at<? ORDER BY a.updated_at DESC,a.id DESC LIMIT 201`;
export const unreadActivitySql='SELECT count(*) n FROM activity a WHERE recipient_id=? AND read_at IS NULL AND EXISTS(SELECT 1 FROM trip_members m WHERE m.trip_id=a.trip_id AND m.user_id=a.recipient_id)';
