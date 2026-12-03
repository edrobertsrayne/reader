// The offline page is rendered on the server so the HTML the service worker caches carries the
// page's inline data; a client-only shell would have to fetch `__data.json`, which fails offline.
// It stays client-driven: the cache is read from localStorage and IndexedDB in onMount.
//
// It cannot be prerendered: the app template uses a CSP nonce, and SvelteKit refuses to prerender
// with `%sveltekit.nonce%` in the template. The service worker caches the rendered page at install.
export const ssr = true;
