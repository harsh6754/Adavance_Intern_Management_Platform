# Advanced Intern Employee Dashboard

## Complete Application Feature Guide

Advanced Intern Employee Dashboard is a multi-company workforce and internship management platform. It gives each company a private branded portal where administrators manage employees, interns, teams, tasks, attendance, leave, certificates, online sessions, reports, and permissions.

The platform has two operating levels:

- Platform Administration: global oversight of all companies, global defaults, approvals, content, notifications, and platform settings.
- Company Portal: private company workspace for company administrators, employees, managers, team leads, and interns.

---

## 1. Platform Structure

Each registered company receives:

- A separate company portal.
- A unique portal domain or company URL.
- A unique company code.
- A private company workspace.
- Company branding and logo support.
- Company-specific departments, teams, employees, interns, tasks, attendance, leave, certificates, and notifications.
- Company-specific roles and permissions.
- Isolation from all other company data.

Company users can access only their own company portal. A role or record created by one company is not available to other companies unless it is published as a platform-wide default role.

---

## 2. Company Registration

A company can start registration by submitting its organization information.

### Registration information

- Company name.
- Company domain or portal name.
- Company code.
- Company type and industry.
- Employee-count range and year established.
- Business description (at least 30 characters).
- Legal company name and registration number.
- Company email address.
- Primary contact phone number.
- Registered address and location information.
- Password and administrator credentials.
- Required business documents.

The registration review panel shows the submitted business profile, contact details, and registered address to Platform Administration.

### Registration documents

The company can submit documents such as:

- Business registration certificate.
- GST certificate.
- PAN card.
- Bank account proof.
- Authorized signatory identification.

### Registration status

A company registration can be:

- Pending: waiting for platform review.
- Approved or active: company portal can be used.
- Rejected: registration was not approved.
- Suspended: temporarily blocked by Platform Administration.
- Deactivated: access disabled by Platform Administration.

The company registration email receives status-related notifications, including approval, rejection, activation, deactivation, and deletion-related notices where applicable.

---

## 3. Company Setup

After registration approval, the Company Administrator completes the organization setup.

Setup can include:

- Confirming company information.
- Creating initial departments.
- Creating initial teams.
- Configuring company branding.
- Uploading or selecting a company logo.
- Setting company portal preferences.
- Preparing the company workspace for employees and interns.

The setup process prepares the company portal before regular operations begin.

---

## 4. Login and Authentication

Users log in through the company portal using one of the supported identifiers:

- Email address.
- Employee ID.
- Intern ID.

The login experience includes:

- Company selection or company portal identification.
- Password verification.
- Temporary password support for newly created accounts.
- Forced password change when required.
- Company status validation.
- User account status validation.
- Permission loading for the logged-in user.
- Company-specific navigation loading.

### Login restrictions

A user cannot log in when:

- The credentials are invalid.
- The company is pending, rejected, suspended, or deactivated.
- The user account has been deactivated.
- The account does not belong to the selected company.

When a company is deactivated, users receive a clear message explaining that the company account is unavailable and that they should contact the Platform Administrator.

### Immediate company deactivation behavior

When Platform Administration deactivates a company:

- Company employees are made inactive.
- Company interns are made inactive.
- Existing sessions are rejected during account validation.
- Users are forced out when their next authentication check occurs.
- Users cannot log in again until the company is activated.

When the company is activated again, tenant users can be reactivated so authorized employees, interns, and company administrators can log in again.

---

## 5. Platform Administration

Platform Administration manages the complete multi-company environment.

### Platform dashboard

The Platform Dashboard provides an overview of:

- Total companies.
- Active companies.
- Pending companies.
- Suspended companies.
- Rejected companies.
- Total employees.
- Total interns.
- Total users.
- New companies this month.
- New companies this year.
- Company registration trends.
- Company status distribution.
- Top companies by employees.
- Top companies by interns.
- Recent company activity.
- Pending approval queue.

### Company management

Platform Administration can:

- View all registered companies.
- Open company details.
- Review company information.
- Review company registration status.
- Review submitted documents.
- Approve company registration.
- Reject company registration.
- Activate a company.
- Suspend a company.
- Deactivate a company.
- Delete a company when permitted by the business process.
- Add review notes and descriptions for status decisions.
- Trigger company status email notifications.

### Document review

Platform Administration can review uploaded company documents individually.

For each document, the administrator can:

- View document details.
- Check document status.
- Approve a document.
- Reject a document.
- Add a review description or reason.
- Track the reviewer and review time.
- View document versions when available.

The company registration email receives an email when a document is approved or rejected.

### Platform employees and interns

Platform Administration can view organization-wide employee and intern information, including:

- Employees across companies.
- Interns across companies.
- Company distribution.
- Active and inactive counts.
- Role distribution.
- Internship status distribution.
- Company-level workforce metrics.

These views are for platform oversight and do not give one company access to another company's private workspace.

---

## 6. Platform Administration and Global Roles

Platform Administration includes a dedicated Administration area for role governance.

### Global default roles

Platform Administration can:

- Create a global role.
- Edit a global role.
- Delete a global role when it is not assigned to users.
- Mark a role as the default role.
- Define the role description.
- Define the permissions associated with the role.
- Publish the role to all companies.

A global role created by Platform Administration is synchronized to every company. It appears in employee role selection for all companies.

### Global role rules

- Global roles are stored in the platform role registry.
- Global roles are copied into each company workspace.
- Company administrators can assign global roles to their employees.
- Company administrators cannot edit global roles.
- Company administrators cannot delete global roles.
- Platform Administration controls the global role definition.
- Updating a global role updates the corresponding global role in company workspaces.
- A global role cannot be deleted while employees are still assigned to it.

### Company-created roles

Company Administration can create roles for its own company.

Company-created role behavior:

- The role is stored in that company's workspace.
- The role appears only for that company.
- Other companies cannot see or use the role.
- Platform Administration can see the role for oversight and auditing.
- Platform Administration cannot edit the role.
- Platform Administration cannot delete the role.
- The owning Company Administrator can edit the role.
- The owning Company Administrator can delete the role when no users are assigned to it.

This provides a clear separation between global platform defaults and company-specific roles.

---

## 7. Company Portal Navigation

The company portal provides navigation based on the logged-in user's role and permissions.

Typical company navigation includes:

- Dashboard.
- Interns.
- Tasks.
- Attendance.
- Analytics.
- Certificates.
- Employees.
- Departments and Teams.
- Administration.
- Online Sessions.
- Notifications.
- My Profile.
- Settings when permitted.

The navigation is permission-aware. A user sees only the sections they are allowed to access. A role threshold alone does not grant access to a feature when the feature requires a specific permission.

The left navigation panel is vertically scrollable, while its scrollbar is visually hidden. The company header and Logout area remain available while browsing the menu.

---

## 8. Company Administration

Company Administration is the control center for company-level access management.

It contains components for:

- Roles.
- Permissions.
- Modules.
- Access Management.

### Role component

Company administrators can:

- View global platform roles.
- View company-owned roles.
- Create a company-owned role.
- Edit a company-owned role.
- Delete a company-owned role.
- See whether a role is global or company-owned.
- Assign roles to employees.
- Keep global platform roles locked.

### Permission component

Permissions are grouped by application area and feature.

Supported permission sections include:

- Dashboard.
- Employee Management.
- Intern Management.
- Task Management.
- Leave Management.
- Attendance.
- Departments and Teams.
- Reports and Certificates.
- Online Sessions.
- Account Status Management.

Company administrators can select individual feature permissions or select all permissions in a section.

### Access component

The Access Management component provides a summary of:

- Selected employee.
- Assigned role.
- Assigned permissions.
- Enabled application sections.
- Access profile status.

Only authorized company administrators can change another employee's role or permissions.

---

## 9. Employee Management

Company administrators and authorized users can manage employee profiles.

### Employee profile creation

An employee profile can contain:

- First name.
- Last name.
- Email address.
- Employee ID.
- Role.
- Department.
- Team.
- Manager or reporting relationship.
- Director or VP reporting relationship.
- Joining and organization information when configured.
- Account status.
- Application permissions.

Employee IDs are generated for the company using the company code and employee sequence.

### Employee creation flow

1. Company Administrator opens Employees.
2. Administrator chooses Add Employee.
3. Administrator enters employee details.
4. Administrator selects a role loaded from the company database.
5. Administrator assigns reporting relationships when required.
6. Administrator creates the employee profile.
7. The system generates credentials when a password is not supplied.
8. The administrator can open access management for the new employee.
9. The administrator assigns feature-level permissions.
10. The administrator saves the access profile.

### Employee account operations

Authorized users can:

- View employee profiles.
- Create employees.
- Change an employee role.
- Assign application permissions.
- Activate an employee account.
- Deactivate an employee account.
- Delete an employee account where permitted.
- Review account status.
- Review access count and role information.

### Employee access principle

Creating an employee profile does not automatically grant every application feature. The employee receives access according to:

- Assigned role.
- Assigned permissions.
- Company status.
- Employee account status.

---

## 10. Employee Application Permissions

Permissions are assigned section-wise and feature-wise.

### Dashboard

- View Dashboard.

### Employee Management

- View Employees.
- Create Employee.
- Edit Employee.
- Delete Employee.

### Intern Management

- View Interns.
- Create Intern.
- Edit Intern.
- Delete Intern.

### Task Management

- View Tasks.
- Create Tasks.
- Assign Tasks.
- Update Tasks.
- Delete Tasks.

### Leave Management

- Apply Leave.
- View Leave.
- Approve Leave.

### Attendance

- View Attendance.
- Manage Attendance.

### Organization and administration

- Manage Departments.
- Manage Teams.
- Manage Account Status.
- Manage Users.
- Manage Interns.
- Manage Tasks.
- View Reports.
- Issue Certificates.

### Online Sessions

- Create Online Session.
- Schedule Online Session.
- View Online Session.
- Edit Online Session.
- Cancel Online Session.
- Start Online Session.
- Join Online Session.
- Manage Online Session Participants.

### Permission assignment behavior

- The Company Administrator selects an employee.
- Permissions are displayed in grouped modules.
- Individual features can be enabled or disabled.
- A complete group can be selected or cleared.
- The saved permission list belongs to that employee.
- The employee cannot modify their own permissions.
- Changes affect the employee's navigation and allowed actions after the updated account data is loaded.

---

## 11. Employee Profile

Every authenticated company user can open My Profile.

The profile area contains two views:

### Profile Details

- Full name.
- Email address.
- Employee ID or intern ID.
- Role or designation.
- Company name.
- Company code.
- Personal information.
- Professional information.
- Access summary.

### Application Permissions

The employee can view their permissions in read-only mode.

The page displays permissions by section:

- Dashboard.
- Employee Management.
- Intern Management.
- Task Management.
- Leave Management.
- Attendance.

Each feature is shown as:

- Allowed.
- Not assigned.

Employees cannot edit, add, or remove their own permissions.

---

## 12. Intern Management

Company administrators and authorized team leads can manage intern profiles.

### Intern profile creation

An intern profile can contain:

- First name.
- Last name.
- Intern ID.
- Department.
- Team.
- Internship cycle.
- Start and end details when configured.
- VP assignment.
- Director assignment.
- Manager assignment.
- Team Lead assignment.
- Leave configuration.
- Account status.

Intern IDs are generated automatically using the company code and intern sequence.

### Intern creation flow

1. Authorized user opens Interns.
2. User selects Create Intern.
3. User enters identity and placement information.
4. User selects department and team.
5. User assigns reporting relationships.
6. User configures available leave types and allocated days.
7. The system creates the intern profile.
8. The system generates intern credentials.
9. The user can review the generated intern ID, password, and portal URL.

### Intern operations

Authorized users can:

- View intern profiles.
- Create interns.
- Assign departments and teams.
- Assign reporting managers and team leads.
- Configure leave allowances.
- Activate intern accounts.
- Deactivate intern accounts.
- Delete intern accounts where permitted.
- Review internship cycle and status.

Interns can use the portal according to their role and assigned permissions.

---

## 13. Departments and Teams

The Departments and Teams section organizes the company structure.

### Department management

Authorized users can:

- Create departments.
- Add a department name.
- Add a department description.
- Assign a department head.
- View department details.
- Review department ownership.

### Team management

Authorized users can:

- Create teams.
- Add a team name.
- Assign a team to a department.
- Add a team description.
- Assign a team lead.
- View team details.
- Review team department and lead.

### Organization overview

The page provides visibility into:

- Total departments.
- Total teams.
- Available users who can own or lead groups.
- Department list.
- Team list.
- Department heads.
- Team leads.

---

## 14. Task Management

The Tasks section manages work assigned to interns and teams.

### Task creation

Authorized users can create tasks with:

- Task title.
- Description.
- Instructions.
- Priority.
- Start date.
- Due date.
- Individual intern assignees.
- Team or group assignment.
- Documents and resource attachments.

### Task priorities

- Low.
- Medium.
- High.
- Critical.

### Task lifecycle

Typical task statuses include:

- Pending.
- Assigned.
- Not Started.
- In Progress.
- Submitted.
- Under Review.
- Changes Required.
- Completed.
- Rejected.
- Overdue.

### Task assignment

Managers and authorized users can:

- Assign a task to one or more interns.
- Assign a task to a team or intern group.
- Share instructions and resources.
- Add attachments after task creation.
- Review assignment counts.
- Monitor completion counts.
- Monitor progress percentage.

### Intern task workflow

An intern can:

- View assigned tasks.
- Read task descriptions and instructions.
- View or download task resources.
- Submit work.
- Add submission notes.
- Upload submission files.
- Resubmit work when changes are requested.
- Track task status.

### Review workflow

Authorized managers, team leads, and administrators can:

- View assignment progress.
- See submission dates.
- Review completion status.
- Approve submitted work.
- Request changes.
- Reject submitted work.
- Add review feedback.

### Attachments and previews

Task resources support documents and videos. Users can:

- Upload supported documents.
- Upload videos.
- View supported files inline.
- Preview text files.
- Play video files.
- Download attachments.
- Remove attachments when authorized.
- Zoom text or document previews where supported.

---

## 15. Attendance and Leave

The Attendance section combines daily attendance and leave management.

### Attendance features

Depending on role and permission, users can:

- Check in.
- Check out.
- View today's attendance.
- Review attendance history.
- View attendance timelines.
- Review attendance status.
- Approve attendance where authorized.
- View intern attendance where permitted.

### Leave features

Users can work with leave according to their role:

- View leave balance.
- Apply for leave.
- Review leave history.
- View leave configuration.
- Approve leave.
- Reject leave.
- Manage leave settings.
- Review leave allowance by type.

### Leave configuration

Leave types can be configured for intern profiles, including:

- Sick Leave.
- Casual Leave.
- Work From Home.
- Flexi Leave.
- Paid Leave.

Each leave type can be enabled or disabled and can have an allocated number of days.

---

## 16. Analytics and Reports

The Analytics section provides operational visibility for authorized users.

Available metrics can include:

- Total interns.
- Active interns.
- Pending tasks.
- Completed tasks.
- Overdue tasks.
- Attendance for today.
- Department distribution.
- Intern growth trends.
- Task progress.
- Workforce summaries.
- Company activity summaries.

Reports are displayed using summary cards, charts, trend views, and distribution views where available.

Access to analytics depends on the user's role and assigned report permissions.

---

## 17. Certificate Management

The Certificates section manages internship completion recognition.

### Certificate templates

Authorized administrators can create templates with:

- Template name.
- Certificate title.
- Certificate body.
- Footer or signature text.
- Automatic intern name placeholders.
- Automatic intern ID placeholders.

### Certificate issuance

Authorized users can:

- Select a certificate template.
- Select one intern.
- Select multiple interns.
- Issue certificates to all interns.
- Review issued certificates.
- Track certificate status.
- See the recipient and issue date.

### Intern certificate experience

Interns can:

- View certificates issued to them.
- Read certificate details.
- See issuing company information.
- See issue date and status.
- Download certificates as image files.

Certificates use a branded visual layout containing the company, certificate title, recipient, description, issue information, and certificate mark.

---

## 18. Online Sessions

The Online Sessions section supports scheduled and live company sessions.

### Session management

Authorized users can:

- Create a session.
- Add a title and description.
- Select a meeting type.
- Set start and end times.
- Set duration.
- Add a meeting URL.
- Generate or use a join code.
- Invite participants.
- Schedule a session.
- Start a session.
- End a session.
- Cancel a session.
- Manage participants.

### Session statuses

- Draft.
- Scheduled.
- Upcoming.
- Live.
- Completed.
- Ended.
- Cancelled.

### Participant experience

Participants can:

- View sessions they are invited to attend.
- Open session details.
- Join available sessions.
- See the host and session information.
- Track session status.

---

## 19. Notifications

The Notifications section provides company and platform communication.

Users can receive:

- Company announcements.
- Platform messages.
- Registration status updates.
- Document approval messages.
- Document rejection messages.
- Company activation messages.
- Company deactivation messages.
- Operational announcements.
- Task or workflow notifications where configured.

Platform Administration can:

- Create platform notifications.
- Broadcast messages to active companies or users.
- Set notification type.
- Activate or deactivate notifications.
- Review notification history.
- Delete platform notifications where permitted.

Company users can view messages relevant to their company and account.

---

## 20. Company Settings and Branding

Authorized company administrators can manage company presentation and account security.

### Branding

Settings can include:

- Company logo URL.
- Primary color.
- Secondary color.
- Accent color.
- Company portal appearance.

Branding is reflected in the company portal header, navigation, buttons, and visual identity.

### Password management

Users can update their password by entering:

- Current password.
- New password.

Password updates require successful verification of the current password and must satisfy password requirements.

---

## 21. Platform Settings and Content

Platform Administration can manage platform-level configuration.

### Platform settings

- Platform branding.
- Platform colors.
- Platform policies.
- Platform-wide preferences.

### Content management

Authorized platform users can manage public platform content, including:

- Landing page sections.
- Hero content.
- Feature descriptions.
- Platform messaging.
- Published and draft content.
- Feature order and visibility.

### Media library

Platform Administration can:

- Add media assets.
- Store image URLs.
- Add names and alternative text.
- Associate assets with content sections.
- Review media status.
- Publish or keep assets in draft state.
- Remove media where permitted.

---

## 22. Audit and Activity Tracking

Administrative activity is tracked for accountability and review.

Tracked activities can include:

- Company registration.
- Company approval.
- Company rejection.
- Company activation.
- Company suspension.
- Company deactivation.
- Document approval.
- Document rejection.
- Employee creation.
- Employee role updates.
- Employee permission changes.
- Employee activation.
- Employee deactivation.
- Intern creation.
- Account deletion.
- Role changes.
- Platform notifications.
- Platform configuration changes.

Audit records can contain:

- Actor identity.
- Action name.
- Entity type.
- Entity identifier.
- Company context.
- Action details.
- Timestamp.

Platform Administration can review audit logs across companies. Company administrators can review company-relevant activity according to their access.

---

## 23. Role and Permission Principles

The platform follows company-scoped role-based access control with employee-specific permission assignments.

### Role-based access

A user's role determines the general responsibility level and baseline access.

Typical built-in role levels include:

- Platform Admin.
- Super Admin.
- VP.
- Director.
- Primary Admin.
- Manager.
- Team Lead.
- Intern.

Companies can also use:

- Platform-created global roles.
- Company-created custom roles.
- Employee-specific permission overrides.

### Permission-based access

A user may be allowed or denied access to individual features regardless of the general navigation layout.

Permission checks should apply to:

- Navigation visibility.
- Page access.
- Form visibility.
- Create actions.
- Edit actions.
- Delete actions.
- Approval actions.
- Account status actions.
- File and resource actions.
- Reports and analytics.

### Ownership rules

- Platform roles belong to Platform Administration.
- Company roles belong to the company that created them.
- Company users cannot access another company's role library.
- Platform Administration can audit company roles but cannot modify or delete them.
- A company cannot modify a platform role.
- A role assigned to users cannot be deleted until users are reassigned.

---

## 24. Data Isolation and Security

The application is designed for multi-company security.

Security capabilities include:

- Company-scoped authentication.
- Tenant-specific user data.
- Company-specific portal domains.
- Tenant-level role storage.
- Permission-aware navigation.
- Permission-aware operations.
- Authentication checks on protected requests.
- Company status checks on active sessions.
- User account status checks.
- Password hashing.
- Temporary password support.
- Audit logging.
- Document review tracking.
- Company boundary enforcement.
- Platform-only administration controls.

A company user must not be able to read, edit, delete, or assign data belonging to another company.

---

## 25. Typical Company Admin Journey

1. Register the company.
2. Submit required documents.
3. Wait for platform review.
4. Receive approval or rejection email.
5. Complete company setup.
6. Configure branding.
7. Create departments.
8. Create teams.
9. Review platform default roles.
10. Create company-specific roles when needed.
11. Create employee profiles.
12. Assign employee roles.
13. Assign employee application permissions.
14. Create intern profiles.
15. Configure intern leave.
16. Assign managers and team leads.
17. Create and assign tasks.
18. Track attendance and leave.
19. Issue certificates.
20. Schedule online sessions.
21. Review analytics and reports.
22. Monitor notifications and audit activity.

---

## 26. Typical Employee Journey

1. Receive employee credentials from the Company Administrator.
2. Log in using email or employee ID.
3. Change the temporary password if required.
4. See only permitted navigation sections.
5. Open Dashboard features allowed by the access profile.
6. Work with employees, interns, tasks, attendance, leave, reports, or sessions according to assigned permissions.
7. Open My Profile.
8. Review personal and company information.
9. Open Application Permissions.
10. Review allowed and unassigned features in read-only mode.
11. Log out when finished.

---

## 27. Typical Intern Journey

1. Receive intern credentials and portal information.
2. Log in using email or intern ID.
3. View the intern dashboard.
4. Review assigned tasks.
5. Open task instructions and resources.
6. Submit work with notes and attachments.
7. Resubmit work when changes are requested.
8. Check attendance.
9. Apply for leave when permitted.
10. Review leave balance.
11. Attend online sessions.
12. View completed certificates.
13. Download issued certificates.
14. Review My Profile and read-only permissions.
15. Log out when finished.

---

## 28. Status and Communication Rules

Every important business action should have a visible status and, where relevant, a notification.

Examples:

- Registration pending: company is waiting for review.
- Document rejected: company must review the rejection reason.
- Company activated: company users can access the portal.
- Company deactivated: users cannot log in and must contact Platform Administration.
- Employee inactive: employee account cannot be used.
- Intern inactive: intern account cannot be used.
- Task submitted: reviewer can review the work.
- Changes required: assignee must revise and resubmit.
- Certificate issued: recipient can view and download recognition.
- Session live: invited participants can join.

---

## 29. Application Outcome

Advanced Intern Employee Dashboard provides a complete operating environment for companies that need to manage employees and interns in one place.

The platform supports:

- Company onboarding.
- Document verification.
- Company lifecycle management.
- Private company workspaces.
- Global and company-specific roles.
- Feature-level permission management.
- Employee profile management.
- Intern profile management.
- Department and team organization.
- Task assignment and review.
- Attendance and leave operations.
- Certificate creation and delivery.
- Online sessions.
- Analytics and reports.
- Notifications.
- Branding and settings.
- Audit and security controls.

The core principle is:

> Platform Administration controls global governance. Company Administration controls company operations and employee access. Employees and interns use only the features assigned to their account.

---

# System Design and Architecture

This section documents the application structure, request flow, database architecture, entity relationships, and principal business workflows.

## 30. High-Level System Architecture

```mermaid
flowchart LR
	U[Platform Admin / Company Admin / Employee / Intern] --> B[Browser]
	B --> F[Next.js Frontend]
	F --> A[Express API]
	A --> AU[Authentication and Authorization]
	A --> S[Company and Tenant Resolution]
	A --> DB[(PostgreSQL)]
	A --> E[Email Service]
	A --> WS[Socket / Real-time Services]
	DB --> M[(Public Platform Schema)]
	DB --> T1[(Tenant Company A Schema)]
	DB --> T2[(Tenant Company B Schema)]
	DB --> TN[(Tenant Company N Schema)]
```

### Architecture responsibilities

| Layer | Responsibility |
|---|---|
| Browser | Presents the portal UI and sends user actions. |
| Next.js Frontend | Provides pages, navigation, forms, dashboards, charts, profiles, and responsive UI. |
| Express API | Handles business operations, validation, data access, status changes, and notifications. |
| Authentication | Verifies login credentials and active account state. |
| Authorization | Applies role, permission, tenant, and platform access rules. |
| Tenant Resolution | Maps a company domain to its private database schema. |
| PostgreSQL | Stores platform data and isolated company data. |
| Email Service | Sends registration, document, activation, and deactivation messages. |
| Socket Services | Supports real-time or live session communication where enabled. |

## 31. Project Structure Diagram

```mermaid
flowchart TB
	ROOT[Advanced Intern Employee Dashboard]
	ROOT --> BE[backend]
	ROOT --> FE[frontend]
	ROOT --> DOC[Application Documentation]

	BE --> BESRC[backend/src]
	BESRC --> APP[app.ts and server.ts]
	BESRC --> DB[db.ts]
	BESRC --> ROUTES[routes]
	BESRC --> MW[middleware]
	BESRC --> SERVICES[services]
	BESRC --> UTILS[utils]
	BESRC --> TYPES[types]
	ROUTES --> CR[Company and registration]
	ROUTES --> AR[Authentication]
	ROUTES --> UR[Users and employees]
	ROUTES --> IR[Interns]
	ROUTES --> DR[Departments]
	ROUTES --> TR[Teams]
	ROUTES --> TSR[Tasks]
	ROUTES --> ATR[Attendance]
	ROUTES --> CER[Certificates]
	ROUTES --> OSR[Online sessions]
	ROUTES --> PR[Platform administration]
	MW --> RBAC[RBAC]
	MW --> ABAC[ABAC policies]
	MW --> AUTH[Authentication and tenant resolution]
	SERVICES --> AUDIT[Audit service]
	UTILS --> EMAIL[Email and password utilities]

	FE --> FESRC[frontend/src]
	FESRC --> APPDIR[app]
	FESRC --> COMPONENTS[components]
	FESRC --> LIB[lib]
	APPDIR --> PUBLIC[Public pages: login, registration, password recovery]
	APPDIR --> TENANT[Tenant pages under company domain]
	TENANT --> DASH[Dashboard]
	TENANT --> PEOPLE[Employees, interns, departments, teams]
	TENANT --> WORK[Tasks, attendance, leave]
	TENANT --> ACCESS[Administration and profile]
	TENANT --> PLATFORM[Platform Administration pages]
	COMPONENTS --> LAYOUT[Dashboard layout and navigation]
	COMPONENTS --> WIDGETS[Charts, icons, modals, notifications]
	LIB --> API[API client]
	LIB --> CONTEXT[Authentication context]
	LIB --> PERMS[Permission helpers]

	DOC --> GUIDE[APPLICATION_FEATURES.md]
```

## 32. User Request and Response Flow

```mermaid
sequenceDiagram
	actor User
	participant Browser
	participant Frontend as Next.js Frontend
	participant API as Express API
	participant Auth as Auth and RBAC
	participant DB as PostgreSQL Tenant Schema
	participant Email as Email Service

	User->>Browser: Open company portal
	Browser->>Frontend: Load route
	Frontend->>API: Send request with access token
	API->>Auth: Verify token, company, role, and permissions
	Auth->>DB: Resolve company and user context
	DB-->>Auth: User, company, role, and permission data
	Auth-->>API: Authorized request context
	API->>DB: Read or update company data
	DB-->>API: Result
	API-->>Frontend: JSON response and status
	Frontend-->>Browser: Render page or feedback
	API->>Email: Send notification when business event requires it
	Email-->>User: Receive notification
```

## 33. Database Architecture

The application uses a PostgreSQL schema-per-tenant model.

```mermaid
flowchart TB
	PG[(PostgreSQL Instance)]
	PG --> PUBLIC[public schema]
	PG --> COMPANYA[tenant_company_a]
	PG --> COMPANYB[tenant_company_b]
	PG --> COMPANYN[tenant_company_n]

	PUBLIC --> COMPANIES[companies]
	PUBLIC --> PLATFORMROLES[platform_roles]
	PUBLIC --> DOCUMENTS[company_documents]
	PUBLIC --> VERSIONS[company_document_versions]
	PUBLIC --> COUNTRIES[countries]
	PUBLIC --> STATES[states]
	PUBLIC --> CITIES[cities]
	PUBLIC --> POSTAL[postal_codes]
	PUBLIC --> CONTENT[landing page content and features]
	PUBLIC --> MEDIA[landing page media]
	PUBLIC --> TYPES[company_types]
	PUBLIC --> PNOTIFY[platform_notifications]

	COMPANYA --> TA[All tenant business tables]
	COMPANYB --> TB[All tenant business tables]
	COMPANYN --> TN[All tenant business tables]

	TA --> USERSA[users]
	TA --> ROLESA[roles]
	TA --> ORGA[departments and teams]
	TA --> INTERNSA[interns]
	TA --> TASKSA[tasks and task workflow tables]
	TA --> HRSA[attendance and leave tables]
	TA --> CERTA[certificates and templates]
	TA --> SESSIONSA[online sessions]
	TA --> NOTIFYA[notifications]
	TA --> AUDITA[audit logs and feedback]

	PLATFORMROLES -. synchronized as global roles .-> ROLESA
	PLATFORMROLES -. synchronized to every tenant .-> TB
	PLATFORMROLES -. synchronized to every tenant .-> TN
```

### Public platform data

Public platform data is shared at the platform level and includes company registry information, global roles, company document review, locations, public content, media, company types, and platform notifications.

### Tenant company data

Each company schema contains its own users, roles, departments, teams, interns, tasks, attendance, leave, certificates, online sessions, notifications, audit logs, feedback, and related workflow data.

No company should query another company's tenant schema during normal company operations.

## 34. Database Relationship Diagram

The following diagram shows the principal relationships. Some operational tables are grouped to keep the diagram readable.

```mermaid
erDiagram
	COMPANIES ||--o{ COMPANY_DOCUMENTS : submits
	COMPANY_DOCUMENTS ||--o{ COMPANY_DOCUMENT_VERSIONS : has
	COMPANIES ||--o{ TENANT_SCHEMAS : owns
	PLATFORM_ROLES ||--o{ TENANT_ROLES : synchronizes

	TENANT_ROLES ||--o{ USERS : assigned_to
	USERS ||--o| INTERNS : may_have_profile
	DEPARTMENTS ||--o{ TEAMS : contains
	DEPARTMENTS ||--o{ USERS : organizes
	TEAMS ||--o{ USERS : contains
	TEAMS ||--o{ INTERNS : groups
	USERS ||--o{ INTERNS : manages

	USERS ||--o{ TASKS : creates
	TASKS ||--o{ TASK_ASSIGNEES : assigned_to
	USERS ||--o{ TASK_ASSIGNEES : receives
	TASKS ||--o{ TASK_SUBMISSIONS : receives
	USERS ||--o{ TASK_SUBMISSIONS : submits
	TASKS ||--o{ TASK_ATTACHMENTS : contains
	TASK_SUBMISSIONS ||--o{ SUBMISSION_ATTACHMENTS : contains

	USERS ||--o{ ATTENDANCE : records
	USERS ||--o{ LEAVE_REQUESTS : submits
	LEAVE_TYPES ||--o{ LEAVE_BALANCES : defines
	USERS ||--o{ LEAVE_BALANCES : receives
	LEAVE_TYPES ||--o{ LEAVE_REQUESTS : categorizes

	CERTIFICATE_TEMPLATES ||--o{ CERTIFICATES : generates
	USERS ||--o{ CERTIFICATES : receives
	USERS ||--o{ ONLINE_SESSIONS : hosts
	ONLINE_SESSIONS ||--o{ ONLINE_SESSION_PARTICIPANTS : invites
	USERS ||--o{ ONLINE_SESSION_PARTICIPANTS : attends
	USERS ||--o{ NOTIFICATIONS : receives
	USERS ||--o{ AUDIT_LOGS : performs
```

### Relationship notes

| Relationship | Meaning |
|---|---|
| Company to documents | A company submits registration documents and document versions. |
| Platform roles to tenant roles | Global platform roles are copied into each company as locked roles. |
| Roles to users | Each user receives a role and may also have individual permissions. |
| Departments to teams | A team belongs to a department. |
| Users to interns | Employees can manage or supervise intern profiles. |
| Tasks to assignees | One task can be assigned to one or many users. |
| Tasks to submissions | Assigned users submit work for review. |
| Users to attendance and leave | Users record attendance and submit leave requests. |
| Templates to certificates | Certificate instances are created from templates. |
| Sessions to participants | Hosts create sessions and users are invited as participants. |
| Users to audit logs | Administrative actions are recorded against the acting user. |

## 35. Company Registration and Activation Flow

```mermaid
flowchart TD
	START[Company submits registration] --> PENDING[Company status: PENDING]
	PENDING --> REVIEW[Platform Admin reviews information and documents]
	REVIEW --> DOCOK{Documents accepted?}
	DOCOK -- No --> DOCREJECT[Reject document and email company]
	DOCREJECT --> RESUBMIT[Company corrects or resubmits information]
	RESUBMIT --> REVIEW
	DOCOK -- Yes --> APPROVAL{Registration approved?}
	APPROVAL -- No --> REJECTED[Company status: REJECTED]
	REJECTED --> REJECTMAIL[Send rejection email]
	APPROVAL -- Yes --> ACTIVE[Company status: ACTIVE]
	ACTIVE --> SETUP[Company completes workspace setup]
	SETUP --> READY[Company portal available]
	READY --> USERS[Employees and interns can log in]
	READY --> DEACTIVATE{Platform Admin deactivates?}
	DEACTIVATE -- Yes --> BLOCKED[Set tenant users inactive and block access]
	BLOCKED --> REACTIVATE{Company activated again?}
	REACTIVATE -- Yes --> USERS
```

## 36. Global and Company Role Flow

```mermaid
flowchart TD
	PA[Platform Admin opens Administration] --> CREATEGLOBAL[Create global role]
	CREATEGLOBAL --> PLATFORMDB[Store in platform_roles]
	PLATFORMDB --> PROPAGATE[Copy to every tenant roles table]
	PROPAGATE --> GLOBALVISIBLE[Global role appears for every company]
	GLOBALVISIBLE --> LOCKED[Company Admin can assign but cannot edit or delete]

	CA[Company Admin opens Administration] --> CREATELOCAL[Create company role]
	CREATELOCAL --> COMPANYDB[Store only in owning tenant roles table]
	COMPANYDB --> LOCALVISIBLE[Role appears only in owning company]
	LOCALVISIBLE --> LOCALCRUD[Owning Company Admin can edit or delete]
	COMPANYDB --> PLATFORMVIEW[Platform Admin can view for oversight]
	PLATFORMVIEW --> READONLY[Platform Admin cannot edit or delete]

	EMP[Employee creation] --> ROLESELECT[Load available tenant roles]
	GLOBALVISIBLE --> ROLESELECT
	LOCALVISIBLE --> ROLESELECT
	ROLESELECT --> ASSIGN[Assign selected role to employee]
```

## 37. Employee Permission Flow

```mermaid
flowchart TD
	ADMIN[Company Admin] --> PROFILE[Create employee profile]
	PROFILE --> SELECT[Select employee in Employees]
	SELECT --> ACCESS[Open Application Permissions]
	ACCESS --> MODULES[Dashboard, Employees, Interns, Tasks, Leave, Attendance]
	MODULES --> FEATURES[Select individual features]
	FEATURES --> SAVE[Save role and permissions]
	SAVE --> USERDB[Store on employee account]
	USERDB --> LOGIN[Employee logs in]
	LOGIN --> LOAD[Load role and permissions]
	LOAD --> NAV[Build allowed navigation]
	LOAD --> ACTIONS[Allow authorized buttons and actions]
	LOAD --> BLOCK[Hide or reject unauthorized features]
	LOGIN --> PROFILEVIEW[Employee opens My Profile]
	PROFILEVIEW --> READONLY[View read-only permission summary]
```

## 38. Task Lifecycle Diagram

```mermaid
stateDiagram-v2
	[*] --> PENDING: Task created
	PENDING --> ASSIGNED: Intern or team selected
	ASSIGNED --> NOT_STARTED: Assignee opens task
	NOT_STARTED --> IN_PROGRESS: Work begins
	IN_PROGRESS --> SUBMITTED: Work submitted
	SUBMITTED --> UNDER_REVIEW: Reviewer opens submission
	UNDER_REVIEW --> COMPLETED: Reviewer approves
	UNDER_REVIEW --> CHANGES_REQUIRED: Reviewer requests changes
	CHANGES_REQUIRED --> IN_PROGRESS: Assignee revises
	IN_PROGRESS --> SUBMITTED: Work resubmitted
	UNDER_REVIEW --> REJECTED: Reviewer rejects
	PENDING --> OVERDUE: Due date passes
	ASSIGNED --> OVERDUE: Due date passes
```

## 39. Request Authorization Decision Flow

```mermaid
flowchart TD
	REQUEST[Incoming protected request] --> TOKEN{Valid token?}
	TOKEN -- No --> UNAUTH[Return authentication error]
	TOKEN -- Yes --> COMPANY{Company exists and is active?}
	COMPANY -- No --> DEACTIVATED[Return company deactivated message]
	COMPANY -- Yes --> USER{User exists and is active?}
	USER -- No --> INACTIVE[Return account deactivated message]
	USER -- Yes --> TENANT{Request matches user tenant?}
	TENANT -- No --> DENY[Return tenant access denied]
	TENANT -- Yes --> ROLE{Role or permission allows action?}
	ROLE -- No --> FORBIDDEN[Return insufficient permissions]
	ROLE -- Yes --> ALLOW[Execute operation]
	ALLOW --> AUDIT{Administrative action?}
	AUDIT -- Yes --> LOG[Write tenant audit record]
	AUDIT -- No --> RESPONSE[Return response]
	LOG --> RESPONSE
```

## 40. Deployment and Runtime Flow

```mermaid
flowchart LR
	DEV[Developer or CI environment] --> BUILDFE[Build frontend]
	DEV --> BUILDBE[Compile backend]
	BUILDFE --> FRONTENDHOST[Frontend hosting]
	BUILDBE --> APIHOST[Backend service]
	APIHOST --> DATABASE[(PostgreSQL)]
	APIHOST --> SMTP[Email provider]
	FRONTENDHOST --> APIHOST
	APIHOST --> LOGS[Application and audit logs]
	DATABASE --> BACKUP[Database backups and recovery]
```

## 41. Design Principles

- Keep platform data separate from company tenant data.
- Resolve the company before reading or changing tenant records.
- Enforce access on the server as well as hiding unauthorized UI controls.
- Treat global platform roles as centrally managed and company roles as locally owned.
- Do not allow deletion of roles that are still assigned to users.
- Keep company activation and tenant user account status synchronized.
- Record important administrative actions in audit logs.
- Return clear status and permission errors to users.
- Keep employee and intern profile data separate from permission configuration while exposing both through the profile experience.
- Use the frontend for usability and the backend for authoritative security decisions.

---

# Detailed System Design

## 42. Detailed Component Architecture

```mermaid
flowchart TB
	subgraph CLIENT[Client Layer]
		BROWSER[Desktop or mobile browser]
		LOCAL[Local authentication state]
	end

	subgraph FRONTEND[Frontend Layer - Next.js]
		ROUTER[App Router and company-domain routes]
		AUTHCTX[Authentication context]
		APICLIENT[API client]
		LAYOUT[Dashboard layout]
		NAV[Permission-aware navigation]
		VIEWS[Dashboard and business views]
		WIDGETS[Charts, cards, modals, forms]
	end

	subgraph API[Backend Layer - Express]
		HTTP[HTTP and JSON boundary]
		AUTHAPI[Auth routes]
		COMPANYAPI[Company and registration routes]
		PLATFORMAPI[Platform administration routes]
		USERAPI[Employee and role routes]
		INTERNAPI[Intern routes]
		WORKAPI[Task routes]
		PEOPLEAPI[Department and team routes]
		TIMEAPI[Attendance and leave routes]
		CERTAPI[Certificate routes]
		SESSIONAPI[Online session routes]
		CONTENTAPI[Content routes]
		PASSWORDAPI[Password routes]
		AUTHMW[Authentication middleware]
		TENANTMW[Tenant resolver]
		RBACMW[RBAC and ABAC authorization]
		AUDITSVC[Audit service]
		EMAILSVC[Email utility]
	end

	subgraph DATA[Data Layer]
		PUBLIC[(public schema)]
		TENANTS[(tenant schemas)]
		POOL[PostgreSQL connection pool]
	end

	subgraph EXTERNAL[External Services]
		SMTP[SMTP or email provider]
		SOCKET[Socket connections]
	end

	BROWSER --> ROUTER
	BROWSER --> LOCAL
	ROUTER --> LAYOUT
	LAYOUT --> NAV
	ROUTER --> VIEWS
	VIEWS --> APICLIENT
	AUTHCTX --> APICLIENT
	APICLIENT --> HTTP
	HTTP --> AUTHAPI
	HTTP --> COMPANYAPI
	HTTP --> PLATFORMAPI
	HTTP --> USERAPI
	HTTP --> INTERNAPI
	HTTP --> WORKAPI
	HTTP --> PEOPLEAPI
	HTTP --> TIMEAPI
	HTTP --> CERTAPI
	HTTP --> SESSIONAPI
	HTTP --> CONTENTAPI
	HTTP --> PASSWORDAPI
	AUTHAPI --> AUTHMW
	COMPANYAPI --> AUTHMW
	PLATFORMAPI --> AUTHMW
	USERAPI --> AUTHMW
	INTERNAPI --> AUTHMW
	WORKAPI --> AUTHMW
	PEOPLEAPI --> AUTHMW
	TIMEAPI --> AUTHMW
	CERTAPI --> AUTHMW
	SESSIONAPI --> AUTHMW
	AUTHMW --> TENANTMW
	TENANTMW --> RBACMW
	RBACMW --> POOL
	POOL --> PUBLIC
	POOL --> TENANTS
	COMPANYAPI --> EMAILSVC
	PLATFORMAPI --> EMAILSVC
	USERAPI --> AUDITSVC
	COMPANYAPI --> AUDITSVC
	PLATFORMAPI --> AUDITSVC
	EMAILSVC --> SMTP
	SESSIONAPI --> SOCKET
```

## 43. Backend Route Boundary Design

```mermaid
flowchart LR
	CLIENT[Frontend request] --> APIROOT[/api]
	APIROOT --> AUTH[/auth/*\nlogin, companies, me]
	APIROOT --> COMPANY[/company/*\nregistration, setup, status, branding]
	APIROOT --> PLATFORM[/platform/*\ncompanies, approvals, global roles, content]
	APIROOT --> TENANT[/:domain/*]
	TENANT --> USERS[/users\nemployees and company roles]
	TENANT --> INTERNS[/interns\nprofiles and access]
	TENANT --> ORG[/departments and /teams\norganization]
	TENANT --> TASKS[/tasks\nassignments and submissions]
	TENANT --> ATTENDANCE[/attendance\ncheck-in, check-out, leave]
	TENANT --> CERTIFICATES[/certificates\ntemplates and issue flow]
	TENANT --> SESSIONS[/online-sessions\nmeetings and participants]
	TENANT --> ANALYTICS[/analytics\nmetrics and reports]
	TENANT --> PASSWORD[/password/profile\npassword update]

	TENANT --> RESOLVE[Resolve domain to tenant schema]
	RESOLVE --> AUTHCHECK[Authenticate token]
	AUTHCHECK --> TENANTCHECK[Verify same tenant]
	TENANTCHECK --> PERMCHECK[Verify role and permissions]
	PERMCHECK --> HANDLER[Execute route handler]
```

## 44. Authentication and Tenant Resolution in Depth

```mermaid
sequenceDiagram
	actor User
	participant UI as Company Portal
	participant Auth as /api/auth/login
	participant Registry as public.companies
	participant Tenant as tenant.users
	participant JWT as Token service
	participant Me as /api/auth/me

	User->>UI: Enter company, email or ID, and password
	UI->>Auth: Submit login request
	Auth->>Registry: Find candidate companies
	Registry-->>Auth: Company domain, status, and schema
	Auth->>Tenant: Find active user by email, employee ID, or intern ID
	Tenant-->>Auth: User role, permissions, and password hash
	Auth->>Auth: Compare password and check company status
	Auth->>JWT: Create company-scoped token
	JWT-->>Auth: Token with company and tenant context
	Auth-->>UI: Token, user profile, and company branding
	UI->>Me: Validate session on protected application use
	Me->>Registry: Recheck company status
	Me->>Tenant: Recheck user is_active and current permissions
	Tenant-->>Me: Current user state
	Me-->>UI: Current authenticated context
```

The token identifies the user, company, company code, domain, tenant schema, role, and permissions. The token is not the only access check: the application also rechecks the company and user status so deactivation takes effect for existing sessions.

## 45. Physical Database Architecture

```mermaid
flowchart TB
	DB[(PostgreSQL database)]
	DB --> P[public schema]
	DB --> T[one schema per company]

	P --> P1[companies]
	P --> P2[platform_roles]
	P --> P3[company_documents]
	P --> P4[company_document_versions]
	P --> P5[countries, states, cities, postal_codes]
	P --> P6[company_types]
	P --> P7[landing_page_content]
	P --> P8[landing_page_features]
	P --> P9[landing_page_media]
	P --> P10[platform_notifications]

	T --> C1[tenant_company_a]
	T --> C2[tenant_company_b]
	T --> CN[tenant_company_n]

	C1 --> U1[users]
	C1 --> R1[roles]
	C1 --> O1[departments, teams, interns]
	C1 --> W1[tasks, assignees, submissions]
	C1 --> F1[task and submission attachments]
	C1 --> H1[attendance, leave requests, leave types, balances]
	C1 --> K1[certificates and certificate templates]
	C1 --> S1[online sessions and participants]
	C1 --> N1[notifications]
	C1 --> A1[audit logs and feedback]

	P2 -. copy global role .-> R1
	P2 -. copy global role .-> C2
	P2 -. copy global role .-> CN
```

### Physical storage rules

1. The public schema stores platform-wide records and the company registry.
2. Each company receives a tenant schema named from its company identity.
3. Tenant tables are structurally similar across companies.
4. A tenant table is selected only after the request domain is resolved and verified.
5. Platform role definitions are stored centrally and synchronized into tenant role tables.
6. Company-created roles exist only in the owning tenant schema.
7. Binary task and submission files are stored with their tenant records in the current design.

## 46. Detailed Tenant Entity Relationship Diagram

```mermaid
erDiagram
	USERS {
		uuid id PK
		string email
		string password_hash
		string first_name
		string last_name
		string role
		string employee_id
		string intern_id
		json permissions
		uuid department_id
		uuid team_id
		boolean is_active
	}
	ROLES {
		uuid id PK
		string name UK
		string description
		json permissions
		boolean is_system
		boolean is_global
		boolean is_default
	}
	DEPARTMENTS {
		uuid id PK
		string name
		string description
		uuid head_user_id
	}
	TEAMS {
		uuid id PK
		string name
		uuid department_id
		uuid lead_user_id
		string description
	}
	INTERNS {
		uuid id PK
		string intern_id UK
		uuid user_id
		uuid team_id
		uuid department_id
		string internship_cycle
		string status
	}
	TASKS {
		uuid id PK
		string title
		string status
		string priority
		uuid assigned_by
		uuid team_id
		date start_date
		date due_date
	}
	TASK_ASSIGNEES {
		uuid task_id PK
		uuid user_id PK
		string status
		string completion_status
		string review_status
	}
	TASK_SUBMISSIONS {
		uuid id PK
		uuid task_id
		uuid user_id
		string status
		string feedback
		date submitted_at
	}
	TASK_ATTACHMENTS {
		uuid id PK
		uuid task_id
		string file_name
		string mime_type
		bytes file_data
	}
	SUBMISSION_ATTACHMENTS {
		uuid id PK
		uuid submission_id
		uuid user_id
		string file_name
		bytes file_data
	}
	ATTENDANCE {
		uuid id PK
		uuid user_id
		date date
		date check_in
		date check_out
		string status
	}
	LEAVE_TYPES {
		uuid id PK
		string code UK
		string name
		decimal default_allocation_days
		boolean is_enabled
	}
	LEAVE_BALANCES {
		uuid id PK
		uuid user_id
		uuid leave_type_id
		decimal allocated_days
		decimal approved_days
		decimal pending_days
	}
	LEAVE_REQUESTS {
		uuid id PK
		uuid user_id
		string leave_type
		date start_date
		date end_date
		string status
		uuid reviewed_by
	}
	CERTIFICATE_TEMPLATES {
		uuid id PK
		string name
		string title
		string body
		uuid created_by
	}
	CERTIFICATES {
		uuid id PK
		uuid intern_id
		string title
		string status
		uuid approved_by
	}
	ONLINE_SESSIONS {
		uuid id PK
		string title
		date start_time
		integer duration_minutes
		uuid host_user_id
		string meeting_url
	}
	ONLINE_SESSION_PARTICIPANTS {
		uuid session_id PK
		uuid user_id PK
	}
	NOTIFICATIONS {
		uuid id PK
		uuid user_id
		string title
		string type
		boolean is_read
	}
	AUDIT_LOGS {
		uuid id PK
		uuid user_id
		string action
		string entity_type
		uuid entity_id
		json details
	}
	FEEDBACK {
		uuid id PK
		uuid intern_id
		uuid given_by
		integer rating
		string comments
	}

	ROLES ||--o{ USERS : assigned_role_name
	DEPARTMENTS ||--o{ TEAMS : contains
	DEPARTMENTS ||--o{ USERS : groups
	DEPARTMENTS ||--o{ INTERNS : groups
	TEAMS ||--o{ USERS : contains
	TEAMS ||--o{ INTERNS : groups
	USERS ||--o| INTERNS : has_profile
	USERS ||--o{ TASKS : creates
	TASKS ||--o{ TASK_ASSIGNEES : has
	USERS ||--o{ TASK_ASSIGNEES : receives
	TASKS ||--o{ TASK_SUBMISSIONS : receives
	USERS ||--o{ TASK_SUBMISSIONS : submits
	TASKS ||--o{ TASK_ATTACHMENTS : contains
	TASK_SUBMISSIONS ||--o{ SUBMISSION_ATTACHMENTS : contains
	USERS ||--o{ ATTENDANCE : records
	USERS ||--o{ LEAVE_REQUESTS : submits
	USERS ||--o{ LEAVE_BALANCES : owns
	LEAVE_TYPES ||--o{ LEAVE_BALANCES : allocates
	CERTIFICATE_TEMPLATES ||--o{ CERTIFICATES : produces
	USERS ||--o{ CERTIFICATES : receives
	USERS ||--o{ ONLINE_SESSIONS : hosts
	ONLINE_SESSIONS ||--o{ ONLINE_SESSION_PARTICIPANTS : invites
	USERS ||--o{ ONLINE_SESSION_PARTICIPANTS : attends
	USERS ||--o{ NOTIFICATIONS : receives
	USERS ||--o{ AUDIT_LOGS : performs
	USERS ||--o{ FEEDBACK : gives
	INTERNS ||--o{ FEEDBACK : receives
```

The diagram describes logical application relationships. Several tenant identifiers are maintained as UUID references by the application and query conventions even where the database definition does not declare a PostgreSQL foreign-key constraint.

## 47. Platform-to-Tenant Role Synchronization

```mermaid
sequenceDiagram
	actor PlatformAdmin as Platform Admin
	participant UI as Platform Administration
	participant API as Platform Role API
	participant PR as public.platform_roles
	participant Registry as public.companies
	participant TenantA as company_a.roles
	participant TenantB as company_b.roles
	participant CompanyAdmin as Company Admin

	PlatformAdmin->>UI: Create or edit default role
	UI->>API: Submit role definition
	API->>PR: Save global role
	API->>Registry: Load all active and registered companies
	loop Every company
		API->>TenantA: Upsert role with is_global=true
		API->>TenantB: Upsert role with is_global=true
	end
	API-->>UI: Return synchronized role result
	CompanyAdmin->>UI: Open company employee creation
	UI->>TenantA: Load company roles
	TenantA-->>UI: Global roles plus local company roles
	UI-->>CompanyAdmin: Show available roles
```

## 48. Company Role Ownership Rules

```mermaid
flowchart TD
	ROLE[Role record] --> ORIGIN{Where was it created?}
	ORIGIN -->|Platform Administration| GLOBAL[is_global = true]
	ORIGIN -->|Company Administration| LOCAL[is_global = false]
	GLOBAL --> ALL[Available in every company]
	ALL --> COMPANYASSIGN[Company Admin may assign]
	COMPANYASSIGN --> LOCK[Company Admin cannot edit or delete]
	GLOBAL --> PLATFORMCRUD[Platform Admin may edit or delete]
	LOCAL --> OWNER[Available only in owning company]
	OWNER --> LOCALCRUD[Owning Company Admin may edit or delete]
	LOCAL --> PLATFORMREAD[Platform Admin can view for oversight]
	PLATFORMREAD --> PLATFORMLOCK[Platform Admin cannot edit or delete]
	LOCALCRUD --> ASSIGNED{Assigned to users?}
	ASSIGNED -->|Yes| REASSIGN[Reassign users before deletion]
	ASSIGNED -->|No| DELETE[Delete local role]
```

## 49. Employee Permission Evaluation

```mermaid
flowchart TD
	PAGE[Employee requests a page] --> SESSION[Read authenticated user context]
	SESSION --> STATUS{Company and account active?}
	STATUS -- No --> LOGOUT[Reject request and end access]
	STATUS -- Yes --> ROLE[Read assigned role]
	ROLE --> DIRECT{Role grants access?}
	DIRECT -- Yes --> SHOW[Show page or action]
	DIRECT -- No --> PERMISSION[Check employee-specific permissions]
	PERMISSION --> ALLOWED{Required permission present?}
	ALLOWED -- Yes --> SHOW
	ALLOWED -- No --> HIDE[Hide navigation or action]
	HIDE --> SERVER[Server rejects direct unauthorized request]
	SHOW --> AUDIT{Sensitive administrative action?}
	AUDIT -- Yes --> RECORD[Record audit event]
	AUDIT -- No --> COMPLETE[Complete operation]
	RECORD --> COMPLETE
```

## 50. Data Lifecycle and Ownership

```mermaid
flowchart LR
	REG[Company registration] --> PUBLICDATA[Public company registry]
	PUBLICDATA --> TENANTCREATE[Create tenant schema]
	TENANTCREATE --> SETUP[Departments, teams, roles, and branding]
	SETUP --> USERS[Employees and interns]
	USERS --> WORK[Tasks, attendance, leave, sessions, certificates]
	WORK --> EVENTS[Notifications and audit events]
	EVENTS --> REPORTS[Analytics and administrative reports]
	PUBLICDATA --> REVIEW[Document review and company status]
	REVIEW --> ACTIVE[Active company operation]
	ACTIVE --> DEACTIVATE[Company deactivation]
	DEACTIVATE --> ACCESSBLOCK[Block tenant access]
	ACCESSBLOCK --> REACTIVATE[Company reactivation]
	REACTIVATE --> ACTIVE
```

## 51. System Design Quality Requirements

### Security

- Verify authentication before protected operations.
- Resolve and verify the tenant before tenant data access.
- Enforce permissions in backend handlers, not only in the interface.
- Recheck company and user active status for existing sessions.
- Keep platform administration routes separate from company routes.
- Prevent company role access across tenant boundaries.
- Keep platform-owned roles immutable from company administration.
- Record privileged actions in audit logs.

### Reliability

- Use clear status transitions for companies, accounts, tasks, leave, certificates, and sessions.
- Use database transactions for multi-step company lifecycle operations where required.
- Keep role synchronization idempotent so a repeated synchronization does not create duplicates.
- Prevent deletion of roles that are still assigned to users.
- Return clear errors when a company, user, role, or tenant record is unavailable.

### Scalability

- Keep tenant queries scoped to one company schema.
- Use indexes for user, task, assignment, attachment, and company lookup paths.
- Keep platform-wide reporting separate from tenant operational queries.
- Support multiple companies without sharing operational records between them.
- Allow additional permission values and company roles without changing the overall tenant model.

### Maintainability

- Keep business modules separated by route and frontend page.
- Keep authorization logic reusable through middleware and permission helpers.
- Keep role definitions centralized for platform defaults and tenant ownership.
- Keep product behavior documented in this guide; see `TECHNOLOGY.md` for the stack, runtime, and setup reference.

---

# Feature Updates and Operational Workflows

This section consolidates the application updates that were previously described in separate implementation notes. It is a product and behavior summary, not a claim that every manual QA checklist has been executed.

## Company Registration, Document Review, and Status Emails

- Company registration creates a pending company workspace, records submitted documents, prepares the tenant schema, and notifies platform administration.
- Platform administrators review submitted documents, add review notes, and set document states to `UNDER_REVIEW`, `VERIFIED`, `REJECTED`, or `REUPLOAD_REQUESTED`. Document version history records submissions and reviews.
- Document scanning/classification can provide OCR, structure, keyword, confidence, authenticity-risk, and image-quality signals. Results support human review; they do not replace an administrator's approval decision.
- Required documents must be verified before the company can be activated.
- Email notifications cover document verification, rejection/reupload requests, company activation, suspension/deactivation, and deletion. Rejection and company status emails can include the administrator's reason. Email delivery failures are logged and do not undo the underlying business operation.
- Company status values include `PENDING`, `ACTIVE`, `REJECTED`, `SUSPENDED`, and `DEACTIVATED`.

## Company Suspension and Reactivation

1. A Platform Admin suspends a company. The company status changes to `SUSPENDED`, tenant users are marked inactive, and a status email is attempted.
2. New sign-ins are rejected with a deactivation-specific response.
3. Existing sessions are rejected when the next authentication/session-validation request checks the company and user status. This is not a remote logout that occurs without another request.
4. Reactivation sets the company status to `ACTIVE` and attempts to enable tenant users, then sends an activation email.

The current reactivation behavior enables all tenant users. Review that behavior if individual accounts can be disabled for reasons unrelated to company suspension, so those accounts are not inadvertently re-enabled.

## Feedback

- Company administrators create feedback forms targeted to selected roles or individual active recipients in their company.
- Platform administrators manage company-targeted forms and review responses across companies.
- Interns, employees, and company administrators see forms assigned to them; a form leaves a recipient's pending queue after submission.
- Form definitions, assignments, responses, and audit events are stored centrally in PostgreSQL `public.feedback_*` tables.
- The `CREATE_FEEDBACK_FORM` and `VIEW_FEEDBACK_RESPONSES` permissions control the related actions, with authorization enforced by the API.

Key routes: `GET /api/feedback/assigned`, `POST /api/feedback/:assignmentId/submit`, `GET` and `POST /api/feedback/admin/forms`, `GET /api/feedback/admin/forms/:formId`, and `GET /api/feedback/targets`.

## Login Analytics and Online Presence

- Successful company and Platform Admin logins are recorded in centralized `public.login_activity` and `public.user_sessions` tables.
- Authenticated clients send a heartbeat every 30 seconds. A session is counted online while its last activity is within the two-minute online window.
- Platform administrators can view login totals, role and company breakdowns, recent sessions, geographic aggregates, and active users. Geography supports country, state, district, and city drill-downs with approximate map markers when coordinates are available.
- Approximate GeoIP lookup is optional and applies only to public client IP addresses. Configure `GEOIP_API_URL` as an HTTPS provider URL containing `{ip}`; `GEOIP_API_TOKEN` is optional. `TRUST_PROXY_HOPS` must match the exact trusted reverse-proxy hop count when applicable.
- Localhost and private network addresses cannot be geolocated. A provider's response shape, network access, rate limits, and proxy configuration can affect results. Raw IP display is disabled unless both `LOGIN_ANALYTICS_ALLOW_IP_VIEW=true` and `includeIp=true` are used by an authorized activity request.
- Login rows recorded before GeoIP is configured are not backfilled. Browser GPS is not requested.

Key routes: `GET /api/analytics/admin/overview`, `GET /api/analytics/admin/geo/country`, `GET /api/analytics/admin/geo/states`, `GET /api/analytics/admin/geo/states/:state/districts`, `GET /api/analytics/admin/geo/states/:state/cities`, `GET /api/analytics/admin/geo/districts/:district/cities`, `GET /api/analytics/admin/online-users`, and `POST /api/analytics/heartbeat`.

## Verification and Testing Notes

- Backend TypeScript compilation is available through `npm run build` in `backend`.
- Frontend production compilation is available through `npm run build` in `frontend`.
- The former implementation notes included manual QA checklists, some with unchecked items. Treat those as suggested test scenarios, not proof that end-to-end verification has passed.
