import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { escapeAttribute, outboundAction } from './launch-links.mjs';

const loopback = '127.0.0.1';
const siteCsp = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const mockCsp = "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

function page(response, status, heading, markup, policy) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': policy,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  const title = escapeAttribute(heading);
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><main><h1>${title}</h1>${markup}</main></html>`);
}

function missing(response, policy) {
  page(response, 404, 'Page unavailable', '', policy);
}

async function submitted(request) {
  if (!(request.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) {
    return new URLSearchParams();
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024) throw new Error('Fixture form too large');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function sampleAddress(value) {
  const normalised = value?.trim().toLowerCase() ?? '';
  return /^[a-z0-9][a-z0-9.+_-]{0,63}@example\.test$/.test(normalised) ? normalised : '';
}

function openMock() {
  const subscribers = new Map();
  const confirmationTokens = new Map();
  const unsubscribeTokens = new Map();
  const attempts = new Map();
  const orders = new Map();

  function subscribe(address) {
    const before = subscribers.get(address);
    if (before?.state === 'active' || before?.state === 'pending') return;
    const token = randomUUID();
    confirmationTokens.set(token, address);
    subscribers.set(address, { state: 'pending', confirmation: token, source: 'local-demo-v1' });
  }

  function confirm(token) {
    const address = confirmationTokens.get(token);
    const record = subscribers.get(address);
    if (!record || record.state !== 'pending') return false;
    confirmationTokens.delete(token);
    const unsubscribe = randomUUID();
    unsubscribeTokens.set(unsubscribe, address);
    subscribers.set(address, { ...record, state: 'active', unsubscribe, confirmedAt: new Date().toISOString() });
    return true;
  }

  function unsubscribe(token) {
    const address = unsubscribeTokens.get(token);
    const record = subscribers.get(address);
    if (record?.unsubscribe === token) subscribers.set(address, { ...record, state: 'unsubscribed' });
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://fixture.invalid');
    const path = url.pathname;
    const method = request.method;
    const show = (status, heading, markup = '') => page(response, status, heading, markup, mockCsp);
    const token = url.searchParams.get('token');

    if (method === 'GET' && path === '/signup') {
      return show(200, 'The Next Ruck signup fixture', '<p>Use an address ending in example.test.</p><form method="post" action="/signup"><label>Email <input name="email" type="email" required></label><button>Send confirmation</button></form>');
    }
    if (method === 'POST' && path === '/signup') {
      const address = sampleAddress((await submitted(request)).get('email'));
      if (!address) return show(400, 'Use an example.test address');
      subscribe(address);
      return show(200, 'Check your inbox', '<p>This fixture has a pretend inbox accessible from the terminal tests.</p>');
    }
    if (method === 'GET' && ['/confirm', '/unsubscribe'].includes(path)) {
      const action = path === '/confirm' ? 'Confirm subscription' : 'Unsubscribe';
      return show(200, action, `<form method="post" action="${path}"><input type="hidden" name="token" value="${escapeAttribute(token ?? '')}"><button>${action}</button></form>`);
    }
    if (method === 'POST' && path === '/confirm') {
      return confirm((await submitted(request)).get('token'))
        ? show(200, 'You’re subscribed')
        : show(400, 'That link is unavailable', '<a href="/signup">Request a new link</a>');
    }
    if (method === 'POST' && path === '/unsubscribe') {
      unsubscribe((await submitted(request)).get('token'));
      return show(200, 'Email preferences updated');
    }
    if (method === 'GET' && path === '/checkout') {
      const attempt = randomUUID();
      attempts.set(attempt, null);
      return show(200, 'Local checkout fixture', `<p>No real money is used. The sample price is NOK 129.</p><form method="post" action="/checkout"><input type="hidden" name="attempt" value="${attempt}"><label>Email <input name="email" type="email" required></label><button name="outcome" value="approve">Simulate payment</button> <button name="outcome" value="decline">Simulate decline</button></form>`);
    }
    if (method === 'POST' && path === '/checkout') {
      const form = await submitted(request);
      const attempt = form.get('attempt');
      const address = sampleAddress(form.get('email'));
      if (!address || !attempts.has(attempt)) return show(400, 'Start a new checkout');
      const prior = attempts.get(attempt);
      if (prior && orders.get(prior).address !== address) return show(400, 'Start a new checkout');
      if (!prior && form.get('outcome') !== 'approve') return show(402, 'Payment did not go through');
      const order = prior ?? randomUUID();
      if (!prior) {
        orders.set(order, { address, state: 'fulfilled' });
        attempts.set(attempt, order);
      }
      response.writeHead(303, { Location: `/receipt?token=${order}`, 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (method === 'GET' && path === '/receipt' && orders.get(token)?.state === 'fulfilled') {
      return show(200, 'Test order complete', `<a href="/download?token=${token}">Download the sample file</a>`);
    }
    if (method === 'GET' && path === '/download' && orders.get(token)?.state === 'fulfilled') {
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="demo-run-sheet.txt"',
        'Cache-Control': 'no-store',
      });
      response.end('Run sheet fixture\nMeeting point: ____\nShorter route and decision time: ____\n');
      return;
    }
    missing(response, mockCsp);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => page(response, 400, 'The fixture could not read that request', '', mockCsp));
  });
  return { server, subscribers, orders, active: () => [...subscribers.keys()].filter(address => subscribers.get(address).state === 'active') };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, loopback, () => {
      server.off('error', reject);
      resolve(`http://${loopback}:${server.address().port}`);
    });
  });
}

export async function startDemo({ port = 0, signupEnabled = true, purchaseEnabled = true } = {}) {
  const mock = openMock();
  const mockUrl = await listen(mock.server, 0);
  const site = createServer((request, response) => {
    if (request.method !== 'GET') return missing(response, siteCsp);
    const path = new URL(request.url, 'http://fixture.invalid').pathname;
    const show = (heading, markup) => page(response, 200, heading, markup, siteCsp);
    if (path === '/') {
      return show('Rucking Revolution · local example', '<ul><li><a href="/learn/first-three-rucks/">Read the free guide</a></li><li><a href="/newsletter/">Newsletter</a></li><li><a href="/resources/group-ruck-kit/">Group ruck kit</a></li></ul>');
    }
    if (path === '/learn/first-three-rucks/') {
      return show('The First Three Rucks', '<p>Choose a short familiar route. Walk it, repeat it and decide what to try next.</p>');
    }
    if (path === '/newsletter/') {
      return show('The Next Ruck', '<p>One idea for your next outing every other Thursday.</p>' +
        (outboundAction(signupEnabled ? mockUrl + '/signup' : null, 'Sign up by email') || '<p>Signup is closed for now.</p>'));
    }
    if (path === '/resources/group-ruck-kit/') {
      return show('The First Four Group Rucks', '<p>Preview: choose an early return before inviting the group.</p>' +
        (outboundAction(purchaseEnabled ? mockUrl + '/checkout' : null, 'Try checkout') || '<p>The kit isn’t on sale right now.</p>'));
    }
    missing(response, siteCsp);
  });

  try {
    const origin = await listen(site, port);
    return {
      origin, mockUrl, subscribers: mock.subscribers, orders: mock.orders, activeSubscribers: mock.active,
      close: () => Promise.all([site, mock.server].map(server => new Promise(resolve => server.close(resolve)))),
    };
  } catch (error) {
    mock.server.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixture = await startDemo({ port: 4175 });
  console.log(`Local teaching fixture: ${fixture.origin}`);
}
