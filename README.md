# Advanced Intern Employee Dashboard

Multi-tenant enterprise platform for intern management with **PostgreSQL schema-per-tenant isolation**, company-first registration, RBAC hierarchy, and branded company portals.

## Architecture

```
Frontend (Next.js + Tailwind + React Query)
        ↓
Backend API (Express + TypeScript)
        ↓
PostgreSQL (master companies table + tenant schemas)
```

Each company gets:
- Isolated PostgreSQL schema (`tenant_{companycode}`)
- Custom portal URL (`localhost:3000/{domain}`)
- Company-scoped JWT tokens
- Auto-generated intern IDs (`COMPANYCODE-INT-000001`)

## Quick Start

### 1. Start PostgreSQL

```bash
docker compose up -d
```

### 2. Backend

```bash
cd backend
cp .env.example .env
npm install
# initialize DB (when Postgres is available)
npm run db:init

# start backend in dev mode
npm run dev
```

API runs at `http://localhost:4000`

If you have existing tenants and changed tenant schema (added new tables), run:

```bash
cd backend
npm run db:migrate-tenants
```

### 3. Frontend

```bash
cd frontend
echo "NEXT_PUBLIC_API_URL=http://localhost:4000/api" > .env.local
npm install
npm run dev
```

App runs at `http://localhost:3000`

## Workflow

1. **Register Company** → `/register`
2. **Complete Setup** → departments, branding, portal activation
3. **Login** → select company, enter credentials
4. **Create Employees** → Directors, Managers, Team Leads
5. **Create Interns** → auto-generates `COMPANY-INT-000001` credentials
6. **Daily Operations** → tasks, attendance, analytics, certificates

## RBAC Hierarchy

| Level | Role | Key Permissions |
|-------|------|-----------------|
| 6 | Super Admin | Full company control, branding, security |
| 5 | Director | Departments, reports, certificate approval |
| 4 | Primary Admin | Team creation and assignments |
| 3 | Manager | Task assignment, analytics |
| 2 | Team Lead | Intern creation, attendance approval |
| 1 | Intern | Tasks, attendance, certificates |

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/company/register` | Register new company |
| POST | `/api/company/:domain/setup` | Activate portal |
| POST | `/api/auth/login` | Company-scoped login |
| GET | `/api/auth/companies` | List active companies |
| GET/POST | `/api/:domain/departments` | Department CRUD |
| GET/POST | `/api/:domain/teams` | Team management |
| GET/POST | `/api/:domain/users` | Employee management |
| GET/POST | `/api/:domain/interns` | Intern creation + credentials |
| GET/POST | `/api/:domain/tasks` | Task management |
| GET/POST | `/api/:domain/attendance` | Check-in/out, leave |
| GET | `/api/:domain/analytics/dashboard` | Dashboard metrics |
| GET/POST | `/api/:domain/certificates` | Certificate workflow |

## Tech Stack

- **Frontend:** Next.js 14, React, Tailwind CSS, React Query, Chart.js
- **Backend:** Node.js, Express, TypeScript, JWT, Joi
- **Database:** PostgreSQL 16 (schema-per-tenant)
- **Infrastructure:** Docker Compose

## Security

- JWT authentication with company-scoped tokens
- RBAC middleware on all tenant routes
- Schema-level tenant isolation
- bcrypt password hashing
- Audit logging per tenant
"# Adavance_Intern_Management_Platform" 
