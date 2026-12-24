// Sign-in for the Claude connector: OAuth 2.1 with PKCE, for one account only.
// Claude registers, sends Perj to /oauth/authorize (a page in the app), and swaps the one-time code for keys here.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
export const APP = (Deno.env.get('APP_URL') ?? 'https://app.shero.com.ph').replace(/\/$/, '');
export const RESOURCE = `${APP}/mcp`;
// The only account that can connect. Kept in code, not in app_settings, so other admins can't change it from the app.
export const OWNER = 'coachperj@gmail.com';
// The only place a sign-in code is ever sent: Claude's own callback address.
const CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const SCOPE = 'shero:read';
const MIN = 60_000, CODE_MS = 5 * MIN, ACCESS_MS = 60 * MIN, REFRESH_MS = 60 * 24 * 60 * MIN;
const RETRY_MS = 60_000; // a refresh whose answer got lost may be repeated for a minute

const json = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const fail = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = async (s: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
const secret = (prefix: string) => prefix + b64url(crypto.getRandomValues(new Uint8Array(32)));
const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();
const sameResource = (r: string | null | undefined) => !r || r.replace(/\/$/, '') === RESOURCE;

type Token = { hash: string; kind: string; grant_id: string; user_id: string; client_id: string; redirect_uri: string | null; challenge: string | null; expires_at: string; used_at: string | null };

// Checked on every call, so removing the admin role in the app also cuts off the connector.
async function ownerIsAdmin() {
  const { data, error } = await db.from('portal_access').select('id').eq('email', OWNER).eq('role', 'admin').eq('active', true).limit(1);
  if (error) throw new Error(error.message);
  return data.length === 1;
}

async function find(token: string, kind: string): Promise<Token | null> {
  if (!token || token.length > 200) return null;
  const { data, error } = await db.from('connector_tokens').select('*').eq('hash', await sha(token)).eq('kind', kind).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Token | null;
}
const endGrant = async (grant: string) => { const { error } = await db.from('connector_tokens').delete().eq('grant_id', grant); if (error) throw new Error(error.message); };

async function issue(t: Pick<Token, 'grant_id' | 'user_id' | 'client_id'>) {
  const access = secret('shero_at_'), refresh = secret('shero_rt_');
  const base = { grant_id: t.grant_id, user_id: t.user_id, client_id: t.client_id };
  const { error } = await db.from('connector_tokens').insert([
    { ...base, hash: await sha(access), kind: 'access', expires_at: inMs(ACCESS_MS) },
    { ...base, hash: await sha(refresh), kind: 'refresh', expires_at: inMs(REFRESH_MS) },
  ]);
  if (error) throw new Error(error.message);
  await db.from('connector_tokens').delete().lt('expires_at', new Date().toISOString()); // tidy up expired keys
  return json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE });
}

/** True when the request carries a live connector key. */
export async function allowed(req: Request) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  const t = await find(token, 'access');
  return !!t && Date.parse(t.expires_at) > Date.now() && await ownerIsAdmin();
}
export const signInFirst = (hadToken: boolean) => json({ error: hadToken ? 'invalid_token' : 'unauthorized', error_description: 'Sign in to SHERO first.' }, 401, {
  'WWW-Authenticate': `Bearer resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${hadToken ? ', error="invalid_token"' : ''}`,
});

export const resourceMetadata = () => json({ resource: RESOURCE, resource_name: 'SHERO (read-only)', authorization_servers: [APP], scopes_supported: [SCOPE], bearer_methods_supported: ['header'] });
export const serverMetadata = () => json({
  issuer: APP, authorization_endpoint: `${APP}/oauth/authorize`, token_endpoint: `${APP}/oauth/token`, registration_endpoint: `${APP}/oauth/register`,
  response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE], authorization_response_iss_parameter_supported: true,
});

// Registering gives no access and saves nothing: it only hands back an id. What protects the data is the fixed callback list and Perj's sign-in.
export async function register(req: Request) {
  const b = await req.json().catch(() => null) as { redirect_uris?: unknown; client_name?: unknown } | null;
  const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || !uris.every(u => CALLBACKS.includes(u as string))) return fail('invalid_redirect_uri', 'Only Claude can connect to SHERO.');
  return json({ client_id: 'claude-' + crypto.randomUUID(), client_id_issued_at: Math.floor(Date.now() / 1000), client_name: String(b?.client_name ?? 'Claude').slice(0, 80),
    redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE }, 201);
}

// Called by the app's Connect Claude page with the signed-in person's SHERO login.
export async function consent(req: Request) {
  const jwt = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  const { data } = jwt.split('.').length === 3 ? await db.auth.getUser(jwt) : { data: { user: null } };
  const user = data.user;
  if (!user) return fail('login_required', 'Sign in to SHERO first.', 401);
  if (user.email?.toLowerCase() !== OWNER || !user.email_confirmed_at || !await ownerIsAdmin()) return fail('access_denied', "This account can't connect Claude to SHERO.", 403);

  const b = await req.json().catch(() => ({})) as Record<string, string | undefined>;
  if (b.action === 'status') {
    const { count, error } = await db.from('connector_tokens').select('hash', { count: 'exact', head: true }).eq('kind', 'refresh').is('used_at', null).gt('expires_at', new Date().toISOString());
    if (error) throw new Error(error.message);
    return json({ connected: (count ?? 0) > 0 });
  }
  if (b.action === 'disconnect') {
    const { error } = await db.from('connector_tokens').delete().not('hash', 'is', null);
    if (error) throw new Error(error.message);
    return json({ connected: false });
  }
  if (b.action !== 'allow') return fail('invalid_request', 'Unknown action.');
  if (!CALLBACKS.includes(b.redirect_uri ?? '')) return fail('invalid_request', 'This request did not come from Claude.');
  if (b.response_type !== 'code' || !b.client_id || b.client_id.length > 300) return fail('invalid_request', 'The sign-in request is incomplete.');
  if (b.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(b.code_challenge ?? '')) return fail('invalid_request', 'The sign-in request is missing its security check (PKCE).');
  if (!sameResource(b.resource)) return fail('invalid_target', 'The sign-in request is for a different address.');
  const code = secret('shero_code_');
  const { error } = await db.from('connector_tokens').insert({ hash: await sha(code), kind: 'code', grant_id: crypto.randomUUID(), user_id: user.id, client_id: b.client_id,
    redirect_uri: b.redirect_uri, challenge: b.code_challenge, expires_at: inMs(CODE_MS) });
  if (error) throw new Error(error.message);
  const to = new URL(b.redirect_uri!);
  to.searchParams.set('code', code); if (b.state) to.searchParams.set('state', b.state); to.searchParams.set('iss', APP);
  return json({ redirect: to.href });
}

export async function token(req: Request) {
  const f = new URLSearchParams(await req.text());
  const get = (k: string) => f.get(k) ?? '';
  if (!sameResource(f.get('resource'))) return fail('invalid_target', 'Unknown resource.');
  const grant = get('grant_type');
  if (grant !== 'authorization_code' && grant !== 'refresh_token') return fail('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  const isCode = grant === 'authorization_code';
  const raw = get(isCode ? 'code' : 'refresh_token');
  const t = await find(raw, isCode ? 'code' : 'refresh');
  const bad = () => fail('invalid_grant', 'This sign-in is no longer valid. Connect again.');
  if (!t || Date.parse(t.expires_at) <= Date.now() || t.client_id !== get('client_id')) return bad();
  if (isCode && (t.redirect_uri !== get('redirect_uri') || !/^[\w.~-]{43,128}$/.test(get('code_verifier')) || await sha(get('code_verifier')) !== t.challenge)) return bad();
  if (!await ownerIsAdmin()) return bad();
  // Mark it used in one step, so two requests at the same moment can't both win.
  const { data: won, error } = await db.from('connector_tokens').update({ used_at: new Date().toISOString() }).eq('hash', t.hash).is('used_at', null).select('hash');
  if (error) throw new Error(error.message);
  if (!won.length) {
    // Used before. Reusing a code, or an old refresh key, can mean it was copied: end that connection.
    const again = await find(raw, t.kind);
    if (isCode || !again?.used_at || Date.now() - Date.parse(again.used_at) > RETRY_MS) { await endGrant(t.grant_id); return bad(); }
  }
  return issue(t);
}
