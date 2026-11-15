import fs from 'node:fs';
import path from 'node:path';
import {dataDir} from './db';
import type {PushKey} from './push-values';
export function pushKey():PushKey|null{try{return JSON.parse(fs.readFileSync(path.join(dataDir(),'push-key.json'),'utf8'));}catch{return null;}}
