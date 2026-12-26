# Tagalong

Book friendly company by the hour. React pages, a Hono API on Cloudflare Workers, D1 for data, R2 for photos, Paystack for payments.

## Run it on your computer

```sh
npm install
cp .dev.vars.example .dev.vars
npm run db:local      # creates the tables
npm run seed:local    # adds sample people and accounts to log in with
npm run dev           # http://localhost:8787
```

Log in as `customer@example.com`, `admin@example.com` or `wanjiru@example.com`. The code fills itself in on your own computer.
With no Paystack key, checkout is a "Pretend to pay" button.

`npm test` runs the whole flow against a throwaway database: bookings, refunds, payouts, privacy and permissions.

## Put it online

1. In Cloudflare: **Workers & Pages > Create > Import a repository** and choose this one.
   - Build command: `npm run build`
   - Deploy command: `npm run deploy`

   Keep the project name `tagalong`, so it matches `wrangler.jsonc`. Every push to `main` then goes live by itself.
   The tables already exist. If a later change adds a file to `migrations/`, run `npm run db:remote` once: Cloudflare's own deploy key isn't allowed to change databases.
2. **Email.** Login needs it. Onboard a domain under **Email Service > Email Sending**, then set `MAIL_FROM` in `wrangler.jsonc`, for example `hello@yourdomain.co.ke`. Sending to anyone (not only your own verified addresses) needs the Workers Paid plan.
3. **Admin.** Put your email in `ADMIN_EMAILS`. Several are fine, separated by commas.
4. **Address.** Set `APP_URL` to the site's real address.
5. **Paystack test key.** `npx wrangler secret put PAYSTACK_SECRET_KEY` and paste your `sk_test_` key. In Paystack, set the test webhook to `<APP_URL>/api/paystack/webhook`. If your dashboard shows a `whsec_` signing secret, add it as `PAYSTACK_WEBHOOK_SECRET`.

## Sample people

A test site fills itself with 45 made-up people from across Africa (`src/server/samples.json`). They're labelled "Sample", accept bookings by themselves, and disappear once `APP_ENV` is `live`. The photos are free stock pictures from Unsplash and Pexels, each with its source in that file.
Search engines are told to stay away while testing. Remove the `X-Robots-Tag` line in `public/_headers` when you launch.

## Rules the code enforces

| Rule | Where |
|---|---|
| 18+, and an approved ID before booking or messaging | `src/server/account.ts`, `lib.ts` |
| ID pictures are visible to admins only and deleted after the decision | `src/server/admin.ts` |
| No answer in 24 hours, or a decline: full refund | `src/server/money.ts` |
| Free cancelling until 24 hours before. After that the companion is still paid | `src/server/money.ts` |
| Payout 48 hours after the booking ends, paused by a reported problem | `src/server/money.ts` |
| 15% fee, price limits, activities and offers | `src/shared.ts` |

A job runs every 10 minutes to end unanswered requests, finish past bookings and release payouts. `PAYOUT_MODE` is `manual`, so an admin presses "Send payout". Change it to `auto` once you trust it.

## Before real money

- Paystack has approved this type of business and the delayed payouts, in writing.
- Paystack has confirmed the M-Pesa recipient details in `addRecipient` (`src/server/paystack.ts`), and transfers without a one-time code are switched on.
- A lawyer has reviewed `/terms` and `/privacy`, and you have checked whether you must register with the Office of the Data Protection Commissioner, since you handle IDs.
- Then set `APP_ENV` to `live`, `ALLOW_LIVE_PAYMENTS` to `yes`, and swap in the live key. Until both are set, live keys are refused.
