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
    branding JSONB DEFAULT '{}',
    policies JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_companies_domain ON companies(domain);
CREATE INDEX IF NOT EXISTS idx_companies_code ON companies(company_code);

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
            role VARCHAR(50) NOT NULL CHECK (role IN (
                ''PLATFORM_ADMIN'', ''SUPER_ADMIN'', ''DIRECTOR'', ''PRIMARY_ADMIN'',
                ''MANAGER'', ''TEAM_LEAD'', ''INTERN''
            )),
            employee_id VARCHAR(50),
            intern_id VARCHAR(50),
            permissions JSONB DEFAULT '[]',
            department_id UUID,
            team_id UUID,
            is_active BOOLEAN DEFAULT true,
            must_change_password BOOLEAN DEFAULT false,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);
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
            assigned_at TIMESTAMPTZ DEFAULT NOW(),
            PRIMARY KEY (task_id, user_id)
        )', p_schema_name);

    EXECUTE format('CREATE INDEX IF NOT EXISTS %I_tasks_assignees_user_idx ON %I.tasks_assignees (user_id)', p_schema_name, p_schema_name);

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
            status VARCHAR(50) DEFAULT ''PENDING'' CHECK (status IN (''PENDING'', ''APPROVED'', ''REJECTED'')),
            reviewed_by UUID,
            decision_reason TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', p_schema_name);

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
