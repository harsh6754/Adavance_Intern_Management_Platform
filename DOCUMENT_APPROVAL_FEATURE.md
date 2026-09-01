# Document Approval & Company Status Change Email Notifications Feature

## Overview

This feature implements automated email notifications for all document approval/rejection events and company status changes (activation, deactivation, deletion). Companies receive detailed emails with reasons for decisions directly to their registered email address.

---

## 📋 Feature Summary

### Implemented Scenarios

| Scenario | Trigger | Email Recipient | Content |
|----------|---------|-----------------|---------|
| **Document Approved** | Platform admin sets document status to `VERIFIED` | Company registered email | Approval confirmation + document details |
| **Document Rejected** | Platform admin sets document status to `REJECTED` or `REUPLOAD_REQUESTED` | Company registered email | Rejection reason + action required message |
| **Company Activated** | Platform admin activates company via `/api/company/:id/activate` | Company registered email | Activation confirmation + portal access link |
| **Company Deactivated** | Platform admin deactivates company via `/api/company/:id/deactivate` | Company registered email | Deactivation notice + reason provided by admin |
| **Company Deleted** | Platform admin deletes company via `DELETE /api/company/:id` | Company registered email | Deletion notice + reason provided by admin |

---

## 🔧 Implementation Details

### 1. Email Functions Added (backend/src/utils/email.ts)

#### `sendDocumentApprovalEmail()`
Sends approval notification when a document is marked as VERIFIED.

```typescript
await sendDocumentApprovalEmail(
  companyEmail: string,
  companyName: string,
  documentName: string
): Promise<void>
```

**Email Content:**
- ✓ Green-themed approval message
- Document name and company details
- Confirmation of verification
- Status indicator

---

#### `sendDocumentRejectionEmail()`
Sends rejection/reupload notification with detailed reason.

```typescript
await sendDocumentRejectionEmail(
  companyEmail: string,
  companyName: string,
  documentName: string,
  reason?: string  // Platform admin's review notes
): Promise<void>
```

**Email Content:**
- ⚠️ Red/orange-themed notice
- Document name and rejection status
- **Detailed reason box** highlighting the specific rejection reason
- Instructions to resubmit
- Support contact information

---

#### `sendCompanyActivationEmail()`
Sends activation confirmation with portal access link.

```typescript
await sendCompanyActivationEmail(
  companyEmail: string,
  companyName: string,
  portalUrl: string
): Promise<void>
```

**Email Content:**
- ✓ Green-themed congratulations message
- Confirmation that all documents verified
- Direct link to company dashboard
- Welcome message

---

#### `sendCompanyDeactivationEmail()`
Sends deactivation notice with reason provided by platform admin.

```typescript
await sendCompanyDeactivationEmail(
  companyEmail: string,
  companyName: string,
  reason?: string  // Why the company was deactivated
): Promise<void>
```

**Email Content:**
- ⚠️ Red-themed deactivation notice
- Clear statement that access is suspended
- **Reason section** explaining why (if provided)
- Note that employees cannot log in
- Support escalation guidance

---

#### `sendCompanyDeletedEmail()`
Sends permanent deletion notice with reason.

```typescript
await sendCompanyDeletedEmail(
  companyEmail: string,
  companyName: string,
  reason?: string  // Why the company was deleted
): Promise<void>
```

**Email Content:**
- ⚠️ Dark-red themed permanent deletion notice
- **Reason section** explaining the deletion (if provided)
- Warning that all data has been permanently removed
- Escalation contact information

---

### 2. API Endpoints Updated

#### Document Status Endpoint
**Route:** `PATCH /api/company/:domain/documents/:documentId/status`
**Updated By:** Added automatic email notifications

```typescript
// Request body
{
  "status": "VERIFIED" | "REJECTED" | "REUPLOAD_REQUESTED",
  "reviewNotes": "Detailed feedback (optional but recommended for rejections)"
}
```

**Behavior:**
- When `status = "VERIFIED"` → Sends `sendDocumentApprovalEmail()`
- When `status = "REJECTED"` or `"REUPLOAD_REQUESTED"` → Sends `sendDocumentRejectionEmail()`
- `reviewNotes` are included in the rejection email

**Example:**
```bash
curl -X PATCH http://localhost:3000/api/company/acme/documents/doc-123/status \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "REJECTED",
    "reviewNotes": "The GST certificate appears to be expired. Please submit a current GST certificate."
  }'
```

---

#### Company Activation Endpoint
**Route:** `POST /api/company/:id/activate`
**Updated By:** Added email notification on successful activation

```typescript
// No request body required
// Email sent automatically to company.email
```

**Behavior:**
- Activates company status to `ACTIVE`
- Sends activation email with portal URL
- Portal URL is automatically built based on company domain

**Example:**
```bash
curl -X POST http://localhost:3000/api/company/12345/activate \
  -H "Authorization: Bearer <token>"
```

---

#### Company Deactivation Endpoint
**Route:** `POST /api/company/:id/deactivate`
**Updated By:** Added `reason` parameter and email notification

```typescript
// Request body (optional)
{
  "reason": "Policy violation - unauthorized employee access detected"
}
```

**Behavior:**
- Deactivates company to `SUSPENDED` status
- Marks all tenant users as `is_active = false` (prevents login)
- Sends deactivation email with reason (if provided)

**Example:**
```bash
curl -X POST http://localhost:3000/api/company/12345/deactivate \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Non-payment of subscription fees for 3 months"
  }'
```

---

#### Company Deletion Endpoint
**Route:** `DELETE /api/company/:id`
**Updated By:** Added `reason` parameter and email notification

```typescript
// Request body (optional)
{
  "reason": "Company requested account termination and data deletion"
}
```

**Behavior:**
- Drops company tenant schema (all data)
- Deletes company record from master database
- Sends deletion email with reason (if provided)
- **⚠️ WARNING: This action is permanent and irreversible**

**Example:**
```bash
curl -X DELETE http://localhost:3000/api/company/12345 \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Company request for account closure and data deletion as per GDPR"
  }'
```

---

## 🎨 Email Template Features

All emails follow the same professional design pattern:

### Common Elements
- **Responsive Design:** 600px max-width, mobile-friendly
- **Color Coding:**
  - ✓ Green (#27ae60) for approvals and activations
  - ⚠️ Orange (#ffc107) for reasons/explanations
  - ❌ Red (#e74c3c) for rejections and deactivations
  - 🔴 Dark Red (#c0392b) for permanent deletions
- **Professional Headers:** Styled with borders and color-coded themes
- **Action Buttons:** CTAs with portal links (where applicable)
- **Footers:** Standard disclaimer and no-reply notice
- **Accessibility:** Proper semantic HTML, contrast ratios

### Reason Boxes
When a reason is provided (rejection, deactivation, deletion), it appears in a highlighted box:
```html
<div class="reason-box">
  <strong>Reason for [Action]:</strong><br/>
  {Admin-provided reason}
</div>
```

---

## 🔐 Security & Error Handling

### Email Sending
- **Non-blocking:** Email failures don't prevent the API operation from succeeding
- **Logging:** All email send attempts logged to console for debugging
- **Error Handling:** Wrapped in try-catch to prevent crashing
- **Configuration:** Uses existing email setup (SMTP or Gmail)

### Request Validation
- Reason parameters are optional but strongly recommended
- HTML-escaped in emails to prevent XSS
- Maximum lengths enforced at database level
- Authentication required (Platform Admin role)

### Email Configuration
Uses environment variables set in `.env`:
```
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=your-app-password
ADMIN_EMAIL_ADDRESS=admin@dashboard.com
ADMIN_PORTAL_URL=http://localhost:3000
```

Or SMTP configuration:
```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=sender@example.com
SMTP_PASSWORD=password
SMTP_SECURE=false
```

---

## 📊 Usage Flow

### Document Approval Workflow
```
1. Company uploads document via POST /api/company/:domain/documents
2. Platform admin reviews at GET /api/company/:domain/documents
3. Platform admin scans document (optional) POST /api/company/:domain/documents/:id/scan
4. Platform admin updates status PATCH /api/company/:domain/documents/:id/status
   ├─ If VERIFIED → sendDocumentApprovalEmail()
   └─ If REJECTED → sendDocumentRejectionEmail(reason)
5. Company receives email
   ├─ Approval: Confirmation, continue with other documents
   └─ Rejection: Fix issues based on reason, reupload
```

### Company Activation Workflow
```
1. All required documents marked VERIFIED
2. Platform admin activates PATCH /api/company/:domain/status (status=ACTIVE)
   or POST /api/company/:id/activate
3. sendCompanyActivationEmail() sent
4. Company receives email with dashboard link
5. Company can now use platform
```

### Company Deactivation Workflow
```
1. Platform admin decides to deactivate
2. POST /api/company/:id/deactivate with reason
3. Company status → SUSPENDED
4. All tenant users → is_active = false
5. sendCompanyDeactivationEmail(reason) sent
6. Company receives email with deactivation reason
7. Employees cannot log in
```

### Company Deletion Workflow
```
1. Platform admin decides to delete
2. DELETE /api/company/:id with reason
3. Tenant schema → DROPPED (all data deleted)
4. Company record → DELETED
5. sendCompanyDeletedEmail(reason) sent
6. Company receives email with deletion confirmation
```

---

## 🧪 Testing

### Manual Testing Checklist

**1. Test Document Approval**
```bash
# 1. Get a document ID
curl -X GET http://localhost:3000/api/company/test-domain/documents \
  -H "Authorization: Bearer <admin-token>"

# 2. Approve it
curl -X PATCH http://localhost:3000/api/company/test-domain/documents/{doc-id}/status \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "VERIFIED",
    "reviewNotes": "Document verified successfully"
  }'

# 3. Check email inbox for approval notification
```

**2. Test Document Rejection**
```bash
curl -X PATCH http://localhost:3000/api/company/test-domain/documents/{doc-id}/status \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "REJECTED",
    "reviewNotes": "Certificate appears to be expired. Please submit a valid certificate dated within the last 12 months."
  }'

# Check email for rejection with reason
```

**3. Test Company Activation**
```bash
curl -X POST http://localhost:3000/api/company/{company-id}/activate \
  -H "Authorization: Bearer <admin-token>"

# Check company email for activation confirmation
```

**4. Test Company Deactivation**
```bash
curl -X POST http://localhost:3000/api/company/{company-id}/deactivate \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Violation of service terms - unauthorized API access detected"
  }'

# Check company email for deactivation notice
```

**5. Test Company Deletion**
```bash
curl -X DELETE http://localhost:3000/api/company/{company-id} \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Company requested permanent account deletion per GDPR requirements"
  }'

# Check company email for deletion confirmation
```

---

## 📝 Environment Setup

Add to your `.env` file:

```env
# Email Service Configuration
EMAIL_SERVICE=gmail  # or custom SMTP
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=your-app-password
EMAIL_FROM=noreply@dashboard.com

# OR for SMTP:
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password
SMTP_SECURE=false

# Admin Configuration
ADMIN_EMAIL_ADDRESS=admin@yourdomain.com
ADMIN_PORTAL_URL=http://localhost:3000
APP_NAME=Advanced Intern Employee Dashboard
```

---

## 🚀 Deployment Notes

1. **Email Service:** Ensure your email service is properly configured before deployment
2. **Port 587/465:** Firewall must allow outbound email
3. **Domain/SPF/DKIM:** Configure DNS records for deliverability
4. **Testing:** Use staging environment to test emails first
5. **Rate Limiting:** Consider implementing rate limiting for email sends
6. **Logging:** Monitor email failures in application logs

---

## 🐛 Troubleshooting

### Emails Not Sending
1. Check email configuration in `.env`
2. Verify EMAIL_USER has "Less secure app access" enabled (Gmail)
3. Check application logs for SMTP errors
4. Test SMTP credentials manually: `telnet smtp.gmail.com 587`

### Emails Going to Spam
1. Add `EMAIL_FROM` to match sender domain
2. Set up SPF, DKIM, DMARC records
3. Use branded domain instead of Gmail for SMTP
4. Test with mail server tools: MXToolbox

### Wrong Email Address
1. Verify `company.email` field is populated correctly
2. Check email during company registration
3. Update company email via admin dashboard if needed

---

## 📚 Related Files

- [backend/src/utils/email.ts](backend/src/utils/email.ts) - Email functions
- [backend/src/routes/company.ts](backend/src/routes/company.ts) - Updated endpoints
- [backend/.env.example](backend/.env.example) - Environment variables

---

## ✅ Feature Checklist

- [x] Document approval email
- [x] Document rejection email with reason
- [x] Company activation email
- [x] Company deactivation email with reason
- [x] Company deletion email with reason
- [x] Professional HTML email templates
- [x] Reason boxes for contextual information
- [x] Error handling (non-blocking email failures)
- [x] Proper logging
- [x] No compilation errors
- [x] Ready for production deployment

---

## 🎯 Future Enhancements

- [ ] Email templates customizable via admin dashboard
- [ ] Bulk document approval with single email per company
- [ ] Email scheduling (send at specific time)
- [ ] Email delivery tracking
- [ ] Multiple recipient addresses per company
- [ ] SMS notifications as fallback
- [ ] Notification preferences in company profile
- [ ] Email template versioning and A/B testing

---

**Version:** 1.0  
**Last Updated:** 2026-09-01  
**Status:** ✅ Production Ready
