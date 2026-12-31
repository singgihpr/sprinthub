# External Service Configuration

This document covers configuration for external services that integrate with SprintHub. These services are configured outside the codebase (via cloud consoles, third-party dashboards, etc.) but require credentials to be added to your `.env` files.

## Table of Contents

1. [Google SSO (OIDC)](#google-sso-oidc)
2. [SMTP Email Providers](#smtp-email-providers)
3. [Stripe Billing](#stripe-billing)
4. [Environment Variables Reference](#environment-variables-reference)

---

## Google SSO (OIDC)

SprintHub supports Google login via OpenID Connect (OIDC). Users can sign in with their Google accounts instead of creating a password.

### Prerequisites

- Google Cloud Console access
- SprintHub domain (for production) or localhost (for development)

### Step 1: Create Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click the project dropdown at the top (or "Select a project")
3. Click **NEW PROJECT** (top right)
4. Project name: `SprintHub` (or your preferred name)
5. Click **CREATE**
6. Wait for project creation, then select it from the dropdown

### Step 2: Configure OAuth Consent Screen

1. In the left sidebar, go to **APIs & Services** → **OAuth consent screen**
2. Choose **External** (for testing) or **Internal** (for organization-only, requires Workspace)
3. Click **CREATE**
4. Fill in the required fields:
   - **App name**: `SprintHub` (or your app name)
   - **User support email**: Your email address
   - **Developer contact information**: Your email address
5. Click **SAVE AND CONTINUE**
6. On the **Scopes** page, click **ADD OR REMOVE SCOPES**
7. Search for and select these scopes:
   - `openid`
   - `email`
   - `profile`
8. Click **UPDATE**
9. Click **SAVE AND CONTINUE**
10. On the **Test users** page, add Google accounts that will test the app (for External apps)
11. Click **SAVE AND CONTINUE**
12. Review and click **BACK TO DASHBOARD**

### Step 3: Create OAuth 2.0 Client ID

1. In the left sidebar, go to **APIs & Services** → **Credentials**
2. Click **+ CREATE CREDENTIALS** (top)
3. Select **OAuth client ID**
4. Application type: **Web application**
5. Name: `SprintHub Web Client`
6. Under **Authorized JavaScript origins**, add:
   - For local development: `http://localhost:8030`
   - For production: `https://sprinthub.salamsolusi.com`
7. Under **Authorized redirect URIs**, add:
   - For local development: `http://localhost:8030/api/auth/oidc/callback`
   - For production: `https://sprinthub.salamsolusi.com/api/auth/oidc/callback`
8. Click **CREATE**
9. A dialog will appear with your **Client ID** and **Client Secret**
10. **Copy both values** and save them securely (you'll need them in the next step)
11. Click **OK**

### Step 4: Configure SprintHub

Add these variables to your `.env` file (root directory for Docker, or `backend/.env` for local development):

```bash
# Google SSO (OIDC) Configuration
OIDC_ISSUER_URL=https://accounts.google.com
OIDC_CLIENT_ID=your-client-id-from-google-cloud-console.apps.googleusercontent.com
OIDC_CLIENT_SECRET=your-client-secret-from-google-cloud-console

# Important: APP_BASE_URL must match the authorized JavaScript origin
# For local development:
APP_BASE_URL=http://localhost:8030

# For production:
APP_BASE_URL=https://sprinthub.salamsolusi.com
```

**Important Notes:**
- `APP_BASE_URL` is used to construct the redirect URI: `{APP_BASE_URL}/api/auth/oidc/callback`
- The redirect URI in Google Cloud Console must match exactly (including protocol and port)
- `OIDC_ISSUER_URL` for Google is always `https://accounts.google.com`

### Step 5: Test the Configuration

1. Restart the backend:
   ```bash
   docker compose restart backend
   ```

2. Navigate to the login page in your browser
3. You should see a "Sign in with Google" button (if OIDC is configured)
4. Click it and verify:
   - Redirects to Google login
   - After login, redirects back to SprintHub
   - User is created/updated in the database

### Troubleshooting

**Error: "redirect_uri_mismatch"**
- Verify the redirect URI in Google Cloud Console matches exactly: `{APP_BASE_URL}/api/auth/oidc/callback`
- Check that `APP_BASE_URL` in `.env` matches the authorized origin

**Error: "access_denied" or "redirect_uri not authorized"**
- Ensure you've published the OAuth consent screen (for External apps)
- Or add your Google account as a test user

**Error: "invalid_client"**
- Verify `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are correct
- Check for typos or extra whitespace in the `.env` file

**User not created after login**
- Check backend logs: `docker compose logs backend`
- Verify the database is accessible and migrations have run

---

## SMTP Email Providers

SprintHub sends transactional emails (invites, weekly digests, etc.) via SMTP. Configure your preferred email provider below.

### Brevo (Recommended for Production)

Brevo (formerly Sendinblue) offers a free tier with 300 emails/day.

#### Step 1: Create Brevo Account

1. Go to [Brevo](https://www.brevo.com/)
2. Sign up for a free account
3. Verify your email address

#### Step 2: Configure Sender Domain

1. In the Brevo dashboard, go to **Senders & Domains** → **Domains**
2. Click **Add a Domain**
3. Enter your domain (e.g., `salamsolusi.com`)
4. Follow the DNS configuration instructions:
   - Add SPF record to your DNS
   - Add DKIM record to your DNS
   - Add DMARC record (recommended)
5. Wait for DNS propagation (can take up to 24 hours)
6. Once verified, go to **Senders & Domains** → **Senders**
7. Click **Add a Sender**
8. Configure:
   - **Sender name**: `SprintHub`
   - **Sender email**: `noreply@salamsolusi.com` (or your preferred address)
   - Select the verified domain

#### Step 3: Get SMTP Credentials

1. Go to **SMTP & API** in the left sidebar
2. Click **Generate a new SMTP key**
3. Copy the **SMTP key** (this is your password)
4. Your SMTP login is your Brevo account email

#### Step 4: Configure SprintHub

Add to your `.env` file:

```bash
# Brevo SMTP Configuration
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your-brevo-login-email@example.com
SMTP_PASS=your-brevo-smtp-key
EMAIL_FROM=noreply@salamsolusi.com
EMAIL_FROM_NAME=SprintHub
```

**Important Notes:**
- `EMAIL_FROM` must be a verified sender in Brevo
- `SMTP_USER` is your Brevo account email, not the sender email
- `SMTP_PASS` is the SMTP key, not your account password

### MailHog (Local Development)

MailHog is a local email testing tool that captures emails without sending them.

#### Step 1: Install MailHog

**macOS (Homebrew):**
```bash
brew install mailhog
brew services start mailhog
```

**Docker:**
```bash
docker run -d --name mailhog -p 1025:1025 -p 8025:8025 mailhog/mailhog
```

#### Step 2: Configure SprintHub

Add to your `.env` file:

```bash
# MailHog SMTP Configuration (Local Development)
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=noreply@localhost
EMAIL_FROM_NAME=SprintHub
```

#### Step 3: View Emails

- MailHog web UI: http://localhost:8025
- All emails sent by SprintHub will appear here
- No emails are actually delivered

### Other SMTP Providers

For other providers (SendGrid, Mailgun, AWS SES, etc.), use their SMTP credentials:

```bash
SMTP_HOST=your-provider-smtp-host
SMTP_PORT=587  # or 465 for SSL
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
EMAIL_FROM=verified-sender@yourdomain.com
EMAIL_FROM_NAME=SprintHub
```

---

## Stripe Billing (Optional)

SprintHub includes optional billing features powered by Stripe. If you don't need billing, you can skip this section.

### Prerequisites

- Stripe account
- SprintHub deployed with a public URL (Stripe webhooks require HTTPS)

### Step 1: Create Stripe Account

1. Go to [Stripe](https://stripe.com/)
2. Sign up for an account
3. Complete the onboarding process

### Step 2: Get API Keys

1. Go to [Stripe Dashboard](https://dashboard.stripe.com/)
2. Toggle between **Test mode** and **Live mode** (top right)
3. Go to **Developers** → **API keys**
4. Copy the **Secret key** (starts with `sk_live_` or `sk_test_`)

### Step 3: Configure Webhook

1. Go to **Developers** → **Webhooks**
2. Click **Add endpoint**
3. Endpoint URL: `https://sprinthub.salamsolusi.com/api/billing/webhook` (for production)
4. Select events to listen to:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
   - `invoice.payment_failed`
5. Click **Add endpoint**
6. Copy the **Signing secret** (starts with `whsec_`)

### Step 4: Create Products and Prices

1. Go to **Product catalog** → **Products**
2. Click **Add product**
3. Create your subscription plans:
   - **Free**: $0/month (if needed)
   - **Pro**: Set price (e.g., $10/month)
   - **Enterprise**: Set price (e.g., $50/month)
4. For each product, note the **Price ID** (starts with `price_`)

### Step 5: Configure SprintHub

Add to your `.env` file:

```bash
# Stripe Billing Configuration
STRIPE_SECRET_KEY=sk_live_your-stripe-secret-key
STRIPE_WEBHOOK_SECRET=whsec_your-webhook-signing-secret
```

**Important Notes:**
- Use `sk_test_` keys for development/testing
- Use `sk_live_` keys for production
- Webhook endpoint must be publicly accessible (Stripe can't reach localhost)
- For local testing, use [Stripe CLI](https://stripe.com/docs/stripe-cli) to forward webhooks

### Step 6: Test Webhooks Locally (Optional)

For local development, use Stripe CLI to forward webhooks:

```bash
# Install Stripe CLI
brew install stripe/stripe-cli/stripe

# Login to Stripe
stripe login

# Forward webhooks to local backend
stripe listen --forward-to localhost:8000/api/billing/webhook

# Copy the webhook signing secret from the output
# Add it to your backend/.env as STRIPE_WEBHOOK_SECRET
```

---

## Environment Variables Reference

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `JWT_SECRET` | Secret key for JWT token signing | `openssl rand -hex 32` |
| `DATABASE_URL` | PostgreSQL connection string | `postgres://sprinthub:sprinthub@localhost:5432/sprinthub?sslmode=disable` |

### Admin User (First Run)

| Variable | Default | Description |
|----------|---------|-------------|
| `ADMIN_EMAIL` | `widiardhana@gmail.com` | Email for the seeded admin user |
| `ADMIN_PASSWORD` | `Admin@1234` | Password for the seeded admin user |
| `SEED_DEMO` | `true` | Set to `true` to seed admin + demo data on first startup |

### Google SSO (OIDC)

| Variable | Description | Example |
|----------|-------------|---------|
| `OIDC_ISSUER_URL` | OIDC provider URL | `https://accounts.google.com` |
| `OIDC_CLIENT_ID` | OAuth client ID from provider | `xxxxx.apps.googleusercontent.com` |
| `OIDC_CLIENT_SECRET` | OAuth client secret from provider | `GOCSPX-xxxxx` |
| `APP_BASE_URL` | Public URL of SprintHub (used for redirect URIs) | `https://sprinthub.salamsolusi.com` |

### SMTP Email

| Variable | Default | Description |
|----------|---------|-------------|
| `SMTP_HOST` | — | SMTP server hostname |
| `SMTP_PORT` | `587` | SMTP server port (587 for TLS, 465 for SSL) |
| `SMTP_USER` | — | SMTP username |
| `SMTP_PASS` | — | SMTP password |
| `EMAIL_FROM` | `SMTP_USER` or `no-reply@localhost` | From email address |
| `EMAIL_FROM_NAME` | `SprintHub` | From display name |

### Stripe Billing (Optional)

| Variable | Description | Example |
|----------|-------------|---------|
| `STRIPE_SECRET_KEY` | Stripe secret API key | `sk_live_xxxxx` |
| `STRIPE_WEBHOOK_SECRET` | Webhook signing secret | `whsec_xxxxx` |

### Security & Rate Limiting

| Variable | Default | Description |
|----------|---------|-------------|
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated list of allowed CORS origins |
| `RATE_LIMIT` | `on` | Enable rate limiting on auth endpoints (`on`/`off`) |

### Cron Jobs (Optional)

| Variable | Description | Example |
|----------|-------------|---------|
| `WEBHOOK_CRON_SECRET` | Bearer token for `/api/cron/*` endpoints | `openssl rand -hex 32` |

---

## Environment-Specific Configuration

### Local Development

For local development, use `localhost` URLs and no real email/billing:

```bash
# Local Development .env
JWT_SECRET=dev-secret-key-change-me
DATABASE_URL=postgres://sprinthub:sprinthub@localhost:5432/sprinthub?sslmode=disable
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=Admin@1234
SEED_DEMO=true

# Google SSO (optional)
OIDC_ISSUER_URL=https://accounts.google.com
OIDC_CLIENT_ID=your-dev-client-id
OIDC_CLIENT_SECRET=your-dev-client-secret
APP_BASE_URL=http://localhost:8030

# Email (MailHog for testing)
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=noreply@localhost
EMAIL_FROM_NAME=SprintHub

# Security
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:8030
RATE_LIMIT=off
```

### Production

For production (`sprinthub.salamsolusi.com`):

```bash
# Production .env
JWT_SECRET=<generate-with-openssl-rand-hex-32>
DATABASE_URL=postgres://sprinthub:sprinthub@postgres:5432/sprinthub?sslmode=disable
ADMIN_EMAIL=admin@salamsolusi.com
ADMIN_PASSWORD=<strong-password>
SEED_DEMO=false

# Google SSO
OIDC_ISSUER_URL=https://accounts.google.com
OIDC_CLIENT_ID=your-prod-client-id
OIDC_CLIENT_SECRET=your-prod-client-secret
APP_BASE_URL=https://sprinthub.salamsolusi.com

# Email (Brevo)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your-brevo-email
SMTP_PASS=your-brevo-smtp-key
EMAIL_FROM=noreply@salamsolusi.com
EMAIL_FROM_NAME=SprintHub

# Stripe (optional)
STRIPE_SECRET_KEY=sk_live_xxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxx

# Security
ALLOWED_ORIGINS=https://sprinthub.salamsolusi.com
RATE_LIMIT=on

# Cron (optional)
WEBHOOK_CRON_SECRET=<generate-with-openssl-rand-hex-32>
```

---

## Generating Secure Secrets

Use `openssl` to generate secure random secrets:

```bash
# Generate JWT_SECRET
openssl rand -hex 32

# Generate WEBHOOK_CRON_SECRET
openssl rand -hex 32

# Generate ADMIN_PASSWORD
openssl rand -base64 16
```

---

## Troubleshooting External Services

### Google SSO Issues

**Problem:** Redirect URI mismatch
- **Solution:** Verify the redirect URI in Google Cloud Console matches exactly: `{APP_BASE_URL}/api/auth/oidc/callback`

**Problem:** "access_denied" error
- **Solution:** For External OAuth apps, publish the consent screen or add your account as a test user

**Problem:** User not created after login
- **Solution:** Check backend logs, verify database connection, ensure migrations have run

### Email Issues

**Problem:** Emails not sending
- **Solution:** Check `SMTP_HOST` is set, verify credentials, check backend logs for SMTP errors

**Problem:** Emails going to spam
- **Solution:** Configure SPF, DKIM, and DMARC records for your domain

**Problem:** Brevo "unauthorized sender"
- **Solution:** Verify the sender email in Brevo dashboard, ensure `EMAIL_FROM` matches a verified sender

### Stripe Issues

**Problem:** Webhook not received
- **Solution:** Verify webhook endpoint is publicly accessible, check signing secret, review Stripe webhook logs

**Problem:** Test payments failing
- **Solution:** Use Stripe test card numbers (4242 4242 4242 4242), ensure using `sk_test_` keys

**Problem:** Customer not created
- **Solution:** Check backend logs, verify `STRIPE_SECRET_KEY` is correct

---

## Support

For issues with external services:

- **Google SSO:** [Google Cloud Console Documentation](https://cloud.google.com/docs/authentication)
- **Brevo:** [Brevo SMTP Documentation](https://www.brevo.com/fr/documentations/transactional-mail/smtp/)
- **Stripe:** [Stripe Documentation](https://stripe.com/docs)

For SprintHub-specific issues, check the main `README.md` or backend logs:

```bash
docker compose logs backend | grep -i error
```
