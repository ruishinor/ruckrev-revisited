# Local reference · hosted hand-offs

This fixture runs on Node.js 22 or later with no dependencies. It starts the static-site equivalent and a pretend provider on two different loopback ports. Use `example.test` email addresses. It sends no mail, charges no money, and handles no real participant data. Closing the process discards all records.

```sh
node --version
node --test demo.test.mjs
node demo.mjs
```

Open `http://127.0.0.1:4175/`. Read the guide, follow signup and checkout links, and choose simulate payment or decline on checkout. The provider fixture follows own-origin form submission rules. Its pretend email inbox is represented in automated tests, which use the in-memory pending confirmation and unsubscribe tokens to show the lifecycle.

| File | Purpose | Correspondence in the real launch |
|---|---|---|
| `launch-links.mjs` | URL gating, exact hostname check, attribute escaping | Adapt to a small production config validation module and reused static anchors |
| `demo.mjs` | Two simulated sites, signup state and provider checkout/receipt protection | Static pages in Revisited; MailerLite and Payhip take the place of the provider fixture |
| `demo.test.mjs` | Uses HTTP requests to prove enable/disable, opt-in/out, duplicate qualification, download and refund consequences | Add a small integration test for site markup; qualify providers in their supported account/testing modes |
| `verification.txt` | Executed local result | Evidence about this fixture only |

Follow the [handbook](../handbook.md) for real provider setup. Fixture tokens are local demonstrations with in-memory lifetime. The fixture models false-success prevention, eligible audience, idempotent checkout for the same attempt string, and a receipt that can retrieve an existing file later. Real providers implement identity, restricted access, expiry, consent storage, email delivery, payment and reconciliation independently. A hosting environment should never run this class exercise as a public server.
