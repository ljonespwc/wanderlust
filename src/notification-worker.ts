import { setTimeout as delay } from 'node:timers/promises';
import { queuePendingPush,deliverPush } from './lib/push';
let stopping=false;process.on('SIGTERM',()=>{stopping=true});process.on('SIGINT',()=>{stopping=true});
console.log('Wanderlust notifications ready.');
while(!stopping){try{queuePendingPush();await deliverPush()}catch{console.error('Notification processing paused; will retry.')}await delay(2000);}
