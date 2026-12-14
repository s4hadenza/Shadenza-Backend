import { APPLICATION_STATUS } from '../constants/applicationStatus.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';
import { ROLES } from '../constants/roles.js';
import { Application } from '../models/Application.js';
import { AuditLog } from '../models/AuditLog.js';
import { Internship } from '../models/Internship.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { PlatformSetting } from '../models/PlatformSetting.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES, Report } from '../models/Report.js';
import { StudentProfile, STUDENT_APPROVAL_STATUS } from '../models/StudentProfile.js';
import { ACCOUNT_STATUSES, User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { notificationService as defaultNotificationService } from './notification.service.js';

const ALLOWED_STUDENT_ACCOUNT_TRANSITIONS = Object.freeze({
  [ACCOUNT_STATUSES.ACTIVE]: [ACCOUNT_STATUSES.BLOCKED],
  [ACCOUNT_STATUSES.BLOCKED]: [ACCOUNT_STATUSES.ACTIVE],
});

const ALLOWED_ADMIN_ORG_TRANSITIONS = Object.freeze({
  [ORGANIZATION_STATUSES.PENDING]: [
    ORGANIZATION_STATUSES.APPROVED,
    ORGANIZATION_STATUSES.REJECTED,
    ORGANIZATION_STATUSES.BLOCKED,
  ],
  [ORGANIZATION_STATUSES.APPROVED]: [ORGANIZATION_STATUSES.BLOCKED],
  [ORGANIZATION_STATUSES.BLOCKED]: [ORGANIZATION_STATUSES.APPROVED],
  [ORGANIZATION_STATUSES.REJECTED]: [],
});

const ALLOWED_ADMIN_INTERNSHIP_TRANSITIONS = Object.freeze({
  [INTERNSHIP_STATUS.PENDING_REVIEW]: [
    INTERNSHIP_STATUS.PUBLISHED,
    INTERNSHIP_STATUS.REJECTED,
    INTERNSHIP_STATUS.CLOSED,
  ],
  [INTERNSHIP_STATUS.PUBLISHED]: [
    INTERNSHIP_STATUS.PAUSED,
    INTERNSHIP_STATUS.CLOSED,
  ],
  [INTERNSHIP_STATUS.PAUSED]: [
    INTERNSHIP_STATUS.PUBLISHED,
    INTERNSHIP_STATUS.CLOSED,
  ],
  [INTERNSHIP_STATUS.DRAFT]: [INTERNSHIP_STATUS.CLOSED],
  [INTERNSHIP_STATUS.REJECTED]: [],
  [INTERNSHIP_STATUS.CLOSED]: [],
});

const ALLOWED_REPORT_TRANSITIONS = Object.freeze({
  [REPORT_STATUSES.OPEN]: [
    REPORT_STATUSES.REVIEWED,
    REPORT_STATUSES.RESOLVED,
    REPORT_STATUSES.DISMISSED,
  ],
  [REPORT_STATUSES.REVIEWED]: [
    REPORT_STATUSES.RESOLVED,
    REPORT_STATUSES.DISMISSED,
    REPORT_STATUSES.OPEN,
  ],
  [REPORT_STATUSES.RESOLVED]: [REPORT_STATUSES.OPEN],
  [REPORT_STATUSES.DISMISSED]: [REPORT_STATUSES.OPEN],
});

const STUDENT_REGISTRATION_SETTING_KEY = 'studentRegistrationOpen';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeStudentProfileSummary(profileDoc) {
  if (!profileDoc) return null;
  const plain = typeof profileDoc.toJSON === 'function' ? profileDoc.toJSON() : { ...profileDoc };
  delete plain.resumePublicId;
  return {
    id: String(plain._id || plain.id),
    headline: plain.headline ?? '',
    university: plain.university ?? '',
    degree: plain.degree ?? '',
    graduationYear: plain.graduationYear ?? null,
    skills: Array.isArray(plain.skills) ? plain.skills : [],
    location: plain.location ?? '',
    resumeUrl: plain.resumeUrl ?? null,
    portfolioUrl: plain.portfolioUrl ?? null,
    linkedinUrl: plain.linkedinUrl ?? null,
    githubUrl: plain.githubUrl ?? null,
    availability: plain.availability ?? '',
    status: plain.status,
    rejectionReason: plain.rejectionReason ?? null,
    approvedAt: plain.approvedAt ?? null,
  };
}

function sanitizeAdminStudent(userDoc, profileDoc = null) {
  const plain = typeof userDoc.toJSON === 'function' ? userDoc.toJSON() : { ...userDoc };
  return {
    id: String(plain._id || plain.id),
    fullName: plain.fullName,
    email: plain.email,
    role: plain.role,
    authProvider: plain.authProvider,
    isEmailVerified: Boolean(plain.isEmailVerified),
    accountStatus: plain.accountStatus,
    lastLoginAt: plain.lastLoginAt ?? null,
    createdAt: plain.createdAt ?? null,
    profile: sanitizeStudentProfileSummary(profileDoc),
  };
}

function sanitizeOrgOwner(ownerDoc) {
  if (!ownerDoc) return null;
  if (typeof ownerDoc !== 'object' || !ownerDoc.email) {
    return { id: String(ownerDoc) };
  }
  const plain = typeof ownerDoc.toJSON === 'function' ? ownerDoc.toJSON() : { ...ownerDoc };
  return {
    id: String(plain._id || plain.id),
    fullName: plain.fullName,
    email: plain.email,
    accountStatus: plain.accountStatus,
    isEmailVerified: Boolean(plain.isEmailVerified),
  };
}

function sanitizeAdminOrganization(orgDoc, ownerDoc = null) {
  const plain = typeof orgDoc.toJSON === 'function' ? orgDoc.toJSON() : { ...orgDoc };
  delete plain.verificationDocPublicId;
  const resolvedOwner =
    ownerDoc || (plain.user && typeof plain.user === 'object' && plain.user.email ? plain.user : null);

  return {
    id: String(plain._id || plain.id),
    user: resolvedOwner ? sanitizeOrgOwner(resolvedOwner) : String(plain.user),
    organizationName: plain.organizationName,
    slug: plain.slug,
    description: plain.description ?? '',
    website: plain.website ?? null,
    industry: plain.industry ?? '',
    orgType: plain.orgType ?? '',
    companySize: plain.companySize ?? '',
    location: plain.location ?? '',
    logoUrl: plain.logoUrl ?? null,
    verificationDocUrl: plain.verificationDocUrl ?? null,
    contactEmail: plain.contactEmail ?? null,
    contactPhone: plain.contactPhone ?? null,
    status: plain.status,
    rejectionReason: plain.rejectionReason ?? null,
    approvedAt: plain.approvedAt ?? null,
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };
}

function sanitizeAdminInternship(doc) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const orgObj =
    plain.organization && typeof plain.organization === 'object' && plain.organization.organizationName
      ? {
          id: String(plain.organization._id || plain.organization.id),
          organizationName: plain.organization.organizationName,
          slug: plain.organization.slug ?? null,
          status: plain.organization.status ?? null,
          logoUrl: plain.organization.logoUrl ?? null,
          location: plain.organization.location ?? '',
        }
      : { id: String(plain.organization) };

  const creatorObj =
    plain.createdBy && typeof plain.createdBy === 'object' && plain.createdBy.email
      ? {
          id: String(plain.createdBy._id || plain.createdBy.id),
          fullName: plain.createdBy.fullName,
          email: plain.createdBy.email,
        }
      : plain.createdBy
        ? { id: String(plain.createdBy) }
        : null;

  return {
    id: String(plain._id || plain.id),
    title: plain.title,
    slug: plain.slug,
    description: plain.description,
    responsibilities: Array.isArray(plain.responsibilities) ? plain.responsibilities : [],
    requirements: Array.isArray(plain.requirements) ? plain.requirements : [],
    skills: Array.isArray(plain.skills) ? plain.skills : [],
    category: plain.category,
    workMode: plain.workMode,
    location: plain.location ?? '',
    durationMonths: plain.durationMonths,
    stipend: plain.stipend || { isPaid: false, amount: 0, currency: 'USD' },
    openings: plain.openings,
    applicationDeadline: plain.applicationDeadline,
    status: plain.status,
    reviewedBy: plain.reviewedBy ? String(plain.reviewedBy) : null,
    reviewedAt: plain.reviewedAt ?? null,
    rejectionReason: plain.rejectionReason ?? null,
    organization: orgObj,
    createdBy: creatorObj,
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };
}

function sanitizeAdminReport(doc, targetSummary = null) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const reporterObj =
    plain.reporter && typeof plain.reporter === 'object' && plain.reporter.email
      ? {
          id: String(plain.reporter._id || plain.reporter.id),
          fullName: plain.reporter.fullName,
          email: plain.reporter.email,
        }
      : { id: String(plain.reporter) };

  const result = {
    id: String(plain._id || plain.id),
    reporter: reporterObj,
    targetType: plain.targetType,
    targetId: String(plain.targetId),
    reason: plain.reason,
    description: plain.description ?? '',
    status: plain.status,
    resolvedBy: plain.resolvedBy ? String(plain.resolvedBy) : null,
    resolvedAt: plain.resolvedAt ?? null,
    resolutionNote: plain.resolutionNote ?? null,
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };

  if (targetSummary !== undefined && targetSummary !== null) {
    result.target = targetSummary;
  }

  return result;
}

function sanitizeAuditLog(doc) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  delete plain.ipAddress;
  const adminObj =
    plain.admin && typeof plain.admin === 'object' && plain.admin.email
      ? {
          id: String(plain.admin._id || plain.admin.id),
          fullName: plain.admin.fullName,
          email: plain.admin.email,
        }
      : { id: String(plain.admin) };

  return {
    id: String(plain._id || plain.id),
    admin: adminObj,
    action: plain.action,
    targetType: plain.targetType,
    targetId: plain.targetId ? String(plain.targetId) : null,
    details: plain.details || {},
    createdAt: plain.createdAt ?? null,
  };
}

function sanitizeAdminUser(userDoc) {
  const plain = typeof userDoc.toJSON === 'function' ? userDoc.toJSON() : { ...userDoc };
  return {
    id: String(plain._id || plain.id),
    fullName: plain.fullName,
    email: plain.email,
    role: plain.role,
    authProvider: plain.authProvider,
    isEmailVerified: Boolean(plain.isEmailVerified),
    accountStatus: plain.accountStatus,
    lastLoginAt: plain.lastLoginAt ?? null,
  };
}

/**
 * Factory for admin authorization profile and dashboard statistics service.
 */
export function createAdminService({
  UserModel = User,
  StudentProfileModel = StudentProfile,
  OrganizationModel = Organization,
  InternshipModel = Internship,
  ApplicationModel = Application,
  AuditLogModel = AuditLog,
  ReportModel = Report,
  PlatformSettingModel = PlatformSetting,
  notificationService = defaultNotificationService,
} = {}) {
  async function recordAuditLog({ adminId, action, targetType, targetId, details = {} }) {
    if (!AuditLogModel || typeof AuditLogModel.create !== 'function') {
      return;
    }
    await AuditLogModel.create({
      admin: adminId,
      action,
      targetType,
      targetId,
      details,
    }).catch(() => {});
  }
  async function getDashboardStats() {
    const now = Date.now();
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const [
      totalStudents,
      activeStudents,
      blockedStudents,
      pendingStudents,
      approvedStudents,
      rejectedStudents,
      totalOrganizations,
      pendingOrganizations,
      approvedOrganizations,
      rejectedOrganizations,
      blockedOrganizations,
      totalInternships,
      draftInternships,
      pendingReviewInternships,
      publishedInternships,
      pausedInternships,
      closedInternships,
      rejectedInternships,
      totalApplications,
      appliedApplications,
      shortlistedApplications,
      selectedApplications,
      rejectedApplications,
      last7DaysStudents,
      last7DaysOrganizations,
      last30DaysTotal,
    ] = await Promise.all([
      UserModel.countDocuments({ role: ROLES.STUDENT }),
      UserModel.countDocuments({ role: ROLES.STUDENT, accountStatus: ACCOUNT_STATUSES.ACTIVE }),
      UserModel.countDocuments({ role: ROLES.STUDENT, accountStatus: ACCOUNT_STATUSES.BLOCKED }),
      StudentProfileModel.countDocuments({ status: STUDENT_APPROVAL_STATUS.PENDING }),
      StudentProfileModel.countDocuments({ status: STUDENT_APPROVAL_STATUS.APPROVED }),
      StudentProfileModel.countDocuments({ status: STUDENT_APPROVAL_STATUS.REJECTED }),
      OrganizationModel.countDocuments({}),
      OrganizationModel.countDocuments({ status: ORGANIZATION_STATUSES.PENDING }),
      OrganizationModel.countDocuments({ status: ORGANIZATION_STATUSES.APPROVED }),
      OrganizationModel.countDocuments({ status: ORGANIZATION_STATUSES.REJECTED }),
      OrganizationModel.countDocuments({ status: ORGANIZATION_STATUSES.BLOCKED }),
      InternshipModel.countDocuments({}),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.DRAFT }),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.PENDING_REVIEW }),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.PUBLISHED }),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.PAUSED }),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.CLOSED }),
      InternshipModel.countDocuments({ status: INTERNSHIP_STATUS.REJECTED }),
      ApplicationModel.countDocuments({}),
      ApplicationModel.countDocuments({ status: APPLICATION_STATUS.APPLIED }),
      ApplicationModel.countDocuments({ status: APPLICATION_STATUS.SHORTLISTED }),
      ApplicationModel.countDocuments({ status: APPLICATION_STATUS.SELECTED }),
      ApplicationModel.countDocuments({ status: APPLICATION_STATUS.REJECTED }),
      UserModel.countDocuments({ role: ROLES.STUDENT, createdAt: { $gte: sevenDaysAgo } }),
      UserModel.countDocuments({ role: ROLES.ORGANIZATION, createdAt: { $gte: sevenDaysAgo } }),
      UserModel.countDocuments({
        role: { $in: [ROLES.STUDENT, ROLES.ORGANIZATION] },
        createdAt: { $gte: thirtyDaysAgo },
      }),
    ]);

    return {
      students: {
        total: totalStudents,
        active: activeStudents,
        blocked: blockedStudents,
        pending: pendingStudents,
        approved: approvedStudents,
        rejected: rejectedStudents,
      },
      organizations: {
        total: totalOrganizations,
        pending: pendingOrganizations,
        approved: approvedOrganizations,
        rejected: rejectedOrganizations,
        blocked: blockedOrganizations,
      },
      internships: {
        total: totalInternships,
        draft: draftInternships,
        pendingReview: pendingReviewInternships,
        published: publishedInternships,
        paused: pausedInternships,
        closed: closedInternships,
        rejected: rejectedInternships,
      },
      applications: {
        total: totalApplications,
        applied: appliedApplications,
        shortlisted: shortlistedApplications,
        selected: selectedApplications,
        rejected: rejectedApplications,
      },
      recentRegistrations: {
        last7DaysStudents,
        last7DaysOrganizations,
        last30DaysTotal,
      },
    };
  }

  async function getAdminProfile(authUser) {
    const userId = authUser?._id || authUser?.id;
    if (!userId || authUser?.role !== ROLES.ADMIN) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin access required');
    }
    return {
      admin: sanitizeAdminUser(authUser),
    };
  }

  async function listStudents(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = { role: ROLES.STUDENT };

    if (query.accountStatus) {
      filter.accountStatus = query.accountStatus;
    }
    if (typeof query.isEmailVerified === 'boolean') {
      filter.isEmailVerified = query.isEmailVerified;
    }
    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ fullName: regex }, { email: regex }];
    }

    if (query.approvalStatus && typeof StudentProfileModel.find === 'function') {
      const matchingProfiles = await StudentProfileModel.find({ status: query.approvalStatus });
      const matchingUserIds = matchingProfiles.map((p) => String(p.user));
      filter._id = { $in: matchingUserIds };
    }

    const [users, total] = await Promise.all([
      UserModel.find(filter)
        .select('fullName email role authProvider isEmailVerified accountStatus lastLoginAt createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      UserModel.countDocuments(filter),
    ]);

    const userIds = users.map((u) => String(u._id || u.id));
    const profiles =
      userIds.length > 0 && typeof StudentProfileModel.find === 'function'
        ? await StudentProfileModel.find({ user: { $in: userIds } })
        : [];
    const profileMap = new Map(profiles.map((p) => [String(p.user), p]));

    return {
      students: users.map((u) =>
        sanitizeAdminStudent(u, profileMap.get(String(u._id || u.id)) || null)
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function findStudentUserById(studentId) {
    const user = await UserModel.findById(studentId).select(
      'fullName email role authProvider isEmailVerified accountStatus lastLoginAt createdAt'
    );
    if (!user) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Student not found');
    }
    if (user.role !== ROLES.STUDENT) {
      throw new ApiError(
        HTTP_STATUS.FORBIDDEN,
        'Only student accounts can be managed via student endpoints'
      );
    }
    return user;
  }

  async function getStudentById(studentId) {
    const user = await findStudentUserById(studentId);
    const profile = await StudentProfileModel.findOne({ user: user._id || user.id });
    return {
      student: sanitizeAdminStudent(user, profile),
    };
  }

  async function updateStudentStatus(adminId, studentId, input) {
    const user = await findStudentUserById(studentId);
    const nextApproval =
      input.approvalStatus ||
      (input.status === STUDENT_APPROVAL_STATUS.APPROVED ||
      input.status === STUDENT_APPROVAL_STATUS.REJECTED
        ? input.status
        : null);

    if (nextApproval) {
      let profile = await StudentProfileModel.findOne({ user: user._id || user.id });
      if (!profile) {
        profile = await StudentProfileModel.create({ user: user._id || user.id });
      }
      if (profile.status === nextApproval) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Student profile is already ${nextApproval}`);
      }

      const reasonText = String(input.rejectionReason ?? input.reason ?? '').trim();
      profile.status = nextApproval;
      if (nextApproval === STUDENT_APPROVAL_STATUS.APPROVED) {
        profile.approvedAt = new Date();
        profile.rejectionReason = null;
      } else {
        profile.rejectionReason = reasonText || 'Rejected by administrator';
        profile.approvedAt = null;
      }
      await profile.save();

      await recordAuditLog({
        adminId,
        action: `STUDENT_${nextApproval.toUpperCase()}`,
        targetType: 'StudentProfile',
        targetId: user._id || user.id,
        details: { approvalStatus: nextApproval, reason: profile.rejectionReason },
      });

      return {
        student: sanitizeAdminStudent(user, profile),
      };
    }

    const nextStatus = input.accountStatus || input.status;

    if (user.accountStatus === nextStatus) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Student account is already ${nextStatus}`);
    }

    const allowed = ALLOWED_STUDENT_ACCOUNT_TRANSITIONS[user.accountStatus] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid student status transition from ${user.accountStatus} to ${nextStatus}`
      );
    }

    user.accountStatus = nextStatus;
    if (nextStatus === ACCOUNT_STATUSES.BLOCKED) {
      user.refreshTokenHash = null;
    }
    await user.save();

    await recordAuditLog({
      adminId,
      action: nextStatus === ACCOUNT_STATUSES.BLOCKED ? 'STUDENT_BLOCKED' : 'STUDENT_UNBLOCKED',
      targetType: 'User',
      targetId: user._id || user.id,
      details: { accountStatus: nextStatus, reason: input.reason || null },
    });

    const profile = await StudentProfileModel.findOne({ user: user._id || user.id });
    return {
      student: sanitizeAdminStudent(user, profile),
    };
  }

  async function listOrganizations(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = {};

    if (query.status) {
      filter.status = query.status;
    }

    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search), 'i');
      const orClauses = [{ organizationName: regex }, { contactEmail: regex }];
      if (typeof UserModel.find === 'function') {
        const matchedUsers = await UserModel.find({ role: ROLES.ORGANIZATION, email: regex });
        const matchedIds = matchedUsers.map((u) => u._id || u.id);
        if (matchedIds.length > 0) {
          orClauses.push({ user: { $in: matchedIds } });
        }
      }
      filter.$or = orClauses;
    }

    const [orgs, total] = await Promise.all([
      OrganizationModel.find(filter)
        .populate('user', 'fullName email accountStatus isEmailVerified')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      OrganizationModel.countDocuments(filter),
    ]);

    return {
      organizations: orgs.map((org) => sanitizeAdminOrganization(org)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getOrganizationById(orgId) {
    const org = await OrganizationModel.findById(orgId).populate(
      'user',
      'fullName email accountStatus isEmailVerified'
    );
    if (!org) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Organization not found');
    }
    return {
      organization: sanitizeAdminOrganization(org),
    };
  }

  async function updateOrganizationStatus(adminId, orgId, input) {
    const org = await OrganizationModel.findById(orgId).populate(
      'user',
      'fullName email accountStatus isEmailVerified'
    );
    if (!org) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Organization not found');
    }

    const nextStatus = input.status;
    if (org.status === nextStatus) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Organization is already ${nextStatus}`);
    }

    const allowed = ALLOWED_ADMIN_ORG_TRANSITIONS[org.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid organization status transition from ${org.status} to ${nextStatus}`
      );
    }

    const reasonText = String(input.rejectionReason ?? input.reason ?? '').trim();
    if (nextStatus === ORGANIZATION_STATUSES.REJECTED && !reasonText) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Rejection reason is required when rejecting an organization'
      );
    }

    org.status = nextStatus;
    if (nextStatus === ORGANIZATION_STATUSES.APPROVED) {
      org.approvedAt = new Date();
      org.rejectionReason = null;
    } else if (nextStatus === ORGANIZATION_STATUSES.REJECTED) {
      org.rejectionReason = reasonText;
      org.approvedAt = null;
    }

    await org.save();

    await recordAuditLog({
      adminId,
      action: `ORGANIZATION_${nextStatus.toUpperCase()}`,
      targetType: 'Organization',
      targetId: org._id || org.id,
      details: {
        status: nextStatus,
        rejectionReason: org.rejectionReason ?? null,
      },
    });

    const orgOwnerId =
      org.user && typeof org.user === 'object' && org.user._id ? org.user._id : org.user;
    if (
      orgOwnerId &&
      notificationService &&
      typeof notificationService.notifySafely === 'function' &&
      [
        ORGANIZATION_STATUSES.APPROVED,
        ORGANIZATION_STATUSES.REJECTED,
        ORGANIZATION_STATUSES.BLOCKED,
      ].includes(nextStatus)
    ) {
      await notificationService.notifySafely({
        user: orgOwnerId,
        type: NOTIFICATION_TYPES.ORGANIZATION_STATUS,
        title: `Organization ${nextStatus}`,
        message:
          nextStatus === ORGANIZATION_STATUSES.REJECTED
            ? `Your organization "${org.organizationName}" was rejected: ${org.rejectionReason}`
            : `Your organization "${org.organizationName}" status has been updated to ${nextStatus}.`,
        metadata: {
          organizationId: String(org._id || org.id),
          status: nextStatus,
        },
        dedupeKey: `org:${String(org._id || org.id)}:${nextStatus}`,
      });
    }

    return {
      organization: sanitizeAdminOrganization(org),
    };
  }

  async function listInternships(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = {};

    if (query.status) {
      filter.status = query.status;
    }
    if (query.category) {
      filter.category = new RegExp(`^${escapeRegex(query.category)}$`, 'i');
    }
    if (query.organizationId) {
      filter.organization = query.organizationId;
    }
    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search), 'i');
      const orClauses = [{ title: regex }];
      if (typeof OrganizationModel.find === 'function') {
        const matchedOrgs = await OrganizationModel.find({ organizationName: regex });
        const matchedOrgIds = matchedOrgs.map((o) => o._id || o.id);
        if (matchedOrgIds.length > 0) {
          orClauses.push({ organization: { $in: matchedOrgIds } });
        }
      }
      filter.$or = orClauses;
    }

    const sortSpec = query.sort === 'oldest' ? { createdAt: 1 } : { createdAt: -1 };

    const [items, total] = await Promise.all([
      InternshipModel.find(filter)
        .populate('organization', 'organizationName slug status logoUrl location')
        .populate('createdBy', 'fullName email')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit),
      InternshipModel.countDocuments(filter),
    ]);

    return {
      internships: items.map((item) => sanitizeAdminInternship(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getInternshipById(internshipId) {
    const internship = await InternshipModel.findById(internshipId)
      .populate('organization', 'organizationName slug status logoUrl location')
      .populate('createdBy', 'fullName email');
    if (!internship) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
    }
    return {
      internship: sanitizeAdminInternship(internship),
    };
  }

  async function updateInternshipStatus(adminId, internshipId, input) {
    const internship = await InternshipModel.findById(internshipId)
      .populate('organization', 'organizationName slug status logoUrl location')
      .populate('createdBy', 'fullName email');
    if (!internship) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
    }

    const previousStatus = internship.status;
    const nextStatus = input.status;

    if (previousStatus === nextStatus) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Internship is already ${nextStatus}`);
    }

    const allowed = ALLOWED_ADMIN_INTERNSHIP_TRANSITIONS[previousStatus] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid internship status transition from ${previousStatus} to ${nextStatus}`
      );
    }

    const reasonText = String(input.rejectionReason ?? input.reason ?? '').trim();
    if (nextStatus === INTERNSHIP_STATUS.REJECTED && !reasonText) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Rejection reason is required when rejecting an internship'
      );
    }

    if (nextStatus === INTERNSHIP_STATUS.PUBLISHED) {
      const orgId =
        typeof internship.organization === 'object' && internship.organization?._id
          ? internship.organization._id
          : internship.organization;
      const org =
        internship.organization && typeof internship.organization === 'object' && internship.organization.status
          ? internship.organization
          : await OrganizationModel.findById(orgId);

      if (!org || org.status !== ORGANIZATION_STATUSES.APPROVED) {
        throw new ApiError(
          HTTP_STATUS.BAD_REQUEST,
          'Cannot publish internship for an unapproved or blocked organization'
        );
      }

      if (
        !internship.applicationDeadline ||
        new Date(internship.applicationDeadline).getTime() <= Date.now()
      ) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Cannot publish an expired internship');
      }
    }

    internship.status = nextStatus;
    internship.reviewedBy = adminId;
    internship.reviewedAt = new Date();
    if (nextStatus === INTERNSHIP_STATUS.REJECTED) {
      internship.rejectionReason = reasonText;
    } else if (nextStatus === INTERNSHIP_STATUS.PUBLISHED) {
      internship.rejectionReason = null;
    }

    await internship.save();

    await recordAuditLog({
      adminId,
      action: `INTERNSHIP_${nextStatus.toUpperCase()}`,
      targetType: 'Internship',
      targetId: internship._id || internship.id,
      details: {
        previousStatus,
        status: nextStatus,
        rejectionReason: internship.rejectionReason ?? null,
      },
    });

    const creatorId =
      internship.createdBy && typeof internship.createdBy === 'object' && internship.createdBy._id
        ? internship.createdBy._id
        : internship.createdBy;
    if (
      creatorId &&
      notificationService &&
      typeof notificationService.notifySafely === 'function' &&
      [
        INTERNSHIP_STATUS.PUBLISHED,
        INTERNSHIP_STATUS.REJECTED,
        INTERNSHIP_STATUS.PAUSED,
      ].includes(nextStatus)
    ) {
      await notificationService.notifySafely({
        user: creatorId,
        type: NOTIFICATION_TYPES.INTERNSHIP_STATUS,
        title: `Internship ${nextStatus}`,
        message:
          nextStatus === INTERNSHIP_STATUS.REJECTED
            ? `Your internship "${internship.title}" was rejected: ${internship.rejectionReason}`
            : `Your internship "${internship.title}" is now ${nextStatus}.`,
        metadata: {
          internshipId: String(internship._id || internship.id),
          status: nextStatus,
        },
        dedupeKey: `internship:${String(internship._id || internship.id)}:${nextStatus}`,
      });
    }

    return {
      internship: sanitizeAdminInternship(internship),
    };
  }

  async function listReports(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = {};

    if (query.status) {
      filter.status = query.status;
    }
    if (query.targetType) {
      filter.targetType = query.targetType;
    }
    if (query.search) {
      filter.reason = new RegExp(escapeRegex(query.search), 'i');
    }

    const [items, total] = await Promise.all([
      ReportModel.find(filter)
        .populate('reporter', 'fullName email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ReportModel.countDocuments(filter),
    ]);

    return {
      reports: items.map((item) => sanitizeAdminReport(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getReportById(reportId) {
    const report = await ReportModel.findById(reportId).populate('reporter', 'fullName email');
    if (!report) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Report not found');
    }

    let targetSummary = null;
    if (report.targetType === REPORT_TARGET_TYPES.INTERNSHIP) {
      const internship = await InternshipModel.findById(report.targetId);
      if (internship) {
        targetSummary = {
          id: String(internship._id || internship.id),
          title: internship.title,
          slug: internship.slug ?? null,
          status: internship.status,
        };
      }
    } else if (report.targetType === REPORT_TARGET_TYPES.ORGANIZATION) {
      const org = await OrganizationModel.findById(report.targetId);
      if (org) {
        targetSummary = {
          id: String(org._id || org.id),
          organizationName: org.organizationName,
          slug: org.slug ?? null,
          status: org.status,
        };
      }
    }

    return {
      report: sanitizeAdminReport(report, targetSummary),
    };
  }

  async function updateReportStatus(adminId, reportId, input) {
    const report = await ReportModel.findById(reportId).populate('reporter', 'fullName email');
    if (!report) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Report not found');
    }

    const previousStatus = report.status;
    const nextStatus = input.status;

    if (previousStatus === nextStatus) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, `Report is already ${nextStatus}`);
    }

    const allowed = ALLOWED_REPORT_TRANSITIONS[previousStatus] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid report status transition from ${previousStatus} to ${nextStatus}`
      );
    }

    const note = input.resolutionNote ?? input.resolutionNotes ?? null;
    report.status = nextStatus;
    if (nextStatus === REPORT_STATUSES.RESOLVED || nextStatus === REPORT_STATUSES.DISMISSED) {
      report.resolvedBy = adminId;
      report.resolvedAt = new Date();
      report.resolutionNote = note ? String(note).trim() : null;
    } else if (nextStatus === REPORT_STATUSES.OPEN) {
      report.resolvedBy = null;
      report.resolvedAt = null;
      report.resolutionNote = null;
    } else if (note !== null) {
      report.resolutionNote = String(note).trim();
    }

    await report.save();

    await recordAuditLog({
      adminId,
      action: `REPORT_${nextStatus.toUpperCase()}`,
      targetType: 'Report',
      targetId: report._id || report.id,
      details: {
        previousStatus,
        status: nextStatus,
        resolutionNote: report.resolutionNote ?? null,
      },
    });

    const reporterId =
      report.reporter && typeof report.reporter === 'object' && report.reporter._id
        ? report.reporter._id
        : report.reporter;
    if (
      reporterId &&
      notificationService &&
      typeof notificationService.notifySafely === 'function' &&
      (nextStatus === REPORT_STATUSES.RESOLVED || nextStatus === REPORT_STATUSES.DISMISSED)
    ) {
      await notificationService.notifySafely({
        user: reporterId,
        type: NOTIFICATION_TYPES.REPORT_UPDATE,
        title: `Report ${nextStatus}`,
        message: `Your report regarding ${report.targetType} has been marked as ${nextStatus}.`,
        metadata: {
          reportId: String(report._id || report.id),
          status: nextStatus,
        },
        dedupeKey: `report:${String(report._id || report.id)}:${nextStatus}`,
      });
    }

    return {
      report: sanitizeAdminReport(report),
    };
  }

  async function getSettings() {
    const setting = await PlatformSettingModel.findOne({
      key: STUDENT_REGISTRATION_SETTING_KEY,
    });
    return {
      settings: {
        studentRegistrationOpen: setting ? Boolean(setting.value) : true,
      },
      updatedAt: setting?.updatedAt ?? null,
      updatedBy: setting?.updatedBy ? String(setting.updatedBy) : null,
    };
  }

  async function updateSettings(adminId, input) {
    const nextValue = Boolean(input.studentRegistrationOpen);
    let setting = await PlatformSettingModel.findOne({
      key: STUDENT_REGISTRATION_SETTING_KEY,
    });

    if (setting) {
      setting.value = nextValue;
      setting.updatedBy = adminId;
      await setting.save();
    } else {
      const created = await PlatformSettingModel.create({
        key: STUDENT_REGISTRATION_SETTING_KEY,
        value: nextValue,
        description: 'Controls whether new student registrations are open.',
        isPublic: true,
        updatedBy: adminId,
      });
      setting = Array.isArray(created) ? created[0] : created;
    }

    await recordAuditLog({
      adminId,
      action: 'PLATFORM_SETTING_UPDATED',
      targetType: 'PlatformSetting',
      targetId: setting._id || setting.id || null,
      details: {
        key: STUDENT_REGISTRATION_SETTING_KEY,
        value: nextValue,
      },
    });

    return {
      settings: {
        studentRegistrationOpen: Boolean(setting.value),
      },
      updatedAt: setting.updatedAt ?? null,
      updatedBy: setting.updatedBy ? String(setting.updatedBy) : String(adminId),
    };
  }

  async function listAuditLogs(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = {};

    if (query.action) {
      filter.action = query.action;
    }
    if (query.targetType) {
      filter.targetType = query.targetType;
    }
    if (query.adminId) {
      filter.admin = query.adminId;
    }

    const [items, total] = await Promise.all([
      AuditLogModel.find(filter)
        .populate('admin', 'fullName email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      AuditLogModel.countDocuments(filter),
    ]);

    return {
      auditLogs: items.map((item) => sanitizeAuditLog(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function listApplications(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = {};

    if (query.status) {
      filter.status = query.status;
    }

    const [items, total] = await Promise.all([
      ApplicationModel.find(filter)
        .populate('student', 'fullName email')
        .populate('internship', 'title slug category workMode')
        .populate('organization', 'organizationName slug')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ApplicationModel.countDocuments(filter),
    ]);

    return {
      applications: items.map((app) => {
        const plain = typeof app.toJSON === 'function' ? app.toJSON() : { ...app };
        return {
          id: String(plain._id || plain.id),
          studentName: plain.student?.fullName || 'Student',
          studentEmail: plain.student?.email || '',
          internshipTitle: plain.internship?.title || 'Internship',
          organizationName: plain.organization?.organizationName || 'Organization',
          status: plain.status,
          coverNote: plain.coverNote ?? '',
          resumeUrl: plain.resumeUrl,
          appliedAt: plain.createdAt ?? null,
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  return {
    getDashboardStats,
    getAdminProfile,
    listStudents,
    getStudentById,
    updateStudentStatus,
    listOrganizations,
    getOrganizationById,
    updateOrganizationStatus,
    listInternships,
    getInternshipById,
    updateInternshipStatus,
    listApplications,
    listReports,
    getReportById,
    updateReportStatus,
    getSettings,
    updateSettings,
    listAuditLogs,
  };
}

export const adminService = createAdminService();
