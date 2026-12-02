const SCHEME_WILDCARD = '://*';
const SUBDOMAIN_WILDCARD = '://*.';
const SUBDOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/i;

/**
 * An entry is an exact origin, `scheme://*` (any host of that scheme) or `scheme://*.domain`
 * (any subdomain of the domain, without a port; the domain itself is not included).
 */
export function isOriginAllowed(origin: string, allowed: readonly string[]): boolean {
    return allowed.some((entry) => {
        if (entry.endsWith(SCHEME_WILDCARD)) return matchesScheme(origin, entry);
        if (entry.includes(SUBDOMAIN_WILDCARD)) return matchesSubdomain(origin, entry);
        return entry === origin;
    });
}

function matchesScheme(origin: string, entry: string): boolean {
    const prefix = entry.slice(0, -1);
    if (!origin.startsWith(prefix)) return false;
    const host = origin.slice(prefix.length);
    return host !== '' && !host.includes('/');
}

function matchesSubdomain(origin: string, entry: string): boolean {
    const [prefix = '', suffix = ''] = entry.split('*');
    if (suffix === '.' || !origin.startsWith(prefix) || !origin.endsWith(suffix)) return false;
    return SUBDOMAIN.test(origin.slice(prefix.length, -suffix.length));
}
