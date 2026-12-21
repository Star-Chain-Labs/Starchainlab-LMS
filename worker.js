const ORIGIN = 'https://starchain-lms-94bf.onrender.com';

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);
    const targetUrl = new URL(reqUrl.pathname + reqUrl.search, ORIGIN);

    const headers = new Headers(request.headers);
    headers.set('x-forwarded-host', reqUrl.host);
    headers.set('x-forwarded-proto', 'https');
    headers.delete('host');

    const init = {
      method: request.method,
      headers,
      redirect: 'manual',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    const upstream = await fetch(targetUrl.toString(), init);
    const resHeaders = new Headers(upstream.headers);

    const loc = resHeaders.get('location');
    if (loc && loc.startsWith(ORIGIN)) {
      resHeaders.set('location', reqUrl.origin + loc.slice(ORIGIN.length));
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: resHeaders,
    });
  },
};
