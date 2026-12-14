# SHADENZA Backend

Modular REST API backend for **SHADENZA**, an Internship and Career Platform connecting **Students**, **Organizations**, and **Admins**.

> **Current MVP Scope:** Internships only. Jobs and Freelance modules remain Coming Soon.

## Tech Stack

- **Runtime:** Node.js (ES Modules)
- **Framework:** Express.js
- **Database:** MongoDB Atlas + Mongoose
- **Authentication:** JWT (short-lived access tokens + HTTP-only refresh cookies), `bcrypt`, `google-auth-library`
- **Validation:** Zod
- **Email:** Nodemailer (SMTP)
- **Security:** Helmet, strict CORS allowlist, `express-rate-limit`, payload size limits, NoSQL key sanitization

## Architecture

Modular MVC layout under `src/`:

- `config/` — Environment validation, MongoDB connection, CORS, and Nodemailer setup
- `constants/` — Shared enums for roles, HTTP status codes, and workflow states
- `models/` — Mongoose schemas and indexes
- `validators/` — Zod request validation schemas
- `middlewares/` — Auth, role guards, validation, rate limiting, sanitization, and error handling
- `services/` — Business logic and database/email orchestration
- `controllers/` — Thin HTTP handlers delegating to services
- `routes/v1/` — Versioned `/api/v1/*` Express routers
- `utils/` — `ApiError`, `ApiResponse`, `asyncHandler`, token/cookie/pagination/logger helpers

## Getting Started

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Fill in your MongoDB Atlas URI, JWT secrets, Google Client ID, SMTP credentials, and initial Admin credentials.

3. **Seed initial Admin account** (once database connection & models are implemented)
   ```bash
   npm run seed:admin
   ```

4. **Run the server**
   ```bash
   npm run dev
   ```

5. **Run tests**
   ```bash
   npm test
   ```

## Documentation

- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Frontend Integration Guide](docs/FRONTEND_INTEGRATION.md)
