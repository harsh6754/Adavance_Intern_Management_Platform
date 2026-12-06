# Technology Overview

## Application Stack

| Area | Technology | Purpose |
|---|---|---|
| Web application | Next.js 14, React 18, TypeScript | App Router pages, client interactions, and typed UI. |
| Styling and UI | Tailwind CSS, Lucide React, SweetAlert2 | Utility styling, icons, and user notifications/dialogs. |
| Client data | TanStack React Query, Redux Toolkit | Server-state fetching/caching and shared client state. |
| Charts and maps | Chart.js, react-chartjs-2, `@svg-maps/india` | Analytics visualizations and India state map. |
| API server | Node.js, Express, TypeScript | REST endpoints and application business logic. |
| Authentication and validation | JSON Web Tokens, Joi, bcryptjs | Signed sessions, request validation, and password hashing. |
| Database | PostgreSQL 16, `pg` | Platform records and company data isolated by schema. |
| Live services | Socket.IO | Live session and analytics update events where enabled. |
| Email | Nodemailer | Transactional email through Gmail or SMTP. |
| Local infrastructure | Docker Compose | PostgreSQL, Redis, backend, and frontend services. |
| Edge deployment support | OpenNext and Cloudflare Wrangler | Build, preview, and deploy the frontend to Cloudflare. |

Exact dependency ranges are maintained in `frontend/package.json` and `backend/package.json`.

## Architecture Basics

- The browser uses the Next.js frontend; the frontend calls the Express API over HTTP and uses Socket.IO for supported live updates.
- The backend validates requests, authenticates users, applies role/permission checks, resolves the company tenant, performs database operations, and sends business-event emails.
- The PostgreSQL `public` schema contains shared platform data. Each company has its own tenant schema for its operational records, limiting cross-company data access.
- Platform routes operate on platform-wide records. Tenant routes must resolve and use the authenticated company's schema.
- Authentication uses JWTs. Authorization is enforced by backend middleware and route logic; hiding a frontend control is not an authorization boundary.
- Redis is included in the local Compose stack for services that use it. PostgreSQL is the system of record.

## Repository Layout

- `frontend/src/app`: public pages and company-domain application routes.
- `frontend/src/components`: shared dashboard, analytics, feedback, and status UI.
- `frontend/src/lib`: API client, authentication context, and permission helpers.
- `backend/src/routes`: API endpoints grouped by feature.
- `backend/src/middleware`: authentication, RBAC, and ABAC checks.
- `backend/src/services`: shared business services such as audit and login analytics.
- `backend/src/utils`: tenant, hierarchy, password, and email helpers.
- `backend/init.sql`: platform and initial database schema setup.
- `backend/scripts`: database initialization, tenant migration, and seed/import tasks.

## Local Development

Prerequisites: Node.js compatible with the project, npm, and Docker with the Compose plugin. Start the database and Redis services:

```sh
docker compose up -d postgres redis
```

Configure the backend by copying `backend/.env.example` to `backend/.env` and setting the database connection and required secrets for the local environment. Initialize the database, then start the API:

```sh
cd backend
npm install
npm run db:init
npm run dev
```

The API listens on `http://localhost:4000` by default. For a frontend running outside Docker, configure `NEXT_PUBLIC_API_URL=http://localhost:4000/api` in `frontend/.env.local`, then start it:

```sh
cd frontend
npm install
npm run dev
```

The web application listens on `http://localhost:3000` by default. For changes to tenant schema setup, run `npm run db:migrate-tenants` from `backend` against an initialized database.

To run the whole stack with Compose, use `docker compose up --build`. Compose configuration reads variables from a project-root `.env`; the local Node backend reads `backend/.env`.

## Configuration Notes

- `DATABASE_URL`: PostgreSQL connection string used by the backend.
- `JWT_SECRET` and `JWT_EXPIRES_IN`: token signing secret and expiry.
- `REDIS_URL` and `REDIS_ENABLED`: optional Redis connection and feature switch.
- `CORS_ORIGIN`: comma-separated allowed frontend origins.
- `TRUST_PROXY_HOPS`: exact trusted proxy hop count; leave unset/zero when no trusted proxy is present.
- `GEOIP_API_URL`: optional HTTPS GeoIP endpoint with `{ip}` placeholder. A lookup sends the public client IP to this provider. Local/private addresses cannot be geolocated, and earlier login records are not automatically updated.
- `GEOIP_API_TOKEN`: optional bearer token for the configured GeoIP provider.
- Email settings: `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASSWORD`, `EMAIL_FROM`, or SMTP settings such as `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_SECURE`.
- `ADMIN_EMAIL_ADDRESS`, `ADMIN_PORTAL_URL`, and `APP_NAME`: administrative notifications and email template configuration.
- `CAPTCHA_SECRET`: optional secret used to hash short-lived CAPTCHA answers. Set a long, random value in production; `JWT_SECRET` is used when this is unset.
- Never commit populated environment files, database credentials, email passwords, or signing secrets.

## Login Security Controls

- Platform administrators can set first-login password changes and CAPTCHA globally, override either setting per company, and grant company administrators permission to manage each setting for their own company.
- Newly generated employee and intern credentials are marked for a password change. When enabled for that company, the API restricts the session to changing the temporary password until the user completes the update.
- CAPTCHA challenges are generated and validated by the backend. Answers expire after five minutes, are limited to five attempts, are tied to the requesting IP, and are consumed after successful verification. Login requires a valid challenge only when CAPTCHA is enabled for the account's company.

## Build and Operational Commands

Run from the indicated package directory:

| Directory | Command | Purpose |
|---|---|---|
| `backend` | `npm run build` | Compile backend TypeScript. |
| `backend` | `npm run lint` | Lint backend TypeScript source. |
| `backend` | `npm run db:init` | Initialize database structures. |
| `backend` | `npm run db:migrate-tenants` | Apply tenant schema updates to existing companies. |
| `frontend` | `npm run build` | Build the Next.js application. |
| `frontend` | `npm run lint` | Run the configured Next.js lint command. |
| repository root | `docker compose config --quiet` | Validate Compose configuration. |

## Security and Data Handling

- Passwords are hashed with bcryptjs; authentication tokens are signed JWTs.
- Backend routes enforce authentication, tenant boundaries, and role/permission requirements.
- Company operational data is separated by PostgreSQL schema, while platform-wide records remain in `public`.
- Audit events record supported administrative actions.
- GeoIP is approximate, optional, and third-party: only public IPs are eligible, and configuring a provider transmits those IPs to it. Browser GPS is not used.
- Keep secrets in environment configuration and use HTTPS for deployed API and provider traffic.