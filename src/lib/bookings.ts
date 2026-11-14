import type {Details,Idea} from './types';

export const flightKeys=['flightNumber','airline','origin','destination','departure','arrival','departureZone','arrivalZone','baggage','confirmation'] as const;
export type FlightLeg=Record<typeof flightKeys[number],string>;
export const emptyFlight=():FlightLeg=>Object.fromEntries(flightKeys.map(k=>[k,''])) as FlightLeg;
export function replaceFlightLeg(flights:FlightLeg[],index:number,incoming:FlightLeg[]):FlightLeg[]{
 if(!Number.isInteger(index)||index<0||index>=flights.length)throw new Error('Choose a flight to update.');
 if(!incoming.length)throw new Error('Scout has no flight details to use yet.');
 if(flights.length-1+incoming.length>8)throw new Error('You can add up to eight flights at once. Save these before adding more.');
 return [...flights.slice(0,index),...incoming.map(f=>({...f})),...flights.slice(index+1)];
}
export function flightDetails(details:Details):FlightLeg{return Object.fromEntries(flightKeys.map(k=>[k,String(details[k]||'')])) as FlightLeg;}
export function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;}
export function validLocalTime(value:string){return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)&&validDate(value.slice(0,10));}
export function bookingError(details:Details):string|undefined{
 for(const key of ['checkInDate','checkOutDate'])if(details[key]&&!validDate(String(details[key])))return 'Choose a valid check-in and check-out date.';
 if(details.checkInDate&&details.checkOutDate&&String(details.checkOutDate)<=String(details.checkInDate))return 'Check-out needs to be after check-in.';
 if(details._train==='1'){
  if(!String(details.origin||'').trim()||!String(details.destination||'').trim())return 'Add both stations for this train.';
  if(String(details.origin).trim().toLocaleLowerCase()===String(details.destination).trim().toLocaleLowerCase())return 'Choose different departure and arrival stations.';
  for(const key of ['departure','arrival'])if(details[key]&&!validLocalTime(String(details[key])))return 'Use a date and local time for each train.';
  if(details.departure&&details.arrival&&String(details.arrival).slice(0,10)<String(details.departure).slice(0,10))return 'Arrival date is before departure. Check both dates.';
 }
 // Old, free-text flight times remain readable and editable. Structured entries are validated strictly.
 if(details._flight==='1'){
  for(const key of ['departure','arrival'])if(details[key]&&!validLocalTime(String(details[key])))return 'Use a date and local time for each flight.';
  for(const key of ['origin','destination'])if(details[key]&&!/^[A-Z]{3}$/.test(String(details[key])))return 'Use a three-letter airport code, such as YVR or PSP.';
  if(details.origin&&details.origin===details.destination)return 'Choose different departure and arrival airports.';
 }
 return undefined;
}
export function flightTitle(f:FlightLeg){return `${f.flightNumber?f.flightNumber+' · ':''}${f.origin||'Departure'} → ${f.destination||'Arrival'}`;}
export function localDate(value:string){if(!validDate(value.slice(0,10)))return '';return new Date(value.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-CA',{month:'short',day:'numeric',timeZone:'UTC'});}
export function localClock(value:string){return validLocalTime(value)?value.slice(11,16):'';}
export function stayDates(idea:Idea){const {checkInDate,checkOutDate}=idea.details;return checkInDate&&checkOutDate?`${localDate(String(checkInDate))} – ${localDate(String(checkOutDate))}`:String(idea.details.dates||'Dates to come');}
export function stayingOn(idea:Idea,date:string|null){return Boolean(idea.booked&&idea.category==='stay'&&date&&idea.details.checkInDate&&idea.details.checkOutDate&&String(idea.details.checkInDate)<=date&&date<String(idea.details.checkOutDate));}

export const trainKeys=['operator','trainNumber','origin','destination','departure','arrival','confirmation','carriage','seat'] as const;
export type TrainLeg=Record<typeof trainKeys[number],string>;
export const emptyTrain=():TrainLeg=>Object.fromEntries(trainKeys.map(key=>[key,''])) as TrainLeg;
export const trainDetails=(details:Details):TrainLeg=>Object.fromEntries(trainKeys.map(key=>[key,String(details[key]||'')])) as TrainLeg;
export const trainTitle=(train:TrainLeg)=>`${train.origin} → ${train.destination}`.slice(0,160);
