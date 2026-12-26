# Backend

Login, staff permissions, the 24/7 trading worker and the database for all five apps.
**It trades with a mock broker and invented prices. No real money moves.**

## Run it on your computer

Needs Node.js 20.19 or later.

    npm install
    cp .env.example .env    # set OWNER_EMAIL to your own email
    npm run dev             # http://127.0.0.1:8787

Then start any web app from its own folder. With `SMTP_HOST` empty, codes are printed here in the terminal.
Without `DATABASE_URL`, everything is kept in memory and disappears on restart.

    npm test        # 67 automated checks
    npm run build   # checks the code and builds the trading worker

To run the staff and worker checks on Postgres too, use an empty database: `TEST_DATABASE_URL=postgres://... npm test`

## First steps after starting

1. Open the client firm admin, choose "Set or reset password" and use the address in `OWNER_EMAIL`. Only that mailbox can become the first owner.
2. Add a second person in Staff and roles. **You need two people**: nobody can approve their own request, not even the owner.
3. Everything starts empty and in paper mode. Before anyone can trade live, all of this must be true:
   - Super admin: the firm's setup, licence and legal tasks are finished and the firm is live
   - Super admin: the strategy has passed every gate, and its markets are cleared for that country
   - Firm admin: the strategy is offered in that country and its markets are set to live
   - Trader: identity checked, risk text accepted, 20 paper days and 10 paper trades done
   - Firm admin: live access for that trader is asked for and approved by a second person
   - Trader: confirms with a code from their email

## How it works

- **Switches** (`features` in `server/rules.ts`). Modules, product options, countries and feature switches set by staff reach every open trader app within about two seconds. The server enforces them. Stopping, pausing and closing always work.
- **Sign-in and staff API** (`server/app.js`, `server/staff.js`). `server/policy.js` lists every change staff can make, who may make it, and what needs a second person. Anything not on the list is refused.
- **Trading worker** (`server/worker.ts`). Runs every trader's engine all day, also when their app is closed. The web and mobile apps show a live copy and send requests. The server checks each request again.
- **Database**. Only one worker can run for each database. It saves every 10 seconds and after every action, and continues from there after a restart. If the server loses power, up to 10 seconds of practice trading can be lost.

`MARKET_SPEED` sets how many market minutes pass each second on the mock exchange. At 1, the 20 paper days take 8 hours. In our test on 2 cores, 1,000 traders took 0.7 seconds at each candle close, close to the limit of 1 second at that speed.

## Put everything on one VPS (simplest)

One server and one domain run all apps. Keep the folders next to each other.

1. Use a **VPS** plan, not shared hosting. Install Node.js 20.19 or later, Postgres and a web server with HTTPS, such as Caddy or Nginx.
2. In this folder run `npm ci`, `npm run build` and `npm run add-web`. The last one builds the four web apps and copies them into `public`.
3. Create `.env` with `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=8787`, `APP_ORIGIN` with your one address, and a new `APP_SECRET`.
4. Keep `npm start` running with systemd or PM2, and send web traffic to port 8787. The proxy must set `X-Forwarded-For` and allow WebSockets on `/live`. Caddy does both by itself.
5. Back up Postgres every day.

The trader app is then at the main address, and the others at `/firm/`, `/platform/` and `/ops/`.

## Web apps on Vercel, backend on the VPS

1. Do steps 1 to 5 above without `npm run add-web`, on an address such as `api.yourfirm.com`.
2. Follow "Put it on Vercel" in each web folder.
3. In `.env` here, set `APP_ORIGIN` to all web addresses, `STAFF_URLS`, `LIVE_URL=wss://api.yourfirm.com/live` and `CLIENT_IP_HEADER=x-vercel-forwarded-for`.

Vercel's extra preview addresses will not work unless you add them to `APP_ORIGIN`.

## This backend on Vercel (practice trading)

Vercel only runs code while a request is open. So trading there is **practice**: each time a trader's app asks, the mock market and every account catch up to the present. While nobody has a trader app open, nothing trades, and after a long gap at most 720 simulated minutes are caught up at once. Protective stops therefore only work while an app is open. Never connect a real broker in this mode.

After changing `server/` or `packages/core`, run `npm run build:worker` and commit `api/_practice/practice.mjs`, because Vercel does not build it.

1. Choose this folder as the Root Directory in Vercel. `vercel.json` holds the rest.
2. In Vercel's settings, add `DATABASE_URL`, `APP_SECRET`, `APP_ORIGIN`, `OWNER_EMAIL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `CLIENT_IP_HEADER=x-vercel-forwarded-for`. Then deploy again.
   To test without email, set `TEST_OTP=123456` instead of the SMTP settings. Every code is then 123456. Delete it before real users join.
3. Open `/api/health`. It names anything that is missing.
4. For real trading, run `npm start` on a VPS with the same `DATABASE_URL`, `APP_SECRET` and `APP_ORIGIN`. Then set `LIVE_URL=wss://its-address/live` in Vercel. Practice stops and the VPS continues the same accounts.

## Email

Use SMTP port 587 or 465. Set SPF, DKIM and DMARC records on your mail domain, or codes may land in spam.

## A firm with its own server and database

1. In Super admin, add the firm, open it and create a link key. It is shown once.
2. On the firm's server set `FIRM_ID` (from the firm's web address in Super admin), `PLATFORM_URL`, `PLATFORM_KEY`, `BRAND_NAME` and its own `OWNER_EMAIL`, `DATABASE_URL` and `APP_SECRET`.
3. That server opens only the firm admin and trader apps. It sends the platform its version and number of live traders, never trader names. It collects stops, ceilings and approvals. If the link is lost for 15 minutes, new entries pause. Stops and exits continue.

## Replace the three mocks

| Now | Contract to implement | Where to plug it in |
|---|---|---|
| Mock exchange | `MarketDataProvider` in `packages/core/types.ts` | `start` and `beat` in `server/worker.ts` |
| Mock broker | `BrokerProvider` in `packages/core/types.ts` | `open` in `server/worker.ts` |
| Mock KYC | `start` and `status` in `server/kyc.js` | `createApp` in `server/app.js` |

Before any real order is possible:

- Save each order to the database before it is sent, and match every open order and position with the broker when the worker starts. The mock broker is saved together with the account, so this step does not exist yet.
- Keep broker keys on the server only, in a secrets store.
- Run the tests in `tests/core.test.ts` against the broker's sandbox: no repeat orders, lost replies, part fills, stops during an outage.
- Add real market hours, and prices from a licensed feed.
- Have the server tested by an outside security company.
- Remove the Simulator page and the ribbon only when both mocks are gone.

## Folders

- `server` sign-in, staff API, trading worker, email, KYC and storage
- `api`, `vercel.json` and `vercel-static` only for Vercel
- `packages/core` trading logic: exchange, broker, strategies, risk, engine, backtest, AI scorer. The web folders hold a copy in `src/shared/core`, so make changes in both
- `packages/admin` what a new installation starts with. Run `npm run start-data` after changing it
