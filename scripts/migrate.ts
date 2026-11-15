import { authOptions } from '../src/lib/auth';
import { db } from '../src/lib/db';
import {migrateSqlite} from './sqlite-migrations';
await migrateSqlite(db(),authOptions(),{applied:name=>console.log(`Applied ${name}`)});
console.log('Migrations complete.');
