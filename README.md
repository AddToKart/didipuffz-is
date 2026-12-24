# Didipuffz Inventory

Stock, sales, utang, and the puhunan/tubo split. A static React app that talks directly to Supabase; there is no server to host.

Built with React, TypeScript, Tailwind CSS, shadcn/ui and Motion. Colors and fonts are set in `src/styles.css`; the shadcn components are in `src/components/ui`.

## Try it locally without Supabase

Use Node.js 24 or newer. Run `npm ci` once if dependencies are missing.

- Run `npm run demo -- --sample` for three made-up brands with about six months of sales, restocks and utang, so every chart has something to show.
- Run `npm run demo` for an empty shop with first-time setup.

Open the local URL printed in the terminal. The demo runs the SQL migrations in memory with PGlite. It skips login and ignores Supabase credentials. Tabs share the same test shop until you stop the process with Ctrl+C. Restart to reset. Use fictional data only.

## Run the app and database on Kiri

On Windows, start Kiri and run this from the project folder:

```powershell
npm run docker:up
```

- App and account setup at [127.0.0.1:8080](http://127.0.0.1:8080/)
- Supabase Studio at [127.0.0.1:54323](http://127.0.0.1:54323/)
- Local Supabase API on port 54321 and Postgres on port 54322

The first run downloads the images. The script starts Postgres, Auth, the REST API and Studio with the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), applies the repository migrations, and builds the frontend in Kiri. Create a local username on the app and complete setup for that account. The local stack starts empty and uses its own database and accounts.

Run `npm run docker:up` again after code or migration changes. Run `npm run docker:stop` to stop this stack and keep the local database. These commands use `.docker-local` for local state and the `kiri` Docker context. Treat this as a local development stack. Keep the database, API and Studio ports off public networks.

With the stack running, `npm run test:kiri` checks real local Auth and PostgREST against temporary accounts. It verifies prices and costs to the centavo, concurrent sales, payments, stock, cash, history and undo, then deletes its test accounts. Run `npm test` for the database and calculation regression suite.

## Share available stock

Open **Stock**, choose **Share stock**, and publish a page name. Copy the link to send to clients. Guests can search by brand or flavor and see how many units are available. The count excludes reserved units.

**Turn off link** disables that address. Publishing again gives you a new address. Links from the Kiri setup work on the local machine. For clients to open the link elsewhere, publish it from the deployed site.

## The live site

It runs at https://didipuffz.vercel.app, with its data in the Supabase project `didipuffz` (`csifyvsckdggpyhvpmaa`, Singapore). The two sections after this one are only needed to build it again from scratch.

- Pushing to `main` updates the site.
- For a database change, add a new file to `supabase/migrations` and never edit an applied one. Once per computer, run `npx supabase link csifyvsckdggpyhvpmaa`. Then preview with `npx supabase db push --remote --dry-run` and apply with `npx supabase db push --remote`.
- Login settings are in `supabase/config.jsonc`. Preview with `npx supabase config diff` and apply with `npx supabase config push`.

## Set up Supabase (once)

1. Create a project at supabase.com. Pick the Singapore region, the closest to Manila.
2. In **SQL Editor**, run the SQL files in `supabase/migrations` in numbered order. Skip migrations you already applied.
3. In **Authentication > Sign In / Providers**:
   - **Allow new users to sign up**: on, for now.
   - **Email**: enabled, with **Confirm email** turned **off**. Usernames have no mailbox, so a confirmation could never arrive.
   - **Email > Minimum password length**: 8.
4. Put the app online (next section), open it, choose **Create account**, and make his username and password.
5. Go back to **Authentication > Sign In / Providers** and turn **Allow new users to sign up** off. The Create account button disappears. Until then anyone with the link can register, though they only ever get their own empty shop.
6. Optional, to bring in his Excel: open `supabase/import_excel.sql`, fill in the four puhunan amounts at the top, and run it in the SQL Editor. It needs his account to be the only one. The file has real customer names, so it is kept out of Git: keep your own copy safe.
7. On Home, enter starting cash and any existing stock and utang you have not imported. Each step saves immediately. Check totals before choosing **Finish setup**. Existing installations skip setup.

## Put it online (Vercel)

Vercel hosts the site. Supabase keeps the logins and the data. `vercel.json` holds the build settings and security headers.

1. Put this folder in a **private** GitHub repository. `.gitignore` already leaves out `.env`.
2. On vercel.com, choose **Add New > Project** and import the repository. The build settings fill in by themselves.
3. Under **Environment Variables**, add both of these, from the Supabase project's API settings:
   - `VITE_SUPABASE_URL`: `https://your-project.supabase.co`
   - `VITE_SUPABASE_KEY`: the publishable (or anon) key. Never the secret or `service_role` key.
4. Press **Deploy**. It stops with a message if a value is missing or the key is a secret one.
5. Open the link, log in, record a small sale, check it in History, and undo it.

Every push to the main branch updates the site. After changing an environment variable, redeploy for it to take effect.

Without GitHub: run `npx vercel` in this folder, add the two variables in the project's settings, then run `npx vercel --prod`.

Vercel's free Hobby plan is for personal, non-commercial use only. A shop's inventory may count as commercial, so check their terms or use the Pro plan.

If you use a custom Supabase domain, add it to `connect-src` in `vercel.json`.

## Accounts and security

- A username is stored in Supabase as `username@didipuffz.internal`, a domain that can never receive mail. Do not change that domain: existing accounts would stop working.
- Each account has its own shop. The database only returns the logged-in account's rows, and all changes go through functions that check the account. `npm test` proves this for every table, view and function, including new ones.
- He can change his password from his name in the menu. It asks for the current one.
- There is no "forgot password" email. To reset it, run this in the **SQL Editor** with his username and a temporary password, then have him change it:

  ```sql
  update auth.users set encrypted_password = extensions.crypt('temporary-password', extensions.gen_salt('bf'))
  where email = 'username@didipuffz.internal';
  delete from auth.sessions where user_id = (select id from auth.users where email = 'username@didipuffz.internal');
  ```

- Protect the Supabase account itself with a strong password and two-factor login. Whoever gets in there can read everything.
- The free Supabase plan has no downloadable backups and pauses a project after about a week without use. Use **Export all** in History regularly to keep a copy.

## Monthly reports

Open **History** or choose **Reports** on Home. Tap a bar or select a month to change the summary and log. The current month compares results so far against the full previous month. All dates use Manila time.

- **Tubo collected** counts the part of each payment above the receipt’s remaining cost. It excludes cash deposits, withdrawals and restocks.
- **Gross profit** is sales minus the cost of items sold in the sale month. This includes unpaid sales and losses. Discounts already reduce sales.
- **Units sold** counts pieces, including those sold on credit. **Restocked** excludes starting inventory. Reservations affect neither figure until sold.
- **Removed stock** is what was left when a flavor or brand was removed. It leaves the stock without changing cash, tubo or gross profit; its puhunan is written in the entry. Undo it from the log.
- **Export Excel** downloads monthly totals and the full transaction log for the month or all months, regardless of log search filters. Undone rows remain labeled with their numeric fields blank. Balances reflect the export date. The file can contain customer names.

## Work on it

```
npm install
copy .env.example .env    # then fill in the two values
npm run dev
```

## How the money works

- Each restock saves its own puhunan. Sales use the oldest stock first.
- A payment returns the sale's puhunan first; anything above that is tubo.
- Nothing is edited or deleted. Mistakes are undone from History and stay visible there.
- All rules live in the database functions in `supabase/migrations`. The app can read tables but only write through those functions.

Once the first migration has been run on the real project, don't edit it. Put future changes in a new migration.

`npm test` runs the real migration in an embedded Postgres and checks these rules.

## Daily use

- Use Restock for new purchases. Each flavor starts at its last supplier cost. Add gas or delivery on the review screen to spread it across all units. Choose the funding source before confirming. A brand default applies to all flavors without manual edits. Check the item list, funding and remaining cash before confirming. Personal money goes straight to the purchase.
- On Home, **Check cash balance** records a cash count and the chosen puhunan and tubo split. It creates an undoable History adjustment without recording new sales or collected tubo.
- In Stock, open a flavor and choose **Record personal use** to take available units out at cost. It creates a History entry you can undo.
- Stock shows available units. Two or fewer available is low stock. Reserved units stay in inventory value and cannot be sold to another buyer. Release or complete holds from Stock. Undoing a completed sale returns units to available stock.
- Price buttons apply per piece. The extra discount applies once across the whole receipt. The sale uses FIFO per flavor and recovers the combined cost first.
- Customer payments apply oldest first. History shows each allocation separately. Undoing one payment allocation reverses the whole collection. Undoing a sale reverses the whole receipt and its payments.
- History amounts represent business cash movement. Sale details include the full agreed price. Monthly sales exclude starting debts from the new setup and import. Older imports already recorded as sales are left unchanged.
