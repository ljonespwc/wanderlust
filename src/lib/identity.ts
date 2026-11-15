import {AsyncLocalStorage} from 'node:async_hooks';
import type {Person} from './types';

// Identity scope is independent of the database implementation.
const identity=new AsyncLocalStorage<Person>();
export const asUser=<T>(user:Person,fn:()=>T):T=>identity.run(user,fn);
export const currentUser=()=>identity.getStore();
