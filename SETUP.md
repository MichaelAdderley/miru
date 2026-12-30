# Setup: the steps that need your accounts

> **For the old version only.** These steps belong to the `cloud-version` tag. The app no longer uses accounts or a server. See [docs/MIGRATION.md](docs/MIGRATION.md).

Everything below was built and tested on a Mac with stand-ins. These steps connect the real services.
Enter keys and passwords yourself, and never paste a secret key into chat, the app or git.

## Try it now, without any accounts

```bash
npm run backend
```

```bash
npx expo start
```

`.env.local` already points at this local backend. The sign-in code is always `123456`, and nothing is emailed. Stopping it erases its data. The 3D work runs on this Mac, so it costs nothing.

What works: measurements, your 3D body, and trying on T-shirts and pants from the sample links or your own photo, with the shirt tucked in or out. Links work only for Shopify's sample stores (`*.mock.shop`) for now.

## 1. Supabase (development)

The app was called Fit Check until 2026-12-28. The development project keeps its first name, `fit-check-dev`, until it is renamed in the dashboard.

**Done 2026-12-28 for `fit-check-dev`:** parts 1, 2 and 4. Still to do: part 3, and part 2's last two commands again. They will add the try-on, outfit, pants, jacket and shoe changes (`20261228000003_try_on.sql`, `20261228000004_outfits.sql`, `20261228000005_pants.sql`, `20261228000006_jackets.sql`, `20261228000007_shoes.sql`) and the new `product` function, and update the other functions.

1. Create a project named `fit-check-dev` at [database.new](https://database.new). The free plan allows two active projects, and pauses one after a week without use. Save the database password in your password manager.
2. Sign in, link the project and create the tables:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref YOUR_DEV_REF
```

```bash
npx supabase db push --remote
```

```bash
npx supabase functions deploy --use-api
```

3. After step 2 below (email codes), switch the app over in `.env.local`: put a `#` in front of the two local lines and remove it from the two `fit-check-dev` lines, then restart Expo. Before that, nobody can sign in there.
4. In the dashboard under **Vault**, add `project_url` (the project URL) and `secret_key` (the `default` secret key). The every-minute check for stuck jobs starts working once both exist.

## 2. Email codes

This has to come before pushing the settings. Supabase's own email only reaches your team, at 2 an hour, and new free projects can't change its wording to show our 6-digit code until your own email service is connected.

1. Have a domain name you own.
2. Create a [Resend](https://resend.com) account. The free plan covers 3,000 emails a month and 100 a day.
3. Under **Domains**, add `auth.yourdomain.com`, then copy the DNS records it shows into the site where you bought the domain. Wait until it says verified.
4. Under **API Keys**, create a key that can only send emails.
5. In Supabase, open **Authentication > Email > SMTP Settings** and enter:
   - Sender: `no-reply@auth.yourdomain.com`, named `Miru`
   - Host `smtp.resend.com`, port `465`, username `resend`, password: the API key
6. Push our settings, which include the code email. Read the changes it lists before agreeing, and stop if it would turn off SMTP or Apple:

```bash
npx supabase config push
```

## 3. Modal

1. Create the account at [modal.com](https://modal.com) and add a payment card, which Modal requires. On **Settings > Usage & Billing**, set the **Workspace budget** to $45, or the highest it allows if that's less. It counts usage before free credits, and is the final stop behind our own limits.
2. Install and sign in:

```bash
pip install modal && modal setup
```

3. Create a Modal secret named `miru` in the dashboard with:
   - `CALLBACK_URL`: `https://YOUR_DEV_REF.supabase.co/functions/v1/job-callback`
   - `CALLBACK_SECRET`: a long random value, such as from `openssl rand -hex 32`
4. Deploy. It prints the address of `start`:

```bash
cd workers && modal deploy modal_app.py
```

5. Create a proxy token in Modal's settings, then add these under **Edge Functions > Secrets** in Supabase:
   - `WORKER_URL`: the address of `start`
   - `WORKER_TOKEN_ID` and `WORKER_TOKEN_SECRET`: the proxy token
   - `WORKER_CALLBACK_SECRET`: the same value as `CALLBACK_SECRET`

## 4. Apple sign-in

1. Join the Apple Developer Program ($99 a year), using your legal name, which the App Store shows as the seller.
2. Choose a bundle identifier, such as `com.yourdomain.miru`, and add it to `app.json` as `ios.bundleIdentifier`. It can't be changed after release. Register it as an App ID in Apple's developer site with **Sign in with Apple** ticked.
3. In Supabase under **Authentication > Providers > Apple**, turn it on and add the bundle identifier as a client ID. In the development project only, also add `host.exp.Exponent` so it works in Expo Go.

## 5. Production

Create a second Supabase project, `miru-prod`, and repeat steps 1 to 4 with it. Also turn off the test job there, in the SQL editor:

```sql
update public.job_kinds set enabled = false where kind = 'test';
```

Then link the app to Expo with `npx eas-cli@latest init`, and add each project's URL and publishable key to the matching Expo environment.

## Done when

On an iPhone, against the development project:

- [ ] An email code arrives and signs you in, and so does Apple
- [ ] A T-shirt finishes after you force-close the app
- [ ] Modal shows one run for one job
- [ ] A second account can't see the first one's jobs
- [ ] Deleting an account removes its rows and files

## Before a public App Store release

- Apple requires apps to cancel ("revoke") Sign in with Apple when someone deletes their account. That needs an Apple signing key on the server and isn't built.
- Privacy policy and terms pages, with links on the welcome screen.
