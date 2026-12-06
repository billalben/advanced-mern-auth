/**
 * Versioned prefix for the public API. Introduce `/api/v2` next to it for
 * breaking changes so existing clients keep working. Health stays unversioned.
 */
export const API_V1 = "/api/v1";

/** Where the auth router is mounted; also the refresh cookie's `Path`. */
export const AUTH_BASE_PATH = `${API_V1}/auth`;
