# Sleeve

You need a Cloudflare account and Node.js. Run these inside this folder.

1. `npx wrangler login`
2. `npx wrangler d1 create music-db`, then paste the database_id into `wrangler.toml`
   (if Wrangler offers to add the config for you, say no)
3. `npx wrangler r2 bucket create music-files` (R2 may ask you to add a payment method first)
4. `npx wrangler d1 execute music-db --remote --file=schema.sql`
5. `npx wrangler pages project create music-site` (production branch: main)
6. `npx wrangler pages deploy --branch=main`

If the name `music-site` is taken, change it in `wrangler.toml` and in the commands.

To test on your computer: `npx wrangler d1 execute music-db --local --file=schema.sql`,
then `npx wrangler pages dev`.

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
