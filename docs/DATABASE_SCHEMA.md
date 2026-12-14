# SHADENZA — Database Schema Architecture

> **Status:** Planned Architecture (Phase 1 implementation pending review)
> **Database:** MongoDB Atlas (Mongoose ODM)

## Entity Relationship Overview

```
User (1) ──────── (1) StudentProfile
User (1) ──────── (1) Organization ──────── (N) Internship
User (1) ──────── (N) Application  ──────── (1) Internship
User (1) ──────── (N) SavedInternship ───── (1) Internship
User (1) ──────── (N) Notification
User (Admin) ──── (N) AuditLog
User ──────────── (N) Report
PlatformSetting (Singleton / Keyed Config)
```

## Collections & Core Constraints

### 1. `users` (`User`)
- **Purpose:** Core authentication & identity record for `student`, `organization`, and `admin`.
- **Key Fields:** `name`, `email` (unique, lowercase), `passwordHash` (select: false), `role` (`student` | `organization` | `admin`), `authProvider` (`local` | `google`), `googleId`, `isEmailVerified`, `isBlocked`, `refreshTokenHash` (select: false), `passwordResetTokenHash` (select: false), `passwordResetExpiresAt`, `lastLoginAt`.
- **Security:** Passwords and token hashes are never stored in profile documents and are excluded from default projections.

### 2. `studentprofiles` (`StudentProfile`)
- **Purpose:** Student academic, skills, and portfolio details.
- **Reference:** `user` (`ObjectId` -> `User`, unique).
- **Key Fields:** `headline`, `bio`, `university`, `degree`, `graduationYear`, `skills[]`, `resumeUrl`, `portfolioUrl`, `linkedinUrl`, `githubUrl`, `location`, `phone` (subject to contact policy).

### 3. `organizations` (`Organization`)
- **Purpose:** Organization profile and admin verification state.
- **Reference:** `user` (`ObjectId` -> `User`, unique).
- **Key Fields:** `name`, `slug` (unique), `description`, `industry`, `website`, `logoUrl`, `location`, `contactEmail`, `verificationStatus` (`pending` | `approved` | `rejected`), `rejectionReason`, `reviewedBy` (`ObjectId` -> `User`), `reviewedAt`.

### 4. `internships` (`Internship`)
- **Purpose:** Internship listings owned by approved organizations.
- **Reference:** `organization` (`ObjectId` -> `Organization`, indexed), `createdBy` (`ObjectId` -> `User`).
- **Key Fields:** `title`, `slug`, `description`, `responsibilities[]`, `requirements[]`, `skills[]`, `category`, `workMode` (`remote` | `onsite` | `hybrid`), `location`, `durationMonths`, `stipend` (`isPaid`, `amount`, `currency`), `openings`, `applicationDeadline`, `status` (`draft` | `pending_review` | `published` | `paused` | `closed` | `rejected`), `reviewedBy`, `reviewedAt`, `rejectionReason`.
- **Visibility Rule:** Only `published` internships belonging to `approved` organizations are publicly visible.

### 5. `applications` (`Application`)
- **Purpose:** Student applications to internships.
- **References:** `internship` (`ObjectId` -> `Internship`), `student` (`ObjectId` -> `User`), `organization` (`ObjectId` -> `Organization`).
- **Unique Index:** `{ internship: 1, student: 1 }` (prevents duplicate applications).
- **Key Fields:** `coverNote`, `resumeUrl`, `status` (`applied` | `shortlisted` | `rejected` | `selected`), `statusUpdatedAt`, `statusUpdatedBy`.

### 6. `savedinternships` (`SavedInternship`)
- **Purpose:** Student bookmarked internships.
- **References:** `student` (`ObjectId` -> `User`), `internship` (`ObjectId` -> `Internship`).
- **Unique Index:** `{ student: 1, internship: 1 }`.

### 7. `notifications` (`Notification`)
- **Purpose:** In-app user notifications.
- **Reference:** `user` (`ObjectId` -> `User`, indexed).
- **Key Fields:** `type`, `title`, `message`, `isRead`, `metadata` (entity IDs/links).

### 8. `auditlogs` (`AuditLog`)
- **Purpose:** Immutable trail of administrative moderation and configuration actions.
- **Reference:** `admin` (`ObjectId` -> `User`, indexed).
- **Key Fields:** `action`, `targetType`, `targetId`, `details`, `ipAddress`.

### 9. `reports` (`Report`)
- **Purpose:** User-submitted reports against internships or organizations.
- **Reference:** `reporter` (`ObjectId` -> `User`).
- **Key Fields:** `targetType` (`internship` | `organization`), `targetId`, `reason`, `description`, `status` (`open` | `reviewed` | `resolved` | `dismissed`), `resolvedBy`, `resolvedAt`.

### 10. `platformsettings` (`PlatformSetting`)
- **Purpose:** Global platform switches and contact visibility policy.
- **Key Fields:** `key` (unique), `value`, `updatedBy` (`ObjectId` -> `User`).
