/**
 * Where Komet Web finds tinkar-service: the serviceUrl of public/komet-web-config.js, which
 * index.html loads before the app, or else http://localhost:8085, tinkar-service's default REST
 * port. The file is plain JavaScript, not bundled, so whoever serves Komet Web (the IKE
 * dashboard) can replace it without rebuilding.
 */
declare global {
  interface Window {
    KOMET_WEB_CONFIG?: { serviceUrl?: string };
  }
}

const DEFAULT_SERVER_ORIGIN = 'http://localhost:8085';

export const SERVER_ORIGIN = (window.KOMET_WEB_CONFIG?.serviceUrl?.trim() || DEFAULT_SERVER_ORIGIN)
  .replace(/\/+$/, '');
