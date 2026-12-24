// The app itself is static files, served by Cloudflare without running this code.
// This small worker only passes the Claude connector's addresses to the "connector" function in Supabase. It holds no keys.
const CONNECTOR = 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/connector';
const PASS = new Set(['/mcp', '/oauth/register', '/oauth/token', '/oauth/consent', '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']);
const SEND = ['authorization', 'content-type', 'accept', 'mcp-protocol-version', 'mcp-session-id', 'last-event-id', 'mcp-method', 'mcp-name'];
const RETURN = ['content-type', 'www-authenticate', 'cache-control', 'allow', 'mcp-session-id'];
const pick = (from, keys) => { const h = new Headers(); for (const k of keys) { const v = from.get(k); if (v) h.set(k, v); } return h; };

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname.replace(/(.)\/$/, '$1');
    if (PASS.has(path)) {
      const res = await fetch((env.CONNECTOR_URL || CONNECTOR) + path, { method: req.method, headers: pick(req.headers, SEND), redirect: 'manual',
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer() });
      const headers = pick(res.headers, RETURN);
      if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
      return new Response(res.body, { status: res.status, headers });
    }
    const page = await env.ASSETS.fetch(req);
    if (path !== '/oauth/authorize') return page;
    // The Connect Claude page must never load inside another site, or its address (with the request details) leak out.
    const res = new Response(page.body, page);
    res.headers.set('X-Frame-Options', 'DENY');
    res.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
    res.headers.set('Referrer-Policy', 'no-referrer');
    res.headers.set('Cache-Control', 'no-store');
    return res;
  },
};
