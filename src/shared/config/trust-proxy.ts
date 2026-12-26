/**
 * Proxies between a visitor and the API: Cloudflare, Traefik and the UI nginx.
 * Express takes `req.ip` that many entries from the right of
 * `X-Forwarded-For`, so entries a visitor adds in front have no effect.
 * Change it when a proxy is added to or removed from the path.
 */
export const TRUSTED_PROXY_HOPS = 3;
