-- Active: 1748669856569@@localhost@5432@postgres@public
-- Master schema: platform-level company registry
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS companies (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    domain VARCHAR(100) NOT NULL UNIQUE,
    company_code VARCHAR(50) NOT NULL UNIQUE,
    schema_name VARCHAR(63) NOT NULL UNIQUE,
    company_type VARCHAR(100),
    email VARCHAR(255) NOT NULL,
    logo_url TEXT,
    status VARCHAR(50) DEFAULT 'PENDING',
    hr_name VARCHAR(255),
    hr_email VARCHAR(255),
    hr_phone VARCHAR(50),
    registration_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    branding JSONB DEFAULT '{}',
    policies JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_companies_domain ON companies(domain);
CREATE INDEX IF NOT EXISTS idx_companies_code ON companies(company_code);

CREATE TABLE IF NOT EXISTS public.maintenance_schedules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    maintenance_type VARCHAR(20) NOT NULL CHECK (maintenance_type IN ('SCHEDULED', 'EMERGENCY')),
    target_modules JSONB NOT NULL DEFAULT '["intern","employee","company_admin","platform_admin"]'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CANCELLED')),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS maintenance_schedules_window_idx
    ON public.maintenance_schedules (starts_at, ends_at) WHERE status <> 'CANCELLED';

CREATE TABLE IF NOT EXISTS public.maintenance_audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    maintenance_id UUID,
    actor_id UUID NOT NULL,
    action VARCHAR(30) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS maintenance_audit_logs_created_idx
    ON public.maintenance_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.feedback_forms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    title VARCHAR(180) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    questions JSONB NOT NULL,
    created_by UUID NOT NULL,
    created_by_role VARCHAR(40) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS feedback_forms_company_created_idx
    ON public.feedback_forms (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.feedback_assignments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    form_id UUID NOT NULL REFERENCES public.feedback_forms(id) ON DELETE CASCADE,
    company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    response JSONB,
    submitted_at TIMESTAMPTZ,
    UNIQUE(form_id, user_id)
);
CREATE INDEX IF NOT EXISTS feedback_assignments_user_pending_idx
    ON public.feedback_assignments (user_id, company_id, submitted_at);
CREATE INDEX IF NOT EXISTS feedback_assignments_form_idx
    ON public.feedback_assignments (form_id, submitted_at);

CREATE TABLE IF NOT EXISTS public.feedback_audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    form_id UUID,
    company_id UUID,
    actor_id UUID NOT NULL,
    action VARCHAR(30) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS feedback_audit_logs_company_created_idx
    ON public.feedback_audit_logs (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.login_activity (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL,
    user_name VARCHAR(201) NOT NULL DEFAULT 'Unknown user',
    user_email VARCHAR(255),
    company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    user_role VARCHAR(50) NOT NULL,
    application_module VARCHAR(30) NOT NULL,
    login_datetime TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_address INET,
    country VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    state VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    district VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    city VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    device_type VARCHAR(30) NOT NULL DEFAULT 'Unknown',
    browser VARCHAR(60) NOT NULL DEFAULT 'Unknown',
    operating_system VARCHAR(60) NOT NULL DEFAULT 'Unknown',
    session_id UUID NOT NULL UNIQUE,
    login_status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS login_activity_user_time_idx ON public.login_activity (user_id, login_datetime DESC);
CREATE INDEX IF NOT EXISTS login_activity_company_time_idx ON public.login_activity (company_id, login_datetime DESC);
CREATE INDEX IF NOT EXISTS login_activity_geo_idx ON public.login_activity (state, district, city);
CREATE INDEX IF NOT EXISTS login_activity_module_role_idx ON public.login_activity (application_module, user_role, login_datetime DESC);

CREATE TABLE IF NOT EXISTS public.user_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL UNIQUE,
    user_id UUID NOT NULL,
    company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    user_role VARCHAR(50) NOT NULL,
    application_module VARCHAR(30) NOT NULL,
    login_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_activity_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    logout_time TIMESTAMPTZ,
    session_status VARCHAR(20) NOT NULL DEFAULT 'ONLINE',
    ip_address INET,
    country VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    state VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    district VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    city VARCHAR(120) NOT NULL DEFAULT 'Unknown',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    device_type VARCHAR(30) NOT NULL DEFAULT 'Unknown',
    browser VARCHAR(60) NOT NULL DEFAULT 'Unknown',
    operating_system VARCHAR(60) NOT NULL DEFAULT 'Unknown'
);
CREATE INDEX IF NOT EXISTS user_sessions_online_idx ON public.user_sessions (last_activity_time DESC) WHERE session_status = 'ONLINE';
CREATE INDEX IF NOT EXISTS user_sessions_company_idx ON public.user_sessions (company_id, login_time DESC);

CREATE TABLE IF NOT EXISTS platform_roles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(50) NOT NULL UNIQUE,
    description TEXT,
    permissions JSONB NOT NULL DEFAULT '[]',
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO platform_roles (name, description, is_default) VALUES
    ('CEO', 'Chief Executive Officer', false), ('CTO', 'Chief Technology Officer', false),
    ('CXO', 'Chief Experience Officer', false), ('EVP', 'Executive Vice President', false),
    ('SVP', 'Senior Vice President', false), ('VP', 'Vice President', true),
    ('SENIOR_DIRECTOR', 'Senior Director', false), ('DIRECTOR', 'Director', false),
    ('SENIOR_MANAGER', 'Senior Manager', false),
    ('PRIMARY_ADMIN', 'Company administrator', false), ('MANAGER', 'Manager', false),
    ('TEAM_LEAD', 'Team lead', false), ('SENIOR_ENGINEER', 'Senior Engineer', false),
    ('SENIOR_EMPLOYEE', 'Senior Employee', false), ('ENGINEER', 'Engineer', false),
    ('EMPLOYEE', 'Employee', false), ('INTERN', 'Intern', false)
ON CONFLICT (name) DO NOTHING;

-- Company registration location lookups
CREATE TABLE IF NOT EXISTS countries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL UNIQUE,
    code VARCHAR(3) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE countries ADD COLUMN IF NOT EXISTS code VARCHAR(3);
CREATE UNIQUE INDEX IF NOT EXISTS idx_countries_code ON countries(code) WHERE code IS NOT NULL;

CREATE TABLE IF NOT EXISTS states (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    country_id UUID NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(country_id, name)
);

CREATE TABLE IF NOT EXISTS cities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    state_id UUID NOT NULL REFERENCES states(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(state_id, name)
);

CREATE TABLE IF NOT EXISTS postal_codes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    city_id UUID NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(city_id, code)
);

CREATE INDEX IF NOT EXISTS idx_states_country_id ON states(country_id);
CREATE INDEX IF NOT EXISTS idx_cities_state_id ON cities(state_id);
CREATE INDEX IF NOT EXISTS idx_postal_codes_city_id ON postal_codes(city_id);

INSERT INTO countries (name, code) VALUES ('India', 'IN') ON CONFLICT (name) DO NOTHING;
INSERT INTO states (country_id, name)
SELECT id, 'Haryana' FROM countries WHERE name = 'India'
ON CONFLICT (country_id, name) DO NOTHING;
INSERT INTO cities (state_id, name)
SELECT id, 'Gurugram' FROM states WHERE name = 'Haryana'
ON CONFLICT (state_id, name) DO NOTHING;
INSERT INTO postal_codes (city_id, code)
SELECT id, '122001' FROM cities WHERE name = 'Gurugram'
ON CONFLICT (city_id, code) DO NOTHING;

CREATE TABLE IF NOT EXISTS company_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    document_type VARCHAR(100) NOT NULL,
    document_name VARCHAR(255) NOT NULL,
    is_required BOOLEAN DEFAULT true,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    current_version INTEGER NOT NULL DEFAULT 0,
    latest_file_name VARCHAR(255),
    latest_file_url TEXT,
    latest_mime_type VARCHAR(255),
    submitted_by VARCHAR(255),
    submitted_at TIMESTAMPTZ,
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(company_id, document_type)
);

CREATE TABLE IF NOT EXISTS company_document_versions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_document_id UUID NOT NULL REFERENCES company_documents(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    file_name VARCHAR(255),
    file_url TEXT NOT NULL,
    mime_type VARCHAR(255),
    submitted_by VARCHAR(255),
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    review_status VARCHAR(30) DEFAULT 'PENDING',
    review_notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(company_document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_company_documents_company_id ON company_documents(company_id);
CREATE INDEX IF NOT EXISTS idx_company_document_versions_document_id ON company_document_versions(company_document_id);

CREATE TABLE IF NOT EXISTS landing_page_content (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    section_key VARCHAR(100) NOT NULL UNIQUE,
    section_name VARCHAR(255),
    content_value JSONB NOT NULL DEFAULT '{}',
    status VARCHAR(30) DEFAULT 'DRAFT',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS landing_page_features (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(255) NOT NULL,
    description TEXT,
    image_url TEXT,
    icon_name VARCHAR(100),
    order_index INTEGER DEFAULT 0,
    status VARCHAR(30) DEFAULT 'DRAFT',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS landing_page_media (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    alt_text VARCHAR(255),
    file_url TEXT NOT NULL,
    mime_type VARCHAR(100),
    section_key VARCHAR(100),
    status VARCHAR(30) DEFAULT 'PUBLISHED',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Company types lookup table
CREATE TABLE IF NOT EXISTS company_types (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(100) NOT NULL UNIQUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO company_types (name) VALUES
    ('Enterprise'), ('Startup'), ('University'), ('Government')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) DEFAULT 'INFO',
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Function to create tenant schema and all tables
CREATE OR REPLACE FUNCTION create_tenant_schema(p_schema_name TEXT, p_company_code TEXT)
RETURNS VOID AS $$
BEGIN
    EXECUTE format('CREATE SCHEMA IF NOT EXISTS %I', p_schema_name);

    -- Users with RBAC roles
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.users (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            email VARCHAR(255) UNIQUE,
            password_hash VARCHAR(255) NOT NULL,
            first_name VARCHAR(100) NOT NULL,
            last_name VARCHAR(100) NOT NULL,
            role VARCHAR(50) NOT NULL,
            employee_id VARCHAR(50),
            intern_id VARCHAR(50),
            permissions JSONB DEFAULT '[]',
            department_id UUID,
            team_id UUID,
            reports_to_user_id UUID,
            is_active BOOLEAN DEFAULT true,
            must_change_password BOOLEAN DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.roles (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            name VARCHAR(50) NOT NULL UNIQUE,
            description TEXT,
            permissions JSONB NOT NULL DEFAULT ''[]'',
            is_system BOOLEAN NOT NULL DEFAULT false,
            is_global BOOLEAN NOT NULL DEFAULT false,
            is_default BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);
    EXECUTE format('INSERT INTO %I.roles (name, description, is_system) VALUES
        (''CEO'', ''Chief Executive Officer'', true), (''CTO'', ''Chief Technology Officer'', true),
        (''CXO'', ''Chief Executive Officer'', true), (''EVP'', ''Executive Vice President'', true),
        (''SVP'', ''Senior Vice President'', true), (''VP'', ''Vice President'', true),
        (''SENIOR_DIRECTOR'', ''Senior Director'', true), (''DIRECTOR'', ''Director'', true),
        (''SENIOR_MANAGER'', ''Senior Manager'', true),
        (''PRIMARY_ADMIN'', ''Company administrator'', true), (''MANAGER'', ''Manager'', true),
        (''TEAM_LEAD'', ''Team lead'', true), (''SENIOR_ENGINEER'', ''Senior Engineer'', true),
        (''SENIOR_EMPLOYEE'', ''Senior Employee'', true), (''ENGINEER'', ''Engineer'', true),
        (''EMPLOYEE'', ''Employee'', true), (''INTERN'', ''Intern'', true)
        ON CONFLICT (name) DO NOTHING', p_schema_name);
    EXECUTE format('ALTER TABLE IF EXISTS %I.users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT ''[]''', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.departments (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            name VARCHAR(255) NOT NULL,
            description TEXT,
            head_user_id UUID,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.teams (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            name VARCHAR(255) NOT NULL,
            department_id UUID NOT NULL,
            lead_user_id UUID,
            description TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.interns (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            intern_id VARCHAR(50) NOT NULL UNIQUE,
            user_id UUID NOT NULL,
            team_id UUID,
            department_id UUID,
            internship_cycle VARCHAR(100),
            start_date DATE,
            end_date DATE,
            status VARCHAR(50) DEFAULT ''ACTIVE'',
            skills JSONB DEFAULT ''[]'',
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.intern_id_sequence (
            id SERIAL PRIMARY KEY,
            last_number INTEGER DEFAULT 0
        )', p_schema_name);

    EXECUTE format('INSERT INTO %I.intern_id_sequence (last_number) VALUES (0) ON CONFLICT DO NOTHING', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.tasks (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            title VARCHAR(255) NOT NULL,
            description TEXT,
            instructions TEXT,
            assigned_to UUID,
            assigned_by UUID,
            team_id UUID,
            status VARCHAR(50) DEFAULT ''PENDING'' CHECK (status IN (''PENDING'', ''IN_PROGRESS'', ''SUBMITTED'', ''COMPLETED'', ''OVERDUE'')),
            priority VARCHAR(20) DEFAULT ''MEDIUM'',
            start_date TIMESTAMPTZ,
            due_date TIMESTAMPTZ,
            submission_url TEXT,
            submission_notes TEXT,
            submitted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('ALTER TABLE IF EXISTS %I.tasks ADD COLUMN IF NOT EXISTS instructions TEXT', p_schema_name);
    EXECUTE format('ALTER TABLE IF EXISTS %I.tasks ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.tasks_assignees (
            task_id UUID NOT NULL,
            user_id UUID NOT NULL,
            assigned_by UUID,
            assigned_at TIMESTAMPTZ DEFAULT NOW(),
            started_at TIMESTAMPTZ,
            submitted_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ,
            status VARCHAR(50) DEFAULT ''ASSIGNED'' CHECK (status IN (''ASSIGNED'', ''NOT_STARTED'', ''IN_PROGRESS'', ''SUBMITTED'', ''UNDER_REVIEW'', ''COMPLETED'', ''CHANGES_REQUIRED'', ''RESUBMITTED'', ''CANCELLED'')),
            completion_status VARCHAR(30) DEFAULT ''NOT_COMPLETED'' CHECK (completion_status IN (''ON_TIME'', ''LATE'', ''NOT_COMPLETED'')),
            review_status VARCHAR(30) DEFAULT ''PENDING'' CHECK (review_status IN (''PENDING'', ''APPROVED'', ''REJECTED'', ''CHANGES_REQUIRED'')),
            submission_notes TEXT,
            review_feedback TEXT,
            reviewed_by UUID,
            reviewed_at TIMESTAMPTZ,
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (task_id, user_id)
        )', p_schema_name);

    EXECUTE format('CREATE INDEX IF NOT EXISTS %I_tasks_assignees_user_idx ON %I.tasks_assignees (user_id)', p_schema_name, p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.task_submissions (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            task_id UUID NOT NULL,
            user_id UUID NOT NULL,
            task_assignment_key VARCHAR(100),
            status VARCHAR(30) DEFAULT ''SUBMITTED'' CHECK (status IN (''SUBMITTED'', ''UNDER_REVIEW'', ''APPROVED'', ''REJECTED'', ''CHANGES_REQUIRED'')),
            comments TEXT,
            reviewed_by UUID,
            reviewed_at TIMESTAMPTZ,
            feedback TEXT,
            completion_status VARCHAR(30) DEFAULT ''NOT_COMPLETED'' CHECK (completion_status IN (''ON_TIME'', ''LATE'', ''NOT_COMPLETED'')),
            submitted_at TIMESTAMPTZ DEFAULT NOW(),
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('CREATE INDEX IF NOT EXISTS %I_task_submissions_task_user_idx ON %I.task_submissions (task_id, user_id)', p_schema_name, p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.submission_attachments (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            submission_id UUID NOT NULL,
            user_id UUID NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(255) NOT NULL,
            file_size_bytes INTEGER NOT NULL,
            file_type VARCHAR(20) DEFAULT ''DOCUMENT'' CHECK (file_type IN (''DOCUMENT'', ''VIDEO'')),
            file_data BYTEA NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.task_attachments (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            task_id UUID NOT NULL,
            attachment_type VARCHAR(20) NOT NULL CHECK (attachment_type IN (''DOCUMENT'', ''VIDEO'')),
            file_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(255) NOT NULL,
            file_size_bytes INTEGER NOT NULL,
            uploaded_by UUID NOT NULL,
            file_data BYTEA NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('CREATE INDEX IF NOT EXISTS %I_task_attachments_task_idx ON %I.task_attachments (task_id)', p_schema_name, p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.attendance (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL,
            date DATE NOT NULL,
            check_in TIMESTAMPTZ,
            check_out TIMESTAMPTZ,
            status VARCHAR(50) DEFAULT ''PRESENT'',
            notes TEXT,
            approved_by UUID,
            timeline_events JSONB DEFAULT ''[]''::jsonb,
            break_duration_minutes INTEGER DEFAULT 0,
            total_working_minutes INTEGER DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(user_id, date)
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.leave_requests (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL,
            leave_type VARCHAR(50),
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            reason TEXT,
            comments TEXT,
            attachment_url TEXT,
            total_days NUMERIC(6,2) DEFAULT 0,
            status VARCHAR(50) DEFAULT ''PENDING'' CHECK (status IN (''PENDING'', ''APPROVED'', ''REJECTED'', ''CANCELLED'')),
            reviewed_by UUID,
            decision_reason TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.leave_types (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            code VARCHAR(50) NOT NULL UNIQUE,
            name VARCHAR(100) NOT NULL,
            description TEXT,
            default_allocation_days NUMERIC(6,2) DEFAULT 0,
            is_enabled BOOLEAN DEFAULT true,
            requires_attachment BOOLEAN DEFAULT false,
            allow_half_day BOOLEAN DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.leave_balances (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL,
            leave_type_id UUID NOT NULL,
            allocated_days NUMERIC(6,2) DEFAULT 0,
            approved_days NUMERIC(6,2) DEFAULT 0,
            pending_days NUMERIC(6,2) DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(user_id, leave_type_id)
        )', p_schema_name);

    EXECUTE format('
        INSERT INTO %I.leave_types (code, name, description, default_allocation_days, is_enabled)
        VALUES
            (''SICK'', ''Sick Leave'', ''Medical or illness-related leave'', 10, true),
            (''CASUAL'', ''Casual Leave'', ''Personal or casual leave'', 5, true),
            (''WFH'', ''Work From Home'', ''Remote work day allowance'', 10, true),
            (''FLEXI'', ''Flexi Leave'', ''Flexible company-defined leave'', 5, true),
            (''PAID'', ''Paid Leave'', ''Approved paid leave'', 12, true)
        ON CONFLICT (code) DO NOTHING', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.notifications (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL,
            title VARCHAR(255) NOT NULL,
            message TEXT,
            type VARCHAR(50) DEFAULT ''INFO'',
            is_read BOOLEAN DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.certificates (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            intern_id UUID NOT NULL,
            title VARCHAR(255) NOT NULL,
            description TEXT,
            status VARCHAR(50) DEFAULT ''PENDING'' CHECK (status IN (''PENDING'', ''APPROVED'', ''ISSUED'')),
            issued_at TIMESTAMPTZ,
            approved_by UUID,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.certificate_templates (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            name VARCHAR(255) NOT NULL,
            title VARCHAR(255) NOT NULL,
            body TEXT NOT NULL,
            footer TEXT,
            is_default BOOLEAN DEFAULT false,
            created_by UUID,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.online_sessions (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            title VARCHAR(255) NOT NULL,
            description TEXT,
            start_time TIMESTAMPTZ NOT NULL,
            duration_minutes INTEGER NOT NULL,
            host_user_id UUID NOT NULL,
            meeting_url TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.online_session_participants (
            session_id UUID NOT NULL,
            user_id UUID NOT NULL,
            invited_at TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (session_id, user_id)
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.audit_logs (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID,
            action VARCHAR(100) NOT NULL,
            entity_type VARCHAR(100),
            entity_id UUID,
            details JSONB,
            ip_address VARCHAR(45),
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I.feedback (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            intern_id UUID NOT NULL,
            given_by UUID NOT NULL,
            rating INTEGER CHECK (rating BETWEEN 1 AND 5),
            comments TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);
END;
$$ LANGUAGE plpgsql;
