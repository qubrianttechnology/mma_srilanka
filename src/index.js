import { refreshAffiliationHtml } from './affiliation-status.mjs';

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};

const registrationMaxBytes = 8192;
const siteHosts = new Set(['mmasrilanka.com', 'www.mmasrilanka.com']);
const registrationUnavailable = 'Registration is temporarily unavailable. Please try again later or email info@mmasrilanka.com.';
const registrationTooLong = 'Your message is too long. Please shorten it and try again.';

function methodNotAllowed(allow) {
  return new Response(null, { status: 405, headers: { Allow: allow, 'Cache-Control': 'no-store' } });
}

const programmes = new Map([
  ['membership', 'Membership, club affiliation or partnership'],
  ['camp', 'National MMA Development Camp'],
  ['certification', 'Coach & Official Certification'],
  ['officiating', 'Judge or Referee Recruitment']
]);
const roles = new Set(['Athlete', 'Coach', 'Official', 'Judge', 'Referee', 'Club representative', 'Partner']);

function registrationResponse(status, message, field) {
  return Response.json({ message, ...(field ? { field } : {}) }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

async function register(request, env, url) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!env.REGISTRATION_ORIGIN || url.origin !== env.REGISTRATION_ORIGIN ||
      request.headers.get('Origin') !== env.REGISTRATION_ORIGIN) {
    return registrationResponse(403, 'Submit your request from the SLMMAF website.');
  }
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return registrationResponse(415, 'Use the online registration form to send your request.');
  }
  const length = request.headers.get('Content-Length');
  if (length !== null && Number(length) > registrationMaxBytes) {
    return registrationResponse(413, registrationTooLong);
  }

  try {
    const key = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.REGISTRATION_LIMIT.limit({ key });
    if (!success) return registrationResponse(429, 'Too many requests. Wait a minute and try again.');
  } catch {
    return registrationResponse(503, registrationUnavailable);
  }

  let data;
  try {
    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let body = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > registrationMaxBytes) {
        await reader.cancel().catch(() => {});
        return registrationResponse(413, registrationTooLong);
      }
      body += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(body + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return registrationResponse(400, 'Your request could not be read. Please try again.');
    }
  } catch {
    return registrationResponse(400, 'Your request could not be read. Please try again.');
  }

  const field = key => typeof data?.[key] === 'string' ? data[key].trim() : '';
  const name = field('name');
  const email = field('email');
  const role = field('interest');
  const programme = programmes.get(field('programme'));
  const phone = field('phone');
  const city = field('city');
  const message = field('message');
  const requestId = field('requestId');
  // Return the first actionable problem without exposing internal service details.
  const problems = [
    [!name, 'Please enter your full name.', 'name'],
    [name.length > 100, 'Please keep your name under 101 characters.', 'name'],
    [!email, 'Please enter your email address.', 'email'],
    [email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Please enter a valid email address, such as name@example.com.', 'email'],
    [!roles.has(role), 'Please choose your role.', 'interest'],
    [!programme, 'Please choose the programme you want to apply for.', 'programme'],
    [phone.length > 30, 'Please keep your phone number under 31 characters.', 'phone'],
    [city.length > 80, 'Please keep your city or district under 81 characters.', 'city'],
    [message.length > 800, 'Your message is too long. Please use 800 characters or fewer.', 'message'],
    [field('programme') === 'officiating' && role !== 'Judge' && role !== 'Referee', 'Please choose Judge or Referee for this application.', 'interest']
  ];
  const problem = problems.find(([invalid]) => invalid);
  if (problem) return registrationResponse(400, problem[1], problem[2]);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) {
    return registrationResponse(400, 'Please refresh this page and try again.');
  }

  try {
    await env.REGISTRATIONS.prepare(
      'INSERT INTO registrations (id, name, email, role, programme, phone, city, message) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
    ).bind(requestId, name, email, role, programme, phone, city, message).run();
  } catch {
    return registrationResponse(503, registrationUnavailable);
  }
  return registrationResponse(200, 'Registration request sent. SLMMAF will contact you about the next steps.');
}

async function serve(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/registration') return register(request, env, url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');

  // Preserve one crawlable URL for each page and retain query strings.
  {
    const pages = new Set(['about', 'programmes', 'clubs', 'events', 'news', 'contact']);
    const originalPath = url.pathname;
    const originalOrigin = url.origin;
    // Apply the production origin policy without redirecting local previews or workers.dev.
    if (siteHosts.has(url.hostname)) {
      url.protocol = 'https:';
      url.hostname = 'mmasrilanka.com';
      url.port = '';
    }
    if (['/assets/slmmaf-logo.png', '/assets/federation-emblem.png', '/assets/slmmaf-official-logo.png'].includes(originalPath)) {
      url.pathname = '/assets/slmmaf-emblem-transparent.png';
    } else if (/^\/(?:home|index)(?:\.html|\/)?$/.test(originalPath)) url.pathname = '/';
    else if (originalPath.endsWith('/index.html')) url.pathname = originalPath.slice(0, -10);
    else {
      const name = originalPath.slice(1).replace(/\.html$|\/$/g, '');
      if (pages.has(name)) url.pathname = '/' + name + (name === 'clubs' ? '/' : '');
      else if (/^\/clubs\/(?:countries\/[a-z]{2}|[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(originalPath)) url.pathname += '/';
    }
    if (url.pathname !== originalPath || url.origin !== originalOrigin) return Response.redirect(url, 301);
  }

  const affiliationPage = /^\/clubs\//.test(url.pathname);
  const assetRequest = affiliationPage ? new Request(request, { headers: (() => {
    const headers = new Headers(request.headers);
    headers.delete('If-None-Match');
    headers.delete('If-Modified-Since');
    return headers;
  })() }) : request;
  const assetResponse = await env.ASSETS.fetch(assetRequest);
  const headers = new Headers(assetResponse.headers);
  let body = assetResponse.body;
  if (affiliationPage && assetResponse.ok && headers.get('Content-Type')?.includes('text/html')) {
    // Never cache a dated badge across its anniversary, even if assets are unchanged.
    headers.set('Cache-Control', 'no-store');
    headers.delete('ETag');
    headers.delete('Last-Modified');
    headers.delete('Content-Length');
    if (request.method === 'GET') body = refreshAffiliationHtml(await assetResponse.text());
  }

  if (assetResponse.status === 404) headers.set('X-Robots-Tag', 'noindex');

  if (assetResponse.ok && /\.(?:png|svg|webp|jpg|jpeg|gif|ico)$/i.test(url.pathname)) {
    headers.set('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
  } else if (assetResponse.ok && /\.(?:css|js)$/i.test(url.pathname)) {
    headers.set('Cache-Control', 'public, max-age=3600, must-revalidate');
  }

  return new Response(body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers
  });
}

export default {
  async fetch(request, env) {
    const response = await serve(request, env);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    const url = new URL(request.url);
    if (url.protocol === 'https:' && siteHosts.has(url.hostname)) {
      headers.set('Strict-Transport-Security', 'max-age=15552000');
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
};
