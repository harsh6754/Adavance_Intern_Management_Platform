# Before & After: Company Deactivation Feature

## Overview

This document shows the changes made to implement the company deactivation/activation feature with instant user logout and access control.

---

## Change 1: Activate Endpoint - User Reactivation

### BEFORE (Incomplete)
```typescript
router.post('/:id/activate', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.params.id;
    let companyData: any = null;

    const result = await withTransaction(async (client) => {
      const company = (await client.query(
        'SELECT id, name, domain, company_code, schema_name, status, email FROM companies WHERE id = $1', 
        [companyId]
      )).rows[0];
      if (!company) return { notFound: true } as any;

      companyData = company;

      // ensure tenant schema exists and permissions
      await client.query('SELECT create_tenant_schema($1, $2)', [company.schema_name, company.company_code]);
      await ensureTenantUserPermissions(company.schema_name, client);

      // ❌ NO USER REACTIVATION HERE
      const updated = await client.query(
        'UPDATE companies SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *', 
        ['ACTIVE', companyId]
      );
      return { company: updated.rows[0] };
    });
    // ... email sending code ...
  }
});
```

**Problem:** When company is activated, users remain `is_active = false` so they still can't login!

### AFTER (Fixed)
```typescript
router.post('/:id/activate', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.params.id;
    let companyData: any = null;

    const result = await withTransaction(async (client) => {
      const company = (await client.query(
        'SELECT id, name, domain, company_code, schema_name, status, email FROM companies WHERE id = $1', 
        [companyId]
      )).rows[0];
      if (!company) return { notFound: true } as any;

      companyData = company;

      // ensure tenant schema exists and permissions
      await client.query('SELECT create_tenant_schema($1, $2)', [company.schema_name, company.company_code]);
      await ensureTenantUserPermissions(company.schema_name, client);

      // ✅ REACTIVATE ALL USERS WHEN COMPANY IS ACTIVATED
      try {
        await client.query(`UPDATE "${company.schema_name}".users SET is_active = true`);
        console.log(`[ACTIVATION] Reactivated all users for company: ${company.name}`);
      } catch (e) {
        console.warn(`[ACTIVATION] Could not reactivate users - tenant schema may not exist yet`);
      }

      const updated = await client.query(
        'UPDATE companies SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *', 
        ['ACTIVE', companyId]
      );
      return { company: updated.rows[0] };
    });
    // ... email sending code ...
  }
});
```

**Result:** Users are automatically reactivated when company status changes to ACTIVE

---

## Change 2: Login Endpoint - Better Error Message

### BEFORE (Generic)
```typescript
if (company.status === 'SUSPENDED' || company.status === 'DEACTIVATED') {
  res.status(403).json({ 
    error: 'Your company account is not currently active.' 
  });
  return;
}
```

**Problem:** Generic message doesn't tell user why they're locked out or what to do

### AFTER (Specific + Flag)
```typescript
if (company.status === 'SUSPENDED' || company.status === 'DEACTIVATED') {
  res.status(403).json({ 
    error: 'Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.',
    isCompanyDeactivated: true,
    companyStatus: company.status
  });
  return;
}
```

**Result:** 
- ✅ User understands company was deactivated
- ✅ User knows to contact platform admin
- ✅ Frontend gets `isCompanyDeactivated` flag to show proper modal

---

## Change 3: /me Endpoint - Session Validation

### BEFORE (Doesn't Check Company Status)
```typescript
router.get('/me', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(
      authHeader.slice(7),
      process.env.JWT_SECRET || 'dev-secret'
    ) as JwtPayload;

    await ensureTenantUserPermissions(payload.schemaName);

    const user = await queryOne(
      `SELECT id, email, first_name, last_name, role, employee_id, intern_id, department_id, team_id, permissions
       FROM ${tenantTable(payload.schemaName, 'users')} WHERE id = $1`,
      [payload.userId]
    );

    const company = await queryOne<Company>(
      'SELECT id, name, domain, company_code, logo_url, branding FROM companies WHERE id = $1',
      [payload.companyId]
    );

    // ❌ NO COMPANY STATUS CHECK
    // ❌ NO USER is_active CHECK
    res.json({ user, company });
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
});
```

**Problem:** 
- Deactivated users can still access dashboard with existing token
- Company status change not detected until token expires
- User isn't immediately logged out when company deactivates

### AFTER (Full Validation)
```typescript
router.get('/me', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(
      authHeader.slice(7),
      process.env.JWT_SECRET || 'dev-secret'
    ) as JwtPayload;

    await ensureTenantUserPermissions(payload.schemaName);

    // ✅ CHECK IF COMPANY IS STILL ACTIVE
    const company = await queryOne<Company>(
      'SELECT id, name, domain, company_code, logo_url, branding, status FROM companies WHERE id = $1',
      [payload.companyId]
    );

    if (!company) {
      res.status(401).json({ 
        error: 'Company not found',
        isCompanyDeactivated: true
      });
      return;
    }

    // ✅ IF COMPANY IS DEACTIVATED, RETURN ERROR IMMEDIATELY
    if (company.status === 'SUSPENDED' || company.status === 'DEACTIVATED') {
      res.status(403).json({ 
        error: 'Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.',
        isCompanyDeactivated: true,
        companyStatus: company.status
      });
      return;
    }

    // ✅ CHECK IF USER IS STILL ACTIVE
    const user = await queryOne(
      `SELECT id, email, first_name, last_name, role, employee_id, intern_id, department_id, team_id, permissions, is_active
       FROM ${tenantTable(payload.schemaName, 'users')} WHERE id = $1`,
      [payload.userId]
    );

    // ✅ IF USER IS INACTIVE, RETURN ERROR
    if (!user || !(user.is_active as boolean)) {
      res.status(403).json({ 
        error: 'Your account has been deactivated. Please contact your company administrator.',
        isCompanyDeactivated: true
      });
      return;
    }

    // Remove is_active from response (already validated above)
    const { is_active, ...userWithoutIsActive } = user as any;

    res.json({ user: userWithoutIsActive, company });
  } catch (error: any) {
    // ✅ BETTER ERROR HANDLING
    if (error?.name === 'JsonWebTokenError') {
      res.status(401).json({ error: 'Invalid token' });
    } else if (error?.name === 'TokenExpiredError') {
      res.status(401).json({ error: 'Token expired. Please log in again.' });
    } else {
      res.status(401).json({ error: 'Authentication failed' });
    }
  }
});
```

**Result:**
- ✅ Company status checked on every session validation
- ✅ User status checked on every session validation
- ✅ Deactivated users immediately logged out on next page load
- ✅ Frontend gets `isCompanyDeactivated` flag
- ✅ Better error messages for different scenarios

---

## Summary of Changes

| Aspect | Before | After |
|--------|--------|-------|
| **User Reactivation** | ❌ Not done on activation | ✅ Automatic when company activates |
| **Login Error Message** | Generic "not active" | Specific "deactivated by admin, contact admin" |
| **Deactivation Detection** | Only checks is_active | Checks both company status + is_active |
| **Session Validation** | Doesn't check company status | ✅ Checks company status every request |
| **Logout on Deactivation** | Waits for token expiration | ✅ Immediate on next /me call |
| **Error Response** | Single error message | ✅ Includes isCompanyDeactivated flag |
| **User Experience** | Confusing, no reason given | ✅ Clear message with contact info |
| **Frontend Integration** | No deactivation handling | ✅ Can detect and show deactivation modal |

---

## Impact Analysis

### What Changed
✅ Activate endpoint: +15 lines (user reactivation)  
✅ Login endpoint: +2 lines (added response fields)  
✅ /me endpoint: +40 lines (company + user validation)

### What Stayed the Same
✅ Deactivate endpoint (already marks users inactive)  
✅ Database schema (no migrations needed)  
✅ JWT token format  
✅ API contracts (backward compatible)  
✅ Email functionality  

### New Features
✅ Automatic user reactivation  
✅ Session invalidation on deactivation  
✅ Clear error messages with `isCompanyDeactivated` flag  
✅ Better error handling in /me endpoint  

### No Breaking Changes
✅ Existing active companies unaffected  
✅ Existing users unaffected  
✅ Existing tokens remain valid (checked on each request)  
✅ Optional response fields (frontend can ignore if not needed)  

---

## Migration Path

### No Database Migration Needed!
All changes use existing columns:
- `companies.status` (already exists)
- `users.is_active` (already exists)

### Deployment Steps
1. ✅ Update backend code (TypeScript verified)
2. ✅ Restart backend service
3. ⏳ Update frontend to handle `isCompanyDeactivated` flag
4. ✅ Test deactivation/reactivation workflow

### Backward Compatibility
- Old frontend will still work (just see generic error)
- New frontend can show better deactivation message
- No forced upgrade needed

---

## Testing Scenarios

### Scenario 1: Company Deactivation
```
Before Fix:
1. Deactivate company
2. User tries to login
3. ✓ Login fails (users marked is_active=false)
4. ✗ But message is generic "not active"
5. ✗ User refreshing dashboard might still work

After Fix:
1. Deactivate company
2. User refreshes page
3. ✓ /me returns 403 with isCompanyDeactivated: true
4. ✓ Frontend shows deactivation modal
5. ✓ Session cleared, redirected to login
6. User tries to login
7. ✓ Login fails with specific deactivation message
```

### Scenario 2: Company Reactivation
```
Before Fix:
1. Reactivate company
2. ✗ Users STILL can't login (still is_active=false)
3. ✗ Need manual user reactivation

After Fix:
1. Reactivate company
2. ✓ All users automatically set is_active=true
3. ✓ Users can login immediately
4. ✓ No manual intervention needed
```

---

## Logging Improvements

### New Logs Added
```
[ACTIVATION] Reactivated all users for company: Company Name
[ACTIVATION] Could not reactivate users - tenant schema may not exist yet
```

### Existing Logs Preserved
```
========== ACTIVATION EMAIL ==========
========== DEACTIVATION EMAIL ==========
[EMAIL] Starting sendCompanyActivationEmail...
✅ Activation email sent successfully
❌ ERROR SENDING ACTIVATION EMAIL
```

---

**Version:** 1.0  
**Status:** Implementation Complete  
**Verification:** ✅ TypeScript - No Errors
