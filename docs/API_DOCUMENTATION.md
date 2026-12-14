# SHADENZA — API Documentation (`/api/v1`)

> **Implementation Status:** Models (`src/models/`) and Zod validators (`src/validators/`) are implemented. Express route modules (`src/routes/v1/*.routes.js`), controllers, services, auth middleware, token helpers, and email delivery are currently **Phase 1/2 stubs** (`501 Not Implemented`), except `GET /api/v1/health`.
> **Scope:** Internships only (`jobs` and `freelance` remain Coming Soon).

---

## 1. Base URL, Versioning & Response Envelopes

- **Base Prefix:** `/api/v1`
- **Pagination Defaults:** `page` (min `1`, default `1`), `limit` (`1..50`, default `10`).

### Standard Success Envelope (`ApiResponse`)
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Human-readable message",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 42,
    "totalPages": 5
  }
}
```
*(Note: `meta` is included only on paginated endpoints.)*

### Standard Error Envelope (`errorHandler`)
```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [
    {
      "path": "body.email",
      "message": "Invalid email address"
    }
  ]
}
```

### Health Check (`GET /api/v1/health`)
- **Implemented:** Yes (`src/routes/v1/index.js`)
- **Note:** Currently returns `{ success, message, data: { database, environment } }` without `statusCode` or `scope`. Returns `200` when MongoDB is connected, `503` when disconnected.

---

## 2. Authentication (`/api/v1/auth`)

> **Route Status:** Currently only `GET /api/v1/auth` (501 stub) is mounted in `auth.routes.js`. Below is the target contract aligned with `src/validators/auth.validator.js` and `src/models/User.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | `registerSchema` | Unified signup (`fullName`, `email`, `password`, `role`: `student` \| `organization`, `organizationName` required if `organization`) |
| `POST` | `/api/v1/auth/register/student` | Public | `registerStudentSchema` | `fullName`, `email`, `password`, optional `role: "student"` |
| `POST` | `/api/v1/auth/register/organization` | Public | `registerOrganizationSchema` | `fullName`, `email`, `password`, `organizationName`, optional `slug`, `industry`, `location`, `website`, `contactPhone`, `role: "organization"` |
| `POST` | `/api/v1/auth/verify-email` | Public | `verifyEmailSchema` | `email`, `otp` (6-digit `/^\d{6}$/`) |
| `POST` | `/api/v1/auth/resend-otp` | Public | `resendOtpSchema` | `email` |
| `POST` | `/api/v1/auth/login` | Public | `loginSchema` | `email`, `password` -> returns access token + `shadenza_refresh_token` HttpOnly cookie |
| `POST` | `/api/v1/auth/google` | Public | `googleAuthSchema` | `idToken`, optional `role` (`student` \| `organization`) |
| `POST` | `/api/v1/auth/refresh` | Cookie | `refreshTokenSchema` | Reads `shadenza_refresh_token` cookie (note: `User` model currently lacks `refreshTokenHash` field) |
| `POST` | `/api/v1/auth/logout` | Authenticated | — | Clears `shadenza_refresh_token` cookie |
| `GET` | `/api/v1/auth/me` | Authenticated | — | Returns current `User` (`fullName`, `email`, `role`, `accountStatus`, `isEmailVerified`, etc.) |
| `POST` | `/api/v1/auth/forgot-password` | Public | `forgotPasswordSchema` | `email` |
| `POST` | `/api/v1/auth/reset-password` | Public | `resetPasswordSchema` | Accepts either `{ token, newPassword }` OR `{ email, otp, newPassword }` |
| `POST` | `/api/v1/auth/change-password` | Authenticated | `changePasswordSchema` | `currentPassword`, `newPassword` |

---

## 3. Students (`/api/v1/students`)

> **Route Status:** Currently only `GET /api/v1/students` (501 stub) is mounted in `student.routes.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/students/profile` | Student | — | Returns `StudentProfile` (`user`, `headline`, `bio`, `university`, `degree`, `graduationYear`, `skills`, `resumeUrl`, `portfolioUrl`, `linkedinUrl`, `githubUrl`, `location`, `phone`; `resumePublicId` is hidden) |
| `PATCH` | `/api/v1/students/profile` | Student | `updateStudentProfileSchema` | Strict `.strict()` body; at least 1 field required |
| `GET` | `/api/v1/students/saved-internships` | Student | `listSavedInternshipsSchema` | Query: `page`, `limit` (`1..50`) |
| `POST` | `/api/v1/students/saved-internships/:internshipId` | Student | `savedInternshipParamSchema` | `internshipId` (MongoDB ObjectId) |
| `DELETE` | `/api/v1/students/saved-internships/:internshipId` | Student | `savedInternshipParamSchema` | `internshipId` (MongoDB ObjectId) |

---

## 4. Organizations (`/api/v1/organizations`)

> **Route Status:** Currently only `GET /api/v1/organizations` (501 stub) is mounted in `organization.routes.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/organizations/profile` | Organization | — | Returns `Organization` (`organizationName`, `slug`, `description`, `website`, `industry`, `companySize`, `location`, `logoUrl`, `contactEmail`, `contactPhone`, `status`, `rejectionReason`, `approvedAt`) |
| `PATCH` | `/api/v1/organizations/profile` | Organization | `updateOrganizationProfileSchema` | Strict body; at least 1 field required |
| `GET` | `/api/v1/organizations/verification-status` | Organization | — | Returns `status` (`pending` \| `approved` \| `rejected` \| `blocked`), `rejectionReason`, `approvedAt` |
| `GET` | `/api/v1/organizations/:id` | Public | `organizationIdParamSchema` | Validator exists (`params.id`); public organization profile lookup |

---

## 5. Internships (`/api/v1/internships`)

> **Route Status:** Currently only `GET /api/v1/internships` (501 stub) is mounted in `internship.routes.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/internships` | Public | `listInternshipsSchema` | Query: `page`, `limit`, `search`, `category`, `workMode` (`remote`\|`onsite`\|`hybrid`), `location`, `isPaid`, `skills`, `sort` (`newest`\|`oldest`\|`deadline`) |
| `GET` | `/api/v1/internships/:id` | Public | `internshipIdParamSchema` | Returns published internship belonging to an approved organization |
| `GET` | `/api/v1/internships/organization/mine` | Organization | `listMyInternshipsSchema` | Query: `page`, `limit`, `status`, `search` |
| `POST` | `/api/v1/internships` | Approved Organization | `createInternshipSchema` | Required: `title`, `description`, `category`, `workMode`, `durationMonths`, `applicationDeadline` (future date). Optional: `responsibilities[]`, `requirements[]`, `skills[]`, `location`, `stipend` (`isPaid`, `amount`, `currency`), `openings`, `status` (`draft` \| `pending_review`) |
| `PATCH` | `/api/v1/internships/:id` | Approved Organization | `updateInternshipSchema` | Partial update; `status` allowed: `draft` \| `pending_review` \| `paused` \| `closed` |
| `PATCH` | `/api/v1/internships/:id/status` | Approved Organization | `updateInternshipStatusSchema` | Body: `{ status }` (`draft` \| `pending_review` \| `paused` \| `closed`) |

---

## 6. Applications (`/api/v1/applications`)

> **Route Status:** Currently only `GET /api/v1/applications` (501 stub) is mounted in `application.routes.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/applications/internships/:internshipId` | Student | `createApplicationSchema` | Body: `resumeUrl` (required valid http/https URL), `coverNote` (optional) |
| `GET` | `/api/v1/applications/me` | Student | `listMyApplicationsSchema` | Query: `page`, `limit`, `status` (`applied` \| `shortlisted` \| `rejected` \| `selected`) |
| `GET` | `/api/v1/applications/internships/:internshipId` | Organization | `listInternshipApplicationsSchema` | Query: `page`, `limit`, `status` |
| `PATCH` | `/api/v1/applications/:applicationId/status` | Organization | `updateApplicationStatusSchema` | Body: `{ status }` (`shortlisted` \| `rejected` \| `selected`) |

---

## 7. Admin (`/api/v1/admin`)

> **Route Status:** Currently only `GET /api/v1/admin` (501 stub) is mounted in `admin.routes.js`.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/admin/users` | Admin | `listAdminUsersSchema` | Query: `page`, `limit`, `search`, `accountStatus` (`active`\|`blocked`), `isEmailVerified` (Note: previously documented as `/admin/students`) |
| `GET` | `/api/v1/admin/users/:userId` | Admin | *Missing validator* | Recommended for viewing single user details |
| `PATCH` | `/api/v1/admin/users/:userId/block` | Admin | `toggleUserBlockSchema` | Body: `accountStatus` (`active` \| `blocked`), optional `reason` |
| `GET` | `/api/v1/admin/organizations` | Admin | `listAdminOrganizationsSchema` | Query: `page`, `limit`, `status` (`pending`\|`approved`\|`rejected`\|`blocked`), `search` |
| `GET` | `/api/v1/admin/organizations/:orgId` | Admin | *Missing validator* | Recommended for viewing organization moderation detail |
| `PATCH` | `/api/v1/admin/organizations/:orgId/review` | Admin | `reviewOrganizationSchema` | Body: `status` (`approved`\|`rejected`\|`blocked`), `rejectionReason` (required when `rejected`) |
| `GET` | `/api/v1/admin/internships` | Admin | `listAdminInternshipsSchema` | Query: `page`, `limit`, `status`, `search` |
| `GET` | `/api/v1/admin/internships/:internshipId` | Admin | *Missing validator* | Recommended for viewing internship moderation detail |
| `PATCH` | `/api/v1/admin/internships/:internshipId/moderate` | Admin | `moderateInternshipSchema` | Body: `status` (`published`\|`rejected`\|`paused`\|`closed`), `rejectionReason` (required when `rejected`) |
| `GET` | `/api/v1/admin/reports` | Admin | `listAdminReportsSchema` | Query: `page`, `limit`, `status` (`open`\|`reviewed`\|`resolved`\|`dismissed`), `targetType` (`internship`\|`organization`) |
| `PATCH` | `/api/v1/admin/reports/:reportId` | Admin | `resolveReportSchema` | Body: `status` (`reviewed`\|`resolved`\|`dismissed`), optional `resolutionNote` |
| `GET` | `/api/v1/admin/settings` | Admin | *No validator* | Lists `PlatformSetting` entries |
| `PATCH` | `/api/v1/admin/settings` | Admin | `updatePlatformSettingsSchema` | Body: `{ key, value, description?, isPublic? }` (single key upsert) |
| `GET` | `/api/v1/admin/analytics` | Admin | *No validator* | Platform analytics summary |
| `GET` | `/api/v1/admin/audit-logs` | Admin | `listAuditLogsSchema` | Query: `page`, `limit`, `action`, `targetType`, `adminId` |

---

## 8. Notifications (`/api/v1/notifications`) & Reports (`/api/v1/reports`)

> **Route Status:** Both routers currently mount only `GET /` (501 stub). `notification.validator.js` does not exist yet.

| Method | Endpoint | Access | Validator Schema | Notes / Payload Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/notifications` | Authenticated | *Missing validator* | List own notifications (`type`, `title`, `message`, `isRead`, `readAt`, `metadata`) |
| `PATCH` | `/api/v1/notifications/:id/read` | Authenticated | *Missing validator* | Mark single notification as read |
| `PATCH` | `/api/v1/notifications/read-all` | Authenticated | *Missing validator* | Mark all notifications as read |
| `POST` | `/api/v1/reports` | Authenticated | `createReportSchema` | Body: `targetType` (`internship`\|`organization`), `targetId`, `reason`, optional `description` |

---

## 9. Missing Workflows (Uploads & Email)

- **File Uploads (Resume PDF / Organization Logo):** No upload middleware (`multer`), Cloudinary SDK, or upload/signed-URL routes exist yet. Models and validators currently accept `resumeUrl` / `logoUrl` as `http`/`https` URLs.
- **Transactional Emails:** `src/config/mailer.js` configures Nodemailer, but `src/services/email.service.js` is a stub (`sendSafe` only logs a warning). Email templates and sending logic for 6-digit OTP verification, password reset, organization review, and application status updates are pending.
