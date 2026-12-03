// Keep business query strings and hash-router paths exactly as the browser can reopen them.
// Evaluate even ordinary fragments for secrets before discarding a scroll anchor.
function privateParameters(parameters: URLSearchParams) {
  const keys = new Set([...parameters.keys()].map(name => name.toLowerCase()));
  const sensitive = ['access_token', 'id_token', 'refresh_token', 'auth_token', 'downloadtoken', 'token', 'authorization',
    'x-api-key', 'jwt', 'bearer', 'sessionid', 'session_id', 'password', 'passwd',
    'api_key', 'apikey', 'client_secret', 'oauth_token', 'oauth_verifier', 'samlresponse', 'samlrequest',
    'x-amz-signature', 'x-goog-signature', 'x-amz-credential', 'x-goog-credential', 'awsaccesskeyid', 'googleaccessid',
    'ossaccesskeyid', 'x-oss-signature', 'q-signature'];
  return sensitive.some(key => keys.has(key))
    || ((keys.has('code') || keys.has('error')) && (keys.has('state') || keys.has('session_state')))
    || ((keys.has('signature') || keys.has('sig')) && ['expires', 'expiry', 'se', 'sv', 'key-pair-id', 'policy'].some(key => keys.has(key)));
}

export function browserHistoryUrl(raw: string) {
  if (typeof raw !== 'string' || raw.length > 16_384) return null;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const hash = url.hash.slice(1);
    const route = /^!?\//.test(hash);
    const hashQuery = new URLSearchParams(route ? hash.split('?').slice(1).join('?') : hash);
    if (privateParameters(url.searchParams) || privateParameters(hashQuery)) return null;
    const callbackPath = /\/(?:oauth2?|oidc|sso|signin|auth)\/(?:[^/?#]+\/)*(?:callback|redirect|complete|response)(?:[/?#]|$)|\/(?:oauth2callback|signin-oidc)(?:[/?#]|$)/i;
    const authorizationPath = /(?:callback|redirect)|\/(?:oauth2?|oidc|auth|sso|signin|login)(?:\/|$)/i;
    if (callbackPath.test(url.pathname) || callbackPath.test(hash)
      || (authorizationPath.test(url.pathname + (route ? hash.split('?')[0] : '')) && (url.searchParams.has('code') || hashQuery.has('code')))) return null;
    url.hash = route ? hash.split('#')[0] : '';
    return { url: url.href, domain: url.host };
  } catch { return null; }
}
