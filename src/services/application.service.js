import { APPLICATION_STATUS } from '../constants/applicationStatus.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';
import { Application } from '../models/Application.js';
import { Internship } from '../models/Internship.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { StudentProfile, STUDENT_APPROVAL_STATUS } from '../models/StudentProfile.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { notificationService as defaultNotificationService } from './notification.service.js';

const ALLOWED_APPLICATION_TRANSITIONS = Object.freeze({
  [APPLICATION_STATUS.APPLIED]: [
    APPLICATION_STATUS.SHORTLISTED,
    APPLICATION_STATUS.REJECTED,
    APPLICATION_STATUS.SELECTED,
  ],
  [APPLICATION_STATUS.SHORTLISTED]: [
    APPLICATION_STATUS.SELECTED,
    APPLICATION_STATUS.REJECTED,
  ],
  [APPLICATION_STATUS.SELECTED]: [],
  [APPLICATION_STATUS.REJECTED]: [],
});

function extractRefId(value) {
  if (!value) return null;
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
}

function sanitizeInternshipSummary(internship) {
  if (!internship || typeof internship !== 'object' || !internship.title) {
    return extractRefId(internship);
  }
  return {
    id: String(internship._id || internship.id),
    title: internship.title,
    slug: internship.slug ?? null,
    category: internship.category ?? null,
    workMode: internship.workMode ?? null,
    location: internship.location ?? '',
    status: internship.status ?? null,
    applicationDeadline: internship.applicationDeadline ?? null,
  };
}

function sanitizeStudentSummary(studentUser, studentProfile) {
  const userObj =
    studentUser && typeof studentUser === 'object' && studentUser.email
      ? {
          id: String(studentUser._id || studentUser.id),
          fullName: studentUser.fullName,
          email: studentUser.email,
        }
      : { id: extractRefId(studentUser) };

  if (studentProfile) {
    userObj.profile = {
      headline: studentProfile.headline ?? '',
      university: studentProfile.university ?? '',
      degree: studentProfile.degree ?? '',
      graduationYear: studentProfile.graduationYear ?? null,
      skills: Array.isArray(studentProfile.skills) ? studentProfile.skills : [],
      portfolioUrl: studentProfile.portfolioUrl ?? null,
      linkedinUrl: studentProfile.linkedinUrl ?? null,
      githubUrl: studentProfile.githubUrl ?? null,
      location: studentProfile.location ?? '',
    };
  }

  return userObj;
}

function sanitizeApplication(doc, { includeStudentDetails = false, studentProfile = null } = {}) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const result = {
    id: String(plain._id || plain.id),
    internship: sanitizeInternshipSummary(plain.internship),
    organization: extractRefId(plain.organization),
    student: includeStudentDetails
      ? sanitizeStudentSummary(plain.student, studentProfile)
      : extractRefId(plain.student),
    coverNote: plain.coverNote ?? '',
    resumeUrl: plain.resumeUrl,
    status: plain.status,
    statusUpdatedAt: plain.statusUpdatedAt ?? null,
    statusUpdatedBy: extractRefId(plain.statusUpdatedBy),
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };
  return result;
}

/**
 * Factory for student applications and organization applicant management service.
 */
export function createApplicationService({
  ApplicationModel = Application,
  InternshipModel = Internship,
  StudentProfileModel = StudentProfile,
  OrganizationModel = Organization,
  notificationService = defaultNotificationService,
} = {}) {
  async function submitApplication(studentUserId, input) {
    if (!studentUserId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    const studentProfile = await StudentProfileModel.findOne({ user: studentUserId });
    if (!studentProfile || studentProfile.status !== STUDENT_APPROVAL_STATUS.APPROVED) {
      throw new ApiError(
        HTTP_STATUS.FORBIDDEN,
        'Your student account must be approved by admin before applying'
      );
    }

    const resolvedResumeUrl = input.resumeUrl || studentProfile.resumeUrl;
    if (!resolvedResumeUrl) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Resume URL is required. Provide resumeUrl or save one in your profile'
      );
    }

    const internship = await InternshipModel.findById(input.internshipId);
    if (
      !internship ||
      internship.status !== INTERNSHIP_STATUS.PUBLISHED ||
      new Date(internship.applicationDeadline).getTime() <= Date.now()
    ) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'This internship is not open for applications');
    }

    const orgId = extractRefId(internship.organization);
    const organization = await OrganizationModel.findById(orgId);
    if (!organization || organization.status !== ORGANIZATION_STATUSES.APPROVED) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'This internship is not open for applications');
    }

    const existing = await ApplicationModel.findOne({
      internship: input.internshipId,
      student: studentUserId,
    });
    if (existing) {
      throw new ApiError(HTTP_STATUS.CONFLICT, 'You have already applied to this internship');
    }

    try {
      const created = await ApplicationModel.create({
        internship: input.internshipId,
        student: studentUserId,
        organization: orgId,
        coverNote: input.coverNote || '',
        resumeUrl: resolvedResumeUrl,
        status: APPLICATION_STATUS.APPLIED,
      });
      const application = Array.isArray(created) ? created[0] : created;
      return { application: sanitizeApplication(application) };
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(HTTP_STATUS.CONFLICT, 'You have already applied to this internship');
      }
      throw err;
    }
  }

  async function listMyApplications(studentUserId, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = { student: studentUserId };
    if (query.status) {
      filter.status = query.status;
    }

    const [items, total] = await Promise.all([
      ApplicationModel.find(filter)
        .populate('internship', 'title slug category workMode location status applicationDeadline')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ApplicationModel.countDocuments(filter),
    ]);

    return {
      applications: items.map((item) => sanitizeApplication(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getMyApplicationById(studentUserId, applicationId) {
    const application = await ApplicationModel.findById(applicationId).populate(
      'internship',
      'title slug category workMode location status applicationDeadline'
    );
    if (!application) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Application not found');
    }

    if (extractRefId(application.student) !== String(studentUserId)) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You do not have access to this application');
    }

    return { application: sanitizeApplication(application) };
  }

  async function listOrganizationApplications(organization, query = {}) {
    const orgId = String(organization._id || organization.id);
    const { page, limit, skip } = parsePagination(query);

    const filter = { organization: orgId };
    if (query.status) {
      filter.status = query.status;
    }
    if (query.internshipId) {
      const internship = await InternshipModel.findById(query.internshipId);
      if (!internship) {
        throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
      }
      if (extractRefId(internship.organization) !== orgId) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You do not have access to this internship');
      }
      filter.internship = query.internshipId;
    }

    const [items, total] = await Promise.all([
      ApplicationModel.find(filter)
        .populate('student', 'fullName email')
        .populate('internship', 'title slug category workMode location status applicationDeadline')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ApplicationModel.countDocuments(filter),
    ]);

    const studentIds = [...new Set(items.map((item) => extractRefId(item.student)).filter(Boolean))];
    const profiles =
      studentIds.length > 0 && typeof StudentProfileModel.find === 'function'
        ? await StudentProfileModel.find({ user: { $in: studentIds } })
        : [];
    const profileMap = new Map(profiles.map((p) => [extractRefId(p.user), p]));

    return {
      applications: items.map((item) =>
        sanitizeApplication(item, {
          includeStudentDetails: true,
          studentProfile: profileMap.get(extractRefId(item.student)) || null,
        })
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function findOwnedApplication(organization, applicationId) {
    const orgId = String(organization._id || organization.id);
    const application = await ApplicationModel.findById(applicationId)
      .populate('student', 'fullName email')
      .populate('internship', 'title slug category workMode location status applicationDeadline');

    if (!application) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Application not found');
    }

    if (extractRefId(application.organization) !== orgId) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You do not have access to this application');
    }

    return application;
  }

  async function getOrganizationApplicationById(organization, applicationId) {
    const application = await findOwnedApplication(organization, applicationId);
    const studentId = extractRefId(application.student);
    const studentProfile = studentId
      ? await StudentProfileModel.findOne({ user: studentId })
      : null;

    return {
      application: sanitizeApplication(application, {
        includeStudentDetails: true,
        studentProfile,
      }),
    };
  }

  async function updateOrganizationApplicationStatus(organization, userId, applicationId, nextStatus) {
    const application = await findOwnedApplication(organization, applicationId);
    const studentId = extractRefId(application.student);
    const studentProfile = studentId
      ? await StudentProfileModel.findOne({ user: studentId })
      : null;

    if (application.status === nextStatus) {
      return {
        application: sanitizeApplication(application, {
          includeStudentDetails: true,
          studentProfile,
        }),
      };
    }

    const allowed = ALLOWED_APPLICATION_TRANSITIONS[application.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid application status transition from ${application.status} to ${nextStatus}`
      );
    }

    application.status = nextStatus;
    application.statusUpdatedAt = new Date();
    application.statusUpdatedBy = userId;
    await application.save();

    if (notificationService && typeof notificationService.notifySafely === 'function') {
      const internshipTitle =
        application.internship && typeof application.internship === 'object'
          ? application.internship.title
          : 'your internship application';
      await notificationService.notifySafely({
        user: studentId,
        type: NOTIFICATION_TYPES.APPLICATION_STATUS,
        title: `Application ${nextStatus}`,
        message: `Your application for "${internshipTitle}" has been marked as ${nextStatus}.`,
        metadata: {
          applicationId: String(application._id || application.id),
          status: nextStatus,
        },
        dedupeKey: `app:${String(application._id || application.id)}:${nextStatus}`,
      });
    }

    return {
      application: sanitizeApplication(application, {
        includeStudentDetails: true,
        studentProfile,
      }),
    };
  }

  return {
    submitApplication,
    listMyApplications,
    getMyApplicationById,
    listOrganizationApplications,
    getOrganizationApplicationById,
    updateOrganizationApplicationStatus,
  };
}

export const applicationService = createApplicationService();
