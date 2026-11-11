import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { dataDir } from '../src/lib/db';
const file=path.join(dataDir(),'push-key.json');
fs.mkdirSync(dataDir(),{recursive:true,mode:0o700});
if(fs.existsSync(file))console.log('Existing notification key retained.');
else{fs.writeFileSync(file,JSON.stringify({...webpush.generateVAPIDKeys(),subject:process.env.WANDERLUST_PUSH_SUBJECT||'https://hooli.tailafc156.ts.net/'}),{mode:0o600,flag:'wx'});console.log('Notification key created privately.');}
