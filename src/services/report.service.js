import { HTTP_STATUS } from '../constants/httpStatus.js';
import { Internship } from '../models/Internship.js';
import { Organization } from '../models/Organization.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES, Report } from '../models/Report.js';
import { ApiError } from '../utils/ApiError.js';

function sanitizeReport(doc) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  return {
    id: String(plain._id || plain.id),
    reporter: String(plain.reporter),
    targetType: plain.targetType,
    targetId: String(plain.targetId),
    reason: plain.reason,
    description: plain.description ?? '',
    status: plain.status,
    resolvedBy: plain.resolvedBy ? String(plain.resolvedBy) : null,
    resolvedAt: plain.resolvedAt ?? null,
    resolutionNote: plain.resolutionNote ?? null,
    createdAt: plain.createdAt ?? null,
  };
}

/**
 * Factory for student abuse/content reporting service.
 */
export function createReportService({
  ReportModel = Report,
  InternshipModel = Internship,
  OrganizationModel = Organization,
} = {}) {
  async function createReport(reporterUserId, input) {
    if (!reporterUserId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    if (input.targetType === REPORT_TARGET_TYPES.INTERNSHIP) {
      const internship = await InternshipModel.findById(input.targetId);
      if (!internship) {
        throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
      }
    } else if (input.targetType === REPORT_TARGET_TYPES.ORGANIZATION) {
      const org = await OrganizationModel.findById(input.targetId);
      if (!org) {
        throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Organization not found');
      }
    }

    const existing = await ReportModel.findOne({
      reporter: reporterUserId,
      targetType: input.targetType,
      targetId: input.targetId,
      status: { $in: [REPORT_STATUSES.OPEN, REPORT_STATUSES.REVIEWED] },
    });
    if (existing) {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        'You have already submitted an active report for this item'
      );
    }

    const created = await ReportModel.create({
      reporter: reporterUserId,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      description: input.description || '',
      status: REPORT_STATUSES.OPEN,
    });
    const report = Array.isArray(created) ? created[0] : created;

    return {
      report: sanitizeReport(report),
    };
  }

  return {
    createReport,
  };
}

export const reportService = createReportService();
