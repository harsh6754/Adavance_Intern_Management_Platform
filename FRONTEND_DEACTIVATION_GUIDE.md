# Frontend Implementation Guide: Company Deactivation Feature

## Overview

The backend now supports immediate company deactivation that logs out all users. The frontend needs to:

1. Detect deactivation via new `isCompanyDeactivated` flag in error responses
2. Show a clear message to users
3. Clear the session and redirect to login

---

## Implementation Steps

### Step 1: Update Auth Context/Store

Modify your authentication hook/context to handle deactivation:

```typescript
// lib/auth-context.tsx or similar

async function validateSession() {
  try {
    const response = await api.get('/auth/me');
    // Session is valid, user can continue
    return response.data;
  } catch (error: any) {
    // Check if company was deactivated
    if (error.response?.data?.isCompanyDeactivated) {
      // Store deactivation info
      setDeactivationError({
        message: error.response.data.error,
        companyStatus: error.response.data.companyStatus
      });
      // Clear auth
      clearAuth();
      return null;
    }
    
    // Handle other errors
    if (error.response?.status === 401) {
      // Token expired
      clearAuth();
    }
    throw error;
  }
}
```

### Step 2: Update Login Error Handling

```typescript
// In login function/component

async function handleLogin(email: string, password: string) {
  try {
    const response = await api.post('/auth/login', {
      loginId: email,
      password
    });
    
    setToken(response.data.token);
    setUser(response.data.user);
    setCompany(response.data.company);
    // Navigate to dashboard
    navigate('/dashboard');
    
  } catch (error: any) {
    // Check for company deactivation
    if (error.response?.data?.isCompanyDeactivated) {
      // Show deactivation modal instead of generic error
      showDeactivationModal({
        message: error.response.data.error,
        companyStatus: error.response.data.companyStatus
      });
    } else if (error.response?.status === 403) {
      // Other 403 errors (pending, rejected)
      showError(error.response.data.error);
    } else {
      // Generic login error
      showError('Invalid email or password');
    }
  }
}
```

### Step 3: Create Deactivation Modal Component

```tsx
// components/DeactivationModal.tsx

import React from 'react';

interface DeactivationModalProps {
  isOpen: boolean;
  message: string;
  companyStatus?: string;
  onClose: () => void;
  onContactSupport?: () => void;
}

export function DeactivationModal({
  isOpen,
  message,
  companyStatus,
  onClose,
  onContactSupport
}: DeactivationModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-lg max-w-md w-full mx-4">
        {/* Header */}
        <div className="bg-red-50 border-b border-red-200 px-6 py-4 flex items-center gap-3">
          <div className="text-red-600 text-2xl">⚠️</div>
          <h2 className="text-lg font-bold text-red-900">
            Company Account Deactivated
          </h2>
        </div>

        {/* Body */}
        <div className="px-6 py-4">
          <p className="text-gray-700 mb-4">
            {message}
          </p>
          
          {companyStatus && (
            <div className="bg-gray-100 border border-gray-300 rounded px-3 py-2 mb-4">
              <span className="text-sm text-gray-600">
                <strong>Status:</strong> {companyStatus}
              </span>
            </div>
          )}

          <div className="bg-blue-50 border border-blue-200 rounded px-3 py-2 mb-4">
            <p className="text-sm text-blue-900">
              💡 <strong>Next Steps:</strong> Contact the platform administrator 
              to request account reactivation.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-gray-50 border-t border-gray-200 px-6 py-4 flex gap-3 justify-end">
          <button
            onClick={onContactSupport}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
          >
            Contact Support
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-300 text-gray-800 rounded hover:bg-gray-400 transition"
          >
            Exit
          </button>
        </div>
      </div>
    </div>
  );
}
```

### Step 4: Update App Root Layout

Add deactivation checking to your main app layout:

```tsx
// src/app/layout.tsx or main App component

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeactivationModal } from '@/components/DeactivationModal';
import { useAuth } from '@/lib/auth-context';

export default function RootLayout({ children }) {
  const navigate = useNavigate();
  const { user, logout, token } = useAuth();
  const [deactivation, setDeactivation] = useState<{
    isOpen: boolean;
    message: string;
    companyStatus?: string;
  }>({
    isOpen: false,
    message: ''
  });

  // Validate session on mount and periodically
  useEffect(() => {
    if (!token) return;

    const validateSession = async () => {
      try {
        const response = await fetch('/api/auth/me', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (!response.ok) {
          const data = await response.json();
          
          // Check for company deactivation
          if (data.isCompanyDeactivated) {
            setDeactivation({
              isOpen: true,
              message: data.error,
              companyStatus: data.companyStatus
            });
            logout();
            navigate('/login');
            return;
          }
        }
      } catch (error) {
        console.error('Session validation failed:', error);
      }
    };

    // Check on mount
    validateSession();

    // Check every 5 minutes
    const interval = setInterval(validateSession, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [token, logout, navigate]);

  return (
    <>
      {children}
      <DeactivationModal
        isOpen={deactivation.isOpen}
        message={deactivation.message}
        companyStatus={deactivation.companyStatus}
        onClose={() => setDeactivation({ ...deactivation, isOpen: false })}
        onContactSupport={() => {
          // Open support contact form or email
          window.location.href = `mailto:${process.env.REACT_APP_SUPPORT_EMAIL}`;
        }}
      />
    </>
  );
}
```

### Step 5: Update Protected Routes

Optionally add a route guard:

```tsx
// components/ProtectedRoute.tsx

import { ReactNode } from 'react';
import { useAuth } from '@/lib/auth-context';
import { Navigate } from 'react-router-dom';

interface ProtectedRouteProps {
  children: ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { token, user } = useAuth();

  if (!token || !user) {
    return <Navigate to="/login" />;
  }

  return <>{children}</>;
}
```

---

## Error Response Examples

### Login Error (Company Deactivated)
```json
{
  "error": "Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.",
  "isCompanyDeactivated": true,
  "companyStatus": "SUSPENDED"
}
```

### /me Endpoint Error (Session Invalid Due to Deactivation)
```json
{
  "error": "Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.",
  "isCompanyDeactivated": true,
  "companyStatus": "SUSPENDED"
}
```

### User Account Deactivated (Rare)
```json
{
  "error": "Your account has been deactivated. Please contact your company administrator.",
  "isCompanyDeactivated": true
}
```

---

## UI/UX Recommendations

### Deactivation Modal

When user sees deactivation message, show:

```
┌──────────────────────────────────────────────────────┐
│ ⚠️  Company Account Deactivated                      │
├──────────────────────────────────────────────────────┤
│                                                      │
│ Your company account has been deactivated by the    │
│ platform administrator.                             │
│                                                      │
│ Please contact the platform administrator to        │
│ reactivate your account.                            │
│                                                      │
│ Status: SUSPENDED                                    │
│                                                      │
│ 💡 Next Steps: Contact support@platform.com to      │
│    request account reactivation.                     │
│                                                      │
├──────────────────────────────────────────────────────┤
│                   [Contact Support] [Exit]          │
└──────────────────────────────────────────────────────┘
```

### Login Page Error

Show error in red banner:

```
┌──────────────────────────────────────────────────────┐
│ ❌ Company Account Deactivated                       │
│                                                      │
│ Your company account has been deactivated by the    │
│ platform administrator. Please contact the          │
│ platform administrator to reactivate your account.  │
│                                                      │
│ [Contact Support]                                    │
└──────────────────────────────────────────────────────┘
```

---

## Testing Checklist

**Setup:**
- [ ] Login as regular company user
- [ ] Verify dashboard loads

**Deactivation Test:**
- [ ] In another window, login as platform admin
- [ ] Deactivate the company
- [ ] In user window, refresh page
- [ ] Verify: Session is cleared
- [ ] Verify: Redirected to login
- [ ] Verify: Deactivation modal shows
- [ ] Try to login: See deactivation message

**Reactivation Test:**
- [ ] In admin window, reactivate company
- [ ] In user window, try to login
- [ ] Verify: Login succeeds
- [ ] Verify: Dashboard loads
- [ ] Verify: User can access all features

---

## API Endpoints Summary

### Login
```
POST /api/auth/login
Input: { loginId, password }
Errors: May return isCompanyDeactivated: true
```

### Current User
```
GET /api/auth/me
Headers: Authorization: Bearer <token>
Errors: May return 403 with isCompanyDeactivated: true if company deactivated
```

### Deactivate Company (Admin Only)
```
POST /api/company/:id/deactivate
Headers: Authorization: Bearer <admin-token>
Input: { reason?: string }
Effect: All users of company logged out on next /me call
```

### Activate Company (Admin Only)
```
POST /api/company/:id/activate
Headers: Authorization: Bearer <admin-token>
Effect: All users reactivated, can login immediately
```

---

## Troubleshooting

### Users Still See Dashboard After Deactivation
- Make sure `/me` endpoint is called on page load
- Add validation on critical page components
- Force refresh of auth context

### Deactivation Modal Not Showing
- Check browser console for errors
- Verify `isCompanyDeactivated` field in error response
- Ensure modal component is rendered in app root

### Users Can't Login After Reactivation
- Wait 5-10 seconds and try again
- Clear browser cache/cookies
- Verify in browser Network tab that /auth/me returns user data

---

**Version:** 1.0  
**Last Updated:** 2026-09-01  
**Status:** Ready for Frontend Integration
