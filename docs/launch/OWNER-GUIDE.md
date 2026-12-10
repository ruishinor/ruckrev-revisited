# Owner guide · newsletter, kit and website

Plain steps for running the launch yourself. The [implementation handbook](../launch-research/handbook.md) has the full background. This page tells you what to click and what to check.

## How the website switches things on

Everything is in one file: `src/data/launch.mjs`. The newsletter and the kit each have a `state`:

| State | What visitors see |
|---|---|
| `hidden` | The page exists, but nothing links to it, search engines are told to skip it, and it's left out of the sitemap. **This is the setting today.** |
| `preview` | The page is linked from the site, but there's no signup or buy button. It says signup or sales are closed. |
| `live` | The page shows one button that goes to your provider's page. |

`live` only builds if every required field is filled in and the link is a clean `https://` address on a host you listed in `allowedHosts`. That means no `?`, `#`, port or login in the URL. If anything's missing, the build fails on purpose and nothing goes out.

**To change a state:** edit the file in a pull request, wait for the checks to pass, then merge. Merging to `main` publishes the site, so only merge when you mean it.

**To switch something off quickly:** set its state back to `hidden` (or `preview`), merge, and the button is gone after the deploy. Orders, subscribers and unsubscribe links keep working at the provider. Switching off the website button doesn't touch them.

## Newsletter: *The Next Ruck*

Do these in MailerLite (or the fallback you choose). Handbook section 5 has the detail.

1. **Account.** Make the account with an address you control. Turn on two-factor login and save the backup codes in your password manager. Read and accept the data processing agreement (D-N1).
2. **Groups.** Make two groups: `The Next Ruck` for real subscribers, and `RR newsletter test` for your own test addresses.
3. **Form.** Make a hosted (shareable) signup form for `The Next Ruck`. Ask for the email address only. Turn on double opt-in, so people must click a confirmation email first.
4. **Tracking off.** Turn off open and click tracking (D-N3). Send yourself a test and check that the links aren't rewritten.
5. **Sender.** Set the sender name and a reply address that works (D-N2). Authenticating a domain needs DNS access. Don't change MX records.
6. **Test with your own addresses only:**
   - Sign up. You should get a confirmation email, and you shouldn't be in the group until you click it.
   - Sign up again with the same address. You shouldn't get two subscriptions.
   - Unsubscribe from a test email. Check that you're excluded from the next send.
   - Export the group and check what fields come out.
7. **Connect the site.** Copy the form's share URL. In `launch.mjs`, set:
   - `signupUrl` to that URL;
   - `allowedHosts` to that URL's host, exactly;
   - `providerName` and `senderName`;
   - `trackingDisabled` to `true`;
   - `state` to `live`.

   Open a pull request.
8. **Privacy.** When the newsletter is `live`, the privacy page gets a newsletter section automatically. Check its wording with whoever handles your privacy questions (D-M5) before you merge.

**Sending an issue:** write it, label it (`NR-001`, `NR-002`…), preview it on a phone, send it to the test group, then schedule it for Thursday in Europe/Oslo time. If a send looks stuck, check the campaign status first. **Never just send it again to everyone.**

## Kit: *The First Four Group Rucks*

The paid files are **never** put in this repository or the website. Keep them in your private folder and in the shop only.

1. **Decide first:** D-K1, D-K2 (run the comparison exercise), D-K3, D-K6 and D-C1 to D-C4 in the [decision register](DECISIONS.md).
2. **Shop.** In Payhip, create one **unlisted** digital product: *The First Four Group Rucks*, in NOK. Upload the approved edition 1.0 files (PDF, Word sheets, HTML version). Put the edition number in each file name.
3. **Free test.** Make a 100% coupon and buy it yourself with a test address. Check:
   - the receipt shows the right title, edition and price;
   - the files open;
   - "resend receipt" works.

   Delete the coupon afterwards. A free test can't prove card payments work. For those, use the provider's test mode, or a real charge and refund you've approved (D-C6).
4. **Connect the site.** In `launch.mjs`, under `product`, fill in:
   - `checkoutUrl`, plus its exact host in `allowedHosts`;
   - `providerName`, `priceLabel` (for example `129 NOK`) and `priceNote` (for example `Including VAT where it applies`; this needs a D-C4 answer);
   - `sellerName`, `sellerDetails`, `supportEmail` and `withdrawalText`.

   Then set `state` to `live` and open a pull request. The terms and privacy pages gain a purchases section automatically. Have someone qualified check it.
5. **Helping a buyer:** ask for the order number or receipt email, **never card details**. Find the order in Payhip, then resend the receipt or reset the download limit. Do refunds only through Payhip.

## Website: moving the real domain

Don't do this until the [launch checklist](LAUNCH-CHECKLIST.md) is complete and you've decided D-M3 and D-M4.

- Today `ruckingrevolution.org` and `www` belong to the **v1** Vercel project, `rucking-revolution`, and show a maintenance page. The new site is the **v2** project, `ruckrev-revisited`.
- Moving the domain means removing it from v1 and adding it to v2 in Vercel's Domains settings. A domain can only be on one project at a time. **Don't touch MX, SPF, DKIM or DMARC records.** They're your mail.
- **To go back:** move the domain back to v1. Nothing about orders or subscribers changes when you do.

Step-by-step commands and checks are in the [launch checklist](LAUNCH-CHECKLIST.md#cutover-and-rollback).
