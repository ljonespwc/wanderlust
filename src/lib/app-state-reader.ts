import {appState} from './app-state';
import type {Person} from './types';
export async function readAppState(user:Person,tripId?:string){return appState(user,tripId);}
