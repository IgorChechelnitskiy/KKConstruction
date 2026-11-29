import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface AdminAccessConfig {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function isAdminRoute(pathname: string) {
  return pathname === '/admin' || pathname.startsWith('/admin/') ||
    pathname === '/api/admin' || pathname.startsWith('/api/admin/');
}

export async function requireAdminAccess(request: Request, config: AdminAccessConfig) {
  const issuer = config.ACCESS_TEAM_DOMAIN?.trim().replace(/\/$/, '');
  const audience = config.ACCESS_AUD?.trim();
  const headers = { 'Cache-Control': 'no-store' };
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(issuer) || !audience) {
    return Response.json({ error: 'Admin access is not configured' }, { status: 503, headers });
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (token) {
    let keys = keySets.get(issuer);
    if (!keys) {
      keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
      keySets.set(issuer, keys);
    }
    try {
      await jwtVerify(token, keys, {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub'],
      });
      return null;
    } catch {
      // Access must provide a valid assertion before this route can proceed.
    }
  }
  return Response.json({ error: 'Access authentication required' }, { status: 401, headers });
}
