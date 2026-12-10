import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseLink, outboundAction } from './launch-links.mjs';
import { startDemo } from './demo.mjs';

function post(origin, path, fields) {
  return fetch(origin + path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    redirect: 'manual',
  });
}

test('public action is optional and approved destinations use HTTPS', () => {
  const hosts = ['signup.example.test'];
  assert.equal(releaseLink(undefined, true, hosts), null);
  assert.equal(releaseLink('https://signup.example.test/join', false, hosts), null);
  assert.equal(releaseLink('https://signup.example.test/join', true, hosts), 'https://signup.example.test/join');
  for (const destination of [
    'http://signup.example.test/join',
    'https://other.example.test/join',
    'https://signup.example.test/join?email=demo@example.test',
    'https://signup.example.test:444/join',
    'https://hello@signup.example.test/join',
  ]) {
    assert.throws(() => releaseLink(destination, true, hosts));
  }
  assert.equal(outboundAction(null, 'Sign up'), '');
});

test('free guide stays accessible and the public site does not submit a form', async context => {
  const app = await startDemo({ signupEnabled: false, purchaseEnabled: false });
  context.after(app.close);
  const guide = await fetch(app.origin + '/learn/first-three-rucks/');
  assert.equal(guide.status, 200);
  assert.match(guide.headers.get('content-security-policy'), /form-action 'none'/);
  const newsletter = await fetch(app.origin + '/newsletter/');
  const product = await fetch(app.origin + '/resources/group-ruck-kit/');
  assert.doesNotMatch(await newsletter.text(), /href=/);
  assert.doesNotMatch(await product.text(), /href=/);
});

test('signup needs confirmation and unsubscription excludes the address', async context => {
  const app = await startDemo();
  context.after(app.close);
  const email = 'reader@example.test';
  const page = await fetch(app.origin + '/newsletter/');
  assert.ok((await page.text()).includes(app.mockUrl + '/signup'));
  assert.equal((await post(app.mockUrl, '/signup', { email: 'reader@example.com' })).status, 400);
  assert.equal((await post(app.mockUrl, '/signup', { email })).status, 200);
  assert.deepEqual(app.activeSubscribers(), []);
  const confirmation = app.subscribers.get(email).confirmation;
  await fetch(app.mockUrl + '/confirm?token=' + confirmation);
  assert.deepEqual(app.activeSubscribers(), []);
  assert.equal((await post(app.mockUrl, '/confirm', { token: confirmation })).status, 200);
  assert.equal((await post(app.mockUrl, '/confirm', { token: confirmation })).status, 400);
  assert.deepEqual(app.activeSubscribers(), [email]);
  const token = app.subscribers.get(email).unsubscribe;
  await post(app.mockUrl, '/unsubscribe', { token });
  await post(app.mockUrl, '/unsubscribe', { token });
  assert.deepEqual(app.activeSubscribers(), []);
  await post(app.mockUrl, '/signup', { email });
  assert.deepEqual(app.activeSubscribers(), []);
});

test('payment decline has no order and a successful attempt has one recoverable, revocable download', async context => {
  const app = await startDemo();
  context.after(app.close);
  const product = await fetch(app.origin + '/resources/group-ruck-kit/');
  assert.ok((await product.text()).includes(app.mockUrl + '/checkout'));
  const checkout = await fetch(app.mockUrl + '/checkout');
  const [, attempt] = (await checkout.text()).match(/name="attempt" value="([^"]+)"/);
  const payload = { attempt, email: 'buyer@example.test', outcome: 'decline' };
  assert.equal((await post(app.mockUrl, '/checkout', payload)).status, 402);
  assert.equal(app.orders.size, 0);
  payload.outcome = 'approve';
  const success = await post(app.mockUrl, '/checkout', payload);
  const repeated = await post(app.mockUrl, '/checkout', payload);
  assert.equal(success.status, 303);
  const receipt = success.headers.get('location');
  assert.equal(repeated.headers.get('location'), receipt);
  assert.equal(app.orders.size, 1);
  assert.equal(app.subscribers.size, 0);
  const recovery = await fetch(app.mockUrl + receipt);
  assert.equal(recovery.status, 200);
  const token = new URL(receipt, app.mockUrl).searchParams.get('token');
  assert.equal((await fetch(app.mockUrl + '/download')).status, 404);
  const download = await fetch(app.mockUrl + '/download?token=' + token);
  assert.match(download.headers.get('content-disposition'), /demo-run-sheet\.txt/);
  assert.match(await download.text(), /Meeting point/);
  app.orders.get(token).state = 'refunded';
  assert.equal((await fetch(app.mockUrl + '/download?token=' + token)).status, 404);
});
