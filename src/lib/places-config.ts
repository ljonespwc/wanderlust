export const placesReady=()=>Boolean(process.env.GOOGLE_MAPS_SERVER_KEY);
export const mapsReady=()=>placesReady()&&Boolean(process.env.GOOGLE_MAPS_BROWSER_KEY);
