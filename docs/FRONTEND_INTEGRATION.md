# SHADENZA — Frontend Integration Guide (Next.js)

> **API Base Prefix:** `/api/v1`
> **Architecture:** Next.js (Frontend only) + Node.js/Express (Backend API at `/api/v1`).
> **Current Scope:** Internships only (`jobs` and `freelance` remain Coming Soon).

---

## 1. Current Backend Implementation Status

- **Implemented:** Express app setup, CORS, Helmet, rate limiting, NoSQL sanitization, error handling, all 10 Mongoose models (`src/models/`), all 8 Zod validator files (`src/validators/`), and `GET /api/v1/health`.
- **Pending (501 / 404 Stubs):** Route handlers (`src/routes/v1/*.routes.js` only mount `GET /`), controllers, services, `authenticate` middleware, JWT token helpers (`src/utils/tokens.js`), transactional email templates (`src/services/email.service.js`), and file upload endpoints.

---

## 2. CORS & Authentication Cookies

- **CORS Allowlist:** Controlled strictly by `CORS_ORIGINS` (comma-separated, defaults to `http://localhost:3000`). Note that `FRONTEND_URL` is **not** automatically added to `CORS_ORIGINS`; both must include the Next.js origin.
- **Credentials:** `credentials: true` is enabled on Express CORS. All browser requests that set or send the refresh cookie **must** use `credentials: 'include'` (`fetch`) or `withCredentials: true` (`axios`).
- **Allowed Headers & Methods:** `Content-Type`, `Authorization` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`.
- **Access Token:** Short-lived JWT (`15m` default) sent in `Authorization: Bearer <accessToken>` header.
- **Refresh Cookie:** Named `shadenza_refresh_token` (`HttpOnly`, path `/api/v1/auth`, `secure: Boolean(COOKIE_SECURE)`, `sameSite: COOKIE_SAME_SITE || 'lax'`).
  - **Production Cross-Origin Note:** If Next.js and Express run on different domains in production, set `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none`.
  - **Known Gap:** `.env.example` lists `COOKIE_DOMAIN`, but `src/config/env.js` and `src/utils/cookies.js` do not read or apply `COOKIE_DOMAIN`. Also, `User` schema does not yet store `refreshTokenHash`.

---

## 3. Standard Response & Error Format

### Success Envelope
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
*(Paginated endpoints use `page >= 1` and `limit` between `1` and `50`, default `10`.)*

### Error Envelope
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
*(Health check `GET /api/v1/health` currently omits `statusCode` and `scope` in its JSON body.)*

---

## 4. Field & Status Mappings (Frontend <-> Backend Alignment)

Use the exact field names and enum values enforced by Mongoose models and Zod `.strict()` validators (unknown fields are rejected with `400 Validation failed`):

| Entity | Field / Status | Exact Backend Values / Shape |
| --- | --- | --- |
| **User** | Name & Status | `fullName` (not `name`), `accountStatus`: `'active' \| 'blocked'` (not `isBlocked` boolean) |
| **User** | Role | `role`: `'student' \| 'organization' \| 'admin'` (public signup allows `'student' \| 'organization'` only) |
| **Organization** | Name & Contact | `organizationName` (not `name`), `companySize`, `contactPhone`, `contactEmail`, `logoUrl` |
| **Organization** | Status | `status` (not `verificationStatus`): `'pending' \| 'approved' \| 'rejected' \| 'blocked'` *(note: `organizationStatus.js` constant only lists `pending`, `approved`, `rejected`; `Organization.js` & `admin.validator.js` also include `blocked`)* |
| **Internship** | Status | `draft` \| `pending_review` \| `published` \| `paused` \| `closed` \| `rejected` |
| **Internship** | Org Transitions | Create: `draft` \| `pending_review`; Update: `draft` \| `pending_review` \| `paused` \| `closed` |
| **Internship** | Admin Transitions | Moderate: `published` \| `rejected` \| `paused` \| `closed` (`rejectionReason` required if `rejected`) |
| **Internship** | Work Mode & Stipend | `workMode`: `'remote' \| 'onsite' \| 'hybrid'`; `stipend`: `{ isPaid, amount, currency }` |
| **Application** | Status | `applied` \| `shortlisted` \| `rejected` \| `selected` (Org can update to `shortlisted` \| `rejected` \| `selected`) |
| **Application** | Resume | `resumeUrl` is **required** (valid `http`/`https` URL) on apply |
| **Report** | Status & Target | `targetType`: `'internship' \| 'organization'`; `status`: `'open' \| 'reviewed' \| 'resolved' \| 'dismissed'` |
| **Notification** | Type & Read | `type`: `'application_status' \| 'new_application' \| 'organization_status' \| 'internship_status' \| 'report_update' \| 'system'`; `isRead`, `readAt` |

---

## 5. Endpoint Modules (`/api/v1/*`)

- **Health:** `GET /api/v1/health` *(active)*
- **Auth (`/api/v1/auth`):**
  - `POST /register`, `POST /register/student`, `POST /register/organization`
  - `POST /verify-email` (`email`, 6-digit `otp`), `POST /resend-otp` (`email`)
  - `POST /login`, `POST /google`, `POST /refresh`, `POST /logout`, `GET /me`
  - `POST /forgot-password`, `POST /reset-password` (`{ token, newPassword }` or `{ email, otp, newPassword }`), `POST /change-password`
- **Students (`/api/v1/students`):**
  - `GET /profile`, `PATCH /profile`
  - `GET /saved-internships`, `POST /saved-internships/:internshipId`, `DELETE /saved-internships/:internshipId`
- **Organizations (`/api/v1/organizations`):**
  - `GET /profile`, `PATCH /profile`, `GET /verification-status`, `GET /:id` *(public profile)*
- **Internships (`/api/v1/internships`):**
  - `GET /`, `GET /:id`, `GET /organization/mine`, `POST /`, `PATCH /:id`, `PATCH /:id/status`
- **Applications (`/api/v1/applications`):**
  - `POST /internships/:internshipId`, `GET /me`, `GET /internships/:internshipId`, `PATCH /:applicationId/status`
- **Admin (`/api/v1/admin`):**
  - `GET /users` *(validator: `listAdminUsersSchema`)*, `GET /users/:userId`, `PATCH /users/:userId/block`
  - `GET /organizations`, `GET /organizations/:orgId`, `PATCH /organizations/:orgId/review`
  - `GET /internships`, `GET /internships/:internshipId`, `PATCH /internships/:internshipId/moderate`
  - `GET /reports`, `PATCH /reports/:reportId`
  - `GET /settings`, `PATCH /settings` *(single `{ key, value, description?, isPublic? }` upsert)*
  - `GET /analytics`, `GET /audit-logs`
- **Notifications (`/api/v1/notifications`):**
  - `GET /`, `PATCH /:id/read`, `PATCH /read-all` *(validators pending)*
- **Reports (`/api/v1/reports`):**
  - `POST /`
- **Uploads (Pending):**
  - No backend upload/Cloudinary signature endpoint is implemented yet; frontend currently must supply valid `http`/`https` URLs for `resumeUrl` and `logoUrl` until upload routes are added.
