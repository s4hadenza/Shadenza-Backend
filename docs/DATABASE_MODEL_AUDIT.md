# Database Models and Validation Audit (STEP 04)

> **Scope:** Inspection of `src/models/`, `src/validators/`, and `src/constants/` against SHADENZA project rules and `docs/DATABASE_SCHEMA.md`.  
> **Overall Status:** Constants are defined, but **all Mongoose models are empty skeletons** and **all Zod validators are `.passthrough()` placeholders**.

---

## Audit Summary by Check Point

1. **Mongoose Schemas:** None of the 10 model files implement fields, types, or validations (`new mongoose.Schema({}, { timestamps: true })`).
2. **Fields, Data Types & Required Validations:** Missing across all models.
3. **Enums & Default Statuses:** Defined in `src/constants/` (`ROLES`, `ORGANIZATION_STATUS`, `INTERNSHIP_STATUS`, `APPLICATION_STATUS`), but not wired into any Mongoose schema or Zod validator.
4. **ObjectId References & Unique Indexes:** Missing across all models (notably `User.email`, `StudentProfile.user`, `Organization.user` / `slug`, `Application` `{ internship: 1, student: 1 }`, `SavedInternship` `{ student: 1, internship: 1 }`, `PlatformSetting.key`).
5. **Zod Validators:** All 7 validator files are placeholder schemas (`z.object({ body: z.object({}).passthrough() })`).
6. **Six-Digit OTP & Password Reset Fields:** Not implemented in `User.js` (missing OTP hash/expiry and password reset token/OTP hash/expiry) or `auth.validator.js` (missing 6-digit OTP & reset request schemas).
7. **Entity Relationships (Student, Organization, Internship, Application):** Not implemented in schemas; `StudentProfile` <-> `User`, `Organization` <-> `User`, `Internship` <-> `Organization`, and `Application` <-> `Internship` + `Student` (`User`) + `Organization` refs are absent.
8. **Resume & Cloudinary File URLs:** `resumeUrl` (`StudentProfile`, `Application`), `logoUrl` (`Organization`), and URL/Cloudinary metadata validations are not implemented in models or validators.

---

## File-by-File Audit Table

### 1. Models (`src/models/`)

| File | Current Status | Missing or Incorrect | Required Action |
| :--- | :--- | :--- | :--- |
| `src/models/User.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `name`, `email` (unique, lowercase), `passwordHash` (`select: false`), `role` (enum `ROLES`, default `student`), `authProvider` (`local`/`google`), `googleId`, `isEmailVerified`, `isBlocked`, `refreshTokenHash` (`select: false`), 6-digit OTP fields (`emailOtpHash`, `emailOtpExpiresAt`), password reset fields (`passwordResetTokenHash`, `passwordResetExpiresAt`), `lastLoginAt`, and indexes. | Implement full `User` schema with `ROLES` enum, `select: false` on secrets/hashes, 6-digit OTP & password reset fields, and unique `email` index. |
| `src/models/StudentProfile.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `user` (`ObjectId` ref `User`, unique, required), `headline`, `bio`, `university`, `degree`, `graduationYear`, `skills[]`, Cloudinary `resumeUrl` (+ optional `resumePublicId`), `portfolioUrl`, `linkedinUrl`, `githubUrl`, `location`, `phone`. | Implement `StudentProfile` schema with unique `user` ref to `User` and resume/portfolio URL fields. |
| `src/models/Organization.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `user` (`ObjectId` ref `User`, unique, required), `name`, `slug` (unique), `description`, `industry`, `website`, Cloudinary `logoUrl`, `location`, `contactEmail`, `verificationStatus` (enum `ORGANIZATION_STATUS`, default `pending`), `rejectionReason`, `reviewedBy` (`ObjectId` ref `User`), `reviewedAt`. | Implement `Organization` schema with unique `user` ref, unique `slug`, `logoUrl`, and `verificationStatus` defaulting to `pending` (approval required before posting). |
| `src/models/Internship.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `organization` (`ObjectId` ref `Organization`, indexed, required), `createdBy` (`ObjectId` ref `User`), `title`, `slug`, `description`, `responsibilities[]`, `requirements[]`, `skills[]`, `category`, `workMode` (`remote`/`onsite`/`hybrid`), `location`, `durationMonths`, `stipend` (`isPaid`, `amount`, `currency`), `openings`, `applicationDeadline`, `status` (enum `INTERNSHIP_STATUS`, default `draft`), `reviewedBy`, `reviewedAt`, `rejectionReason`, and public query indexes. | Implement `Internship` schema with `Organization` & `User` refs, `INTERNSHIP_STATUS` enum (default `draft`), and compound indexes for public `published` filtering. |
| `src/models/Application.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `internship` (`ObjectId` ref `Internship`, required), `student` (`ObjectId` ref `User`, required), `organization` (`ObjectId` ref `Organization`, required), `coverNote`, Cloudinary `resumeUrl`, `status` (enum `APPLICATION_STATUS`, default `applied`), `statusUpdatedAt`, `statusUpdatedBy` (`ObjectId` ref `User`), and unique compound index `{ internship: 1, student: 1 }`. | Implement `Application` schema with `Internship`, `User` (`student`), and `Organization` refs, `resumeUrl`, `APPLICATION_STATUS` enum, and unique `{ internship: 1, student: 1 }` index to prevent duplicate applications. |
| `src/models/SavedInternship.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `student` (`ObjectId` ref `User`, required), `internship` (`ObjectId` ref `Internship`, required), and unique compound index `{ student: 1, internship: 1 }`. | Implement `SavedInternship` schema with refs and unique `{ student: 1, internship: 1 }` index (supporting Internship bookmarking). |
| `src/models/Notification.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `user` (`ObjectId` ref `User`, indexed), `type`, `title`, `message`, `isRead` (default `false`), `metadata`. | Implement `Notification` schema when notification features are built (secondary to core Internship scope). |
| `src/models/Report.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `reporter` (`ObjectId` ref `User`), `targetType` (`internship`/`organization`), `targetId`, `reason`, `description`, `status` (`open`/`reviewed`/`resolved`/`dismissed`), `resolvedBy`, `resolvedAt`. | Implement `Report` schema when moderation reporting is built (secondary to core Internship scope). |
| `src/models/AuditLog.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `admin` (`ObjectId` ref `User`, indexed), `action`, `targetType`, `targetId`, `details`, `ipAddress`. | Implement `AuditLog` schema for admin action tracking (secondary to core Internship scope). |
| `src/models/PlatformSetting.js` | Empty skeleton (`{}` schema, `timestamps: true`) | Missing `key` (unique, required), `value`, `updatedBy` (`ObjectId` ref `User`). | Implement `PlatformSetting` schema with unique `key` (secondary to core Internship scope). |

### 2. Validators (`src/validators/`)

| File | Current Status | Missing or Incorrect | Required Action |
| :--- | :--- | :--- | :--- |
| `src/validators/auth.validator.js` | Placeholder (`placeholderAuthSchema` with `.passthrough()`) | Missing schemas for signup (`PUBLIC_SIGNUP_ROLES`: `student`/`organization` only), login, 6-digit OTP verification (`/^\d{6}$/`), resend OTP, forgot password, reset password (6-digit OTP/token + new password), and refresh token. | Replace placeholder with strict Zod schemas for auth, 6-digit OTP, and password reset flows. |
| `src/validators/student.validator.js` | Placeholder (`placeholderStudentSchema` with `.passthrough()`) | Missing schemas for student profile create/update (`headline`, `bio`, `university`, `degree`, `graduationYear`, `skills[]`, `resumeUrl` URL validation, portfolio/social URLs, `location`, `phone`). | Implement Zod schemas for student profile updates and Cloudinary `resumeUrl` validation. |
| `src/validators/organization.validator.js` | Placeholder (`placeholderOrganizationSchema` with `.passthrough()`) | Missing schemas for organization profile create/update (`name`, `description`, `industry`, `website`, `logoUrl` URL validation, `location`, `contactEmail`). | Implement Zod schemas for organization profile updates and `logoUrl` validation. |
| `src/validators/internship.validator.js` | Placeholder (`placeholderInternshipSchema` with `.passthrough()`) | Missing schemas for creating, updating, querying/filtering, and changing status of internships (`workMode`, `stipend`, `openings`, `applicationDeadline`, `INTERNSHIP_STATUS` transitions). | Implement Zod schemas for internship CRUD, pagination/filtering, and status updates. |
| `src/validators/application.validator.js` | Placeholder (`placeholderApplicationSchema` with `.passthrough()`) | Missing schemas for submitting an application (`coverNote`, `resumeUrl` URL validation) and updating application status (`APPLICATION_STATUS`). | Implement Zod schemas for student application submission and organization status updates. |
| `src/validators/report.validator.js` | Placeholder (`placeholderReportSchema` with `.passthrough()`) | Missing schemas for creating a report (`targetType`, `targetId`, `reason`, `description`) and updating report status. | Implement Zod schemas when report endpoints are in scope. |
| `src/validators/admin.validator.js` | Placeholder (`placeholderAdminSchema` with `.passthrough()`) | Missing schemas for organization approval/rejection (`ORGANIZATION_STATUS`, `rejectionReason`), internship moderation (`INTERNSHIP_STATUS`, `rejectionReason`), user block/unblock, and platform settings. | Implement Zod schemas for admin organization/internship moderation. |

### 3. Constants (`src/constants/`)

| File | Current Status | Missing or Incorrect | Required Action |
| :--- | :--- | :--- | :--- |
| `src/constants/roles.js` | Implemented (`ROLES`: `student`, `organization`, `admin`; `PUBLIC_SIGNUP_ROLES`) | Complete and matches project rules. | No changes needed; import into `User.js` and `auth.validator.js`. |
| `src/constants/organizationStatus.js` | Implemented (`ORGANIZATION_STATUS`: `pending`, `approved`, `rejected`) | Complete and matches project rules. | No changes needed; import into `Organization.js` and `admin.validator.js`. |
| `src/constants/internshipStatus.js` | Implemented (`INTERNSHIP_STATUS`: `draft`, `pending_review`, `published`, `paused`, `closed`, `rejected`) | Complete and matches project rules. | No changes needed; import into `Internship.js` and `internship.validator.js`. |
| `src/constants/applicationStatus.js` | Implemented (`APPLICATION_STATUS`: `applied`, `shortlisted`, `rejected`, `selected`) | Complete and matches project rules. | No changes needed; import into `Application.js` and `application.validator.js`. |
| `src/constants/httpStatus.js` | Implemented (`HTTP_STATUS` standard codes) | Complete. | No changes needed. |
