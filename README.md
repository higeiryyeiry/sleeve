# Sleeve

Sleeve is a full-stack music site. It uses Cloudflare Pages for the website and API,
Cloudflare D1 for accounts and releases, and R2 for music and image uploads. GitHub
Pages cannot run the API or store uploads, so it is not a suitable host for this app.

## First-time setup

You need a Cloudflare account, Node.js, and Wrangler. Run these commands from the
repository root:

1. Log in with `npx wrangler login`.
2. Create the database with `npx wrangler d1 create music-db`. Copy the returned
   `database_id` into `wrangler.toml`, replacing `PASTE_YOUR_DATABASE_ID`.
3. Create the upload bucket with `npx wrangler r2 bucket create music-files`.
4. Create the Pages project with
   `npx wrangler pages project create music-site --production-branch=main`.
5. Initialize the database with
   `npx wrangler d1 execute music-db --remote --file=schema.sql`.
6. In the repository's **Settings → Secrets and variables → Actions**, add:
   - `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with Cloudflare Pages edit access.
   - `CLOUDFLARE_ACCOUNT_ID`: your Cloudflare account ID.

Once configured, every push to `main` deploys the site to Cloudflare Pages. You can
also run the **Deploy to Cloudflare Pages** workflow manually from the Actions tab.
The deployment URL is shown in the workflow run. The Pages project must exist before
the first workflow run.

For local development, initialize a local database with
`npx wrangler d1 execute music-db --local --file=schema.sql`, then run
`npx wrangler pages dev`.

Dragging the folder into the Cloudflare dashboard won't work, because it skips the `functions` folder.

## Updating a site you already set up
Keep your own `wrangler.toml` (it has your database_id). Run this once, then deploy again:

`npx wrangler d1 execute music-db --remote --file=migrate.sql`

To add font uploads to a site that already has singles and albums, run this once instead:

`npx wrangler d1 execute music-db --remote --file=migrate-fonts.sql`

If you're still on the very first version, run both files.

(Use `--local` instead of `--remote` for your test copy.) Skip this on a new setup.

## Before opening it to the public
Add rate limiting or Turnstile to signup and login, and a way to remove uploads that break the rules or copyright.
