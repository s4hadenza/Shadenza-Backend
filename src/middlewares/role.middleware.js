import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ROLES } from '../constants/roles.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { ACCOUNT_STATUSES } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Restricts route access to users matching one of the allowed roles.
 */
export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Insufficient permissions'));
    }
    return next();
  };
}

/**
 * Ensures the authenticated organization user has an admin-approved organization profile.
 */
export function createRequireApprovedOrganization({
  findOrganizationByUser = (userId) => Organization.findOne({ user: userId }),
} = {}) {
  return async function requireApprovedOrganization(req, _res, next) {
    try {
      if (!req.user) {
        return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required'));
      }
      if (req.user.role !== ROLES.ORGANIZATION) {
        return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Insufficient permissions'));
      }

      const org = await findOrganizationByUser(req.user._id || req.user.id);
      if (!org || org.status !== ORGANIZATION_STATUSES.APPROVED) {
        return next(
          new ApiError(
            HTTP_STATUS.FORBIDDEN,
            'Organization must be approved by admin to perform this action'
          )
        );
      }

      req.organization = org;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const requireApprovedOrganization = createRequireApprovedOrganization();

/**
 * Ensures the authenticated user is an active, verified admin (and in ADMIN_ALLOWED_EMAILS if configured).
 */
export function createRequireAdmin({ getEnvConfig = () => process.env } = {}) {
  return function requireAdmin(req, _res, next) {
    if (!req.user) {
      return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required'));
    }
    if (req.user.role !== ROLES.ADMIN) {
      return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin access required'));
    }
    if (req.user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
      return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin account is blocked'));
    }
    if (req.user.isEmailVerified === false) {
      return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin email is not verified'));
    }

    const env = getEnvConfig();
    const rawAllowlist = env?.ADMIN_ALLOWED_EMAILS || '';
    const allowlist = String(rawAllowlist)
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    if (allowlist.length > 0 && !allowlist.includes(String(req.user.email || '').toLowerCase())) {
      return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin account is not authorized'));
    }

    return next();
  };
}

export const requireAdmin = createRequireAdmin();
