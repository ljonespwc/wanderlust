import type {AppState} from './types';

type Updates = {
  state: (state: AppState) => void;
  signedIn: (value: boolean) => void;
  connectionLost: (value: boolean) => void;
  unavailable?:()=>void;
};

// One active snapshot request. Explicit refreshes supersede polls, and only the
// current request may publish state, errors, or an expired-session response.
export function createAppRefresh(updates: Updates, fetcher: typeof fetch = fetch) {
  let pending: {controller: AbortController; done: Promise<void>} | null = null;
  let payload: string | null = null;
  let authenticated = true;
  let suspended = 0;

  function cancel() {
    const previous = pending;
    pending = null;
    previous?.controller.abort();
  }

  async function refresh(url: string, background = false) {
    if (background && (!authenticated || pending || suspended)) return false;
    cancel();
    const flight = {controller: new AbortController(), done: Promise.resolve()};
    pending = flight;
    let refreshed = false;
    flight.done = (async () => {
      const timeout = setTimeout(() => flight.controller.abort(), 20_000);
      try {
        const response = await fetcher(url, {cache: 'no-store', signal: flight.controller.signal});
        if (pending !== flight) return;
        if (response.status === 401) {
          authenticated = false;
          payload = null;
          updates.signedIn(false);
          return;
        }
        if(response.status===404&&updates.unavailable){payload=null;updates.unavailable();return;}
        if (!response.ok) throw new Error('Could not refresh trips.');
        const next = await response.text();
        if (pending !== flight || flight.controller.signal.aborted) return;
        if (next !== payload) {
          const state = JSON.parse(next) as AppState;
          updates.state(state);
          payload = next;
        }
        authenticated = true;
        refreshed = true;
        updates.signedIn(true);
        updates.connectionLost(false);
      } catch {
        if (pending === flight) updates.connectionLost(true);
      } finally {
        clearTimeout(timeout);
        if (pending === flight) pending = null;
      }
    })();
    await flight.done;
    // A save waiting on a superseded refresh must wait for the newer snapshot.
    while (pending) await pending.done;
    return refreshed;
  }

  return {
    refresh,
    cancel,
    suspend() {suspended++; cancel(); let active=true; return()=>{if(active){active=false;suspended--;}};},
    publish(state:AppState) {cancel(); payload=JSON.stringify(state); updates.state(state);},
    signedOut() {cancel(); payload = null; authenticated = false;},
  };
}
