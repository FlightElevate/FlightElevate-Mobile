/**
 * Where the app talks to. Same backend as the website (one backend, two frontends).
 */
export const API_BASE_URL = 'https://api.flightelevate.com';
export const API_URL = `${API_BASE_URL}/api/v1`;

/** Website address: sign-up, map tiles and other files served by the website. */
export const WEB_URL = 'https://www.flightelevate.com';
export const MAP_TILES_URL = 'https://tiles.flightelevate.com/tiles/world-2026-11-26.pmtiles';
export const MAP_SECTIONAL_URL = 'https://tiles.flightelevate.com/tiles/sectional-2026-10-29.pmtiles';
/** FAA IFR enroute charts (low and high), same R2 bucket and edition as the website. */
export const MAP_IFR_LOW_URL = 'https://tiles.flightelevate.com/tiles/ifr-low-2026-10-29.pmtiles';
export const MAP_IFR_HIGH_URL = 'https://tiles.flightelevate.com/tiles/ifr-high-2026-10-29.pmtiles';
