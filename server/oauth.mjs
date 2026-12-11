// Sign-in through GitHub, Google or any OpenID Connect provider (Microsoft, Keycloak, Authentik, ...).
// No dependencies: authorization code flow with PKCE, user details from the provider's userinfo endpoint.
import crypto from 'node:crypto';

const PENDING_MS = 5 * 60 * 1000;
const discovery = new Map(); // issuer -> { at, conf }

const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function endpoints(o) {
  if (o.kind === 'github') {
    return {
      authorization_endpoint: 'https://github.com/login/oauth/authorize',
      token_endpoint: 'https://github.com/login/oauth/access_token',
      userinfo_endpoint: 'https://api.github.com/user',
    };
  }
  const issuer = o.kind === 'google' ? 'https://accounts.google.com' : o.issuer;
  const hit = discovery.get(issuer);
  if (hit && Date.now() - hit.at < 3600 * 1000) return hit.conf;
  const r = await fetch(issuer.replace(/\/+$/, '') + '/.well-known/openid-configuration', { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Poskytovatel ${o.label || o.name} neodpověděl (HTTP ${r.status}). Zkontrolujte adresu Issuer.`);
  const conf = await r.json();
  if (!conf.authorization_endpoint || !conf.token_endpoint) throw new Error('Poskytovatel nevrátil potřebné adresy (authorization/token endpoint).');
  discovery.set(issuer, { at: Date.now(), conf });
  return conf;
}

export function createOauth({ log = console.log } = {}) {
  const pending = new Map(); // state -> item

  const sweep = () => {
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.createdAt > PENDING_MS) pending.delete(k);
  };

  // item: { action: 'app' | 'web' | 'bind', provider, deviceId, uuid, deviceInfo, bindUserId }
  async function begin(o, redirectUri, item) {
    sweep();
    const ep = await endpoints(o);
    const state = b64url(crypto.randomBytes(18));
    const verifier = b64url(crypto.randomBytes(32));
    const nonce = b64url(crypto.randomBytes(16));
    const params = new URLSearchParams({
      client_id: o.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: o.scopes || (o.kind === 'github' ? 'read:user user:email' : 'openid profile email'),
      state,
    });
    if (o.kind !== 'github') params.set('nonce', nonce);
    if (o.pkce !== false) {
      params.set('code_challenge', b64url(crypto.createHash('sha256').update(verifier).digest()));
      params.set('code_challenge_method', 'S256');
    }
    pending.set(state, { ...item, provider: o.name, verifier, redirectUri, createdAt: Date.now() });
    return { state, url: ep.authorization_endpoint + (ep.authorization_endpoint.includes('?') ? '&' : '?') + params.toString() };
  }

  // Exchanges the code and returns { item, profile: { sub, username, name, email } }.
  async function finish(o, state, code) {
    const item = pending.get(state);
    if (!item || item.provider !== o.name) throw new Error('Přihlášení vypršelo nebo už bylo použito. Zkuste to znovu.');
    const ep = await endpoints(o);
    const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: item.redirectUri, client_id: o.clientId });
    if (o.clientSecret) form.set('client_secret', o.clientSecret);
    if (o.pkce !== false) form.set('code_verifier', item.verifier);
    const tr = await fetch(ep.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.access_token) throw new Error('Poskytovatel odmítl přihlášení: ' + (tok.error_description || tok.error || 'HTTP ' + tr.status));
    let profile;
    if (o.kind === 'github') {
      const h = { Authorization: 'Bearer ' + tok.access_token, Accept: 'application/vnd.github+json', 'User-Agent': 'rustdesk-admin' };
      const u = await (await fetch('https://api.github.com/user', { headers: h })).json();
      let email = u.email || '';
      if (!email) {
        try {
          const list = await (await fetch('https://api.github.com/user/emails', { headers: h })).json();
          email = (list.find((e) => e.primary && e.verified) || {}).email || '';
        } catch { /* optional */ }
      }
      profile = { sub: String(u.id), username: u.login || '', name: u.name || u.login || '', email };
    } else {
      if (!ep.userinfo_endpoint) throw new Error('Poskytovatel nemá userinfo endpoint.');
      const ur = await fetch(ep.userinfo_endpoint, { headers: { Authorization: 'Bearer ' + tok.access_token, Accept: 'application/json' } });
      const u = await ur.json().catch(() => ({}));
      if (!ur.ok || !u.sub) throw new Error('Nepodařilo se načíst údaje o účtu od poskytovatele.');
      profile = { sub: String(u.sub), username: u.preferred_username || (u.email || '').split('@')[0] || '', name: u.name || u.preferred_username || u.email || '', email: u.email || '' };
    }
    return { item, profile };
  }

  return {
    begin,
    finish,
    get: (state) => pending.get(state),
    remove: (state) => pending.delete(state),
    log,
  };
}
