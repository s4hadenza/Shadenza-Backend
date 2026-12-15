import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';
import { Internship } from '../models/Internship.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { SavedInternship } from '../models/SavedInternship.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';

const TERMINAL_INTERNSHIP_STATUSES = new Set([
  INTERNSHIP_STATUS.CLOSED,
  INTERNSHIP_STATUS.REJECTED,
]);

const ALLOWED_ORG_STATUS_TRANSITIONS = Object.freeze({
  [INTERNSHIP_STATUS.DRAFT]: [
    INTERNSHIP_STATUS.PUBLISHED,
    INTERNSHIP_STATUS.PENDING_REVIEW,
    INTERNSHIP_STATUS.CLOSED,
  ],
  [INTERNSHIP_STATUS.PENDING_REVIEW]: [
    INTERNSHIP_STATUS.PUBLISHED,
    INTERNSHIP_STATUS.DRAFT,
    INTERNSHIP_STATUS.CLOSED,
  ],
  [INTERNSHIP_STATUS.PUBLISHED]: [INTERNSHIP_STATUS.PAUSED, INTERNSHIP_STATUS.CLOSED],
  [INTERNSHIP_STATUS.PAUSED]: [
    INTERNSHIP_STATUS.PUBLISHED,
    INTERNSHIP_STATUS.CLOSED,
    INTERNSHIP_STATUS.PENDING_REVIEW,
  ],
  [INTERNSHIP_STATUS.CLOSED]: [],
  [INTERNSHIP_STATUS.REJECTED]: [],
});

const UPDATABLE_INTERNSHIP_FIELDS = [
  'title',
  'description',
  'responsibilities',
  'requirements',
  'skills',
  'category',
  'workMode',
  'location',
  'durationMonths',
  'openings',
  'applicationDeadline',
];

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildInternshipSlug(title) {
  const base = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'internship'}-${suffix}`;
}

function sanitizePublicOrganization(org) {
  if (!org || typeof org !== 'object' || !org.organizationName) {
    return org ? String(org) : null;
  }
  return {
    id: String(org._id || org.id),
    organizationName: org.organizationName,
    slug: org.slug ?? null,
    logoUrl: org.logoUrl ?? null,
    location: org.location ?? '',
    industry: org.industry ?? '',
    orgType: org.orgType ?? '',
    website: org.website ?? null,
  };
}

function sanitizeInternship(doc, { publicView = false } = {}) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const result = {
    id: String(plain._id || plain.id),
    organization: publicView
      ? sanitizePublicOrganization(plain.organization)
      : typeof plain.organization === 'object' && plain.organization?._id
        ? String(plain.organization._id)
        : String(plain.organization),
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
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };

  if (!publicView) {
    result.rejectionReason = plain.rejectionReason ?? null;
    result.reviewedAt = plain.reviewedAt ?? null;
  }

  return result;
}

/**
 * Factory for internship management, public browsing, and saved internships service.
 */
export function createInternshipService({
  InternshipModel = Internship,
  SavedInternshipModel = SavedInternship,
  OrganizationModel = Organization,
} = {}) {
  async function createInternship(organization, userId, input) {
    if (!organization || organization.status !== ORGANIZATION_STATUSES.APPROVED) {
      throw new ApiError(
        HTTP_STATUS.FORBIDDEN,
        'Organization must be approved by admin to create internships'
      );
    }

    const requestedStatus = input.status || INTERNSHIP_STATUS.PUBLISHED;
    if (
      requestedStatus !== INTERNSHIP_STATUS.DRAFT &&
      requestedStatus !== INTERNSHIP_STATUS.PENDING_REVIEW &&
      requestedStatus !== INTERNSHIP_STATUS.PUBLISHED
    ) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'New internships can only be created as draft, pending_review, or published'
      );
    }

    const slug = buildInternshipSlug(input.title);
    const created = await InternshipModel.create({
      organization: organization._id || organization.id,
      createdBy: userId,
      title: input.title,
      slug,
      description: input.description,
      responsibilities: input.responsibilities || [],
      requirements: input.requirements || [],
      skills: input.skills || [],
      category: input.category,
      workMode: input.workMode,
      location: input.location || '',
      durationMonths: input.durationMonths,
      stipend: input.stipend || { isPaid: false, amount: 0, currency: 'USD' },
      openings: input.openings ?? 1,
      applicationDeadline: input.applicationDeadline,
      status: requestedStatus,
    });

    const internship = Array.isArray(created) ? created[0] : created;
    return { internship: sanitizeInternship(internship) };
  }

  async function listOrganizationInternships(organization, query = {}) {
    const orgId = String(organization._id || organization.id);
    const { page, limit, skip } = parsePagination(query);

    const filter = { organization: orgId };
    if (query.status) {
      filter.status = query.status;
    }
    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { skills: regex }];
    }

    const [items, total] = await Promise.all([
      InternshipModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      InternshipModel.countDocuments(filter),
    ]);

    return {
      internships: items.map((item) => sanitizeInternship(item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function findOwnedInternship(organization, internshipId) {
    const orgId = String(organization._id || organization.id);
    const internship = await InternshipModel.findById(internshipId);
    if (!internship) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
    }

    const ownerOrgId =
      typeof internship.organization === 'object' && internship.organization?._id
        ? String(internship.organization._id)
        : String(internship.organization);

    if (ownerOrgId !== orgId) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You do not have access to this internship');
    }

    return internship;
  }

  async function getOrganizationInternshipById(organization, internshipId) {
    const internship = await findOwnedInternship(organization, internshipId);
    return { internship: sanitizeInternship(internship) };
  }

  async function updateOrganizationInternship(organization, internshipId, input) {
    const internship = await findOwnedInternship(organization, internshipId);

    if (TERMINAL_INTERNSHIP_STATUSES.has(internship.status)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Cannot edit an internship in ${internship.status} status`
      );
    }

    if (input.status !== undefined && input.status !== internship.status) {
      const allowed = ALLOWED_ORG_STATUS_TRANSITIONS[internship.status] || [];
      if (!allowed.includes(input.status)) {
        throw new ApiError(
          HTTP_STATUS.BAD_REQUEST,
          `Invalid status transition from ${internship.status} to ${input.status}`
        );
      }
      internship.status = input.status;
    }

    for (const field of UPDATABLE_INTERNSHIP_FIELDS) {
      if (Object.hasOwn(input, field) && input[field] !== undefined) {
        internship[field] = input[field];
      }
    }

    if (input.stipend && typeof input.stipend === 'object') {
      internship.stipend = {
        isPaid: input.stipend.isPaid ?? internship.stipend?.isPaid ?? false,
        amount: input.stipend.amount ?? internship.stipend?.amount ?? 0,
        currency: input.stipend.currency ?? internship.stipend?.currency ?? 'USD',
      };
    }

    await internship.save();
    return { internship: sanitizeInternship(internship) };
  }

  async function updateOrganizationInternshipStatus(organization, internshipId, nextStatus) {
    const internship = await findOwnedInternship(organization, internshipId);

    if (nextStatus === INTERNSHIP_STATUS.REJECTED) {
      throw new ApiError(
        HTTP_STATUS.FORBIDDEN,
        'Organizations cannot mark internships as rejected'
      );
    }

    if (internship.status === nextStatus) {
      return { internship: sanitizeInternship(internship) };
    }

    const allowed = ALLOWED_ORG_STATUS_TRANSITIONS[internship.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        `Invalid status transition from ${internship.status} to ${nextStatus}`
      );
    }

    internship.status = nextStatus;
    await internship.save();
    return { internship: sanitizeInternship(internship) };
  }

  async function listPublicInternships(query = {}) {
    const { page, limit, skip } = parsePagination(query);

    const filter = {
      status: INTERNSHIP_STATUS.PUBLISHED,
      applicationDeadline: { $gt: new Date() },
    };

    if (query.category) {
      filter.category = new RegExp(`^${escapeRegex(query.category)}$`, 'i');
    }
    if (query.workMode) {
      filter.workMode = query.workMode;
    }
    if (query.location) {
      filter.location = new RegExp(escapeRegex(query.location), 'i');
    }
    if (typeof query.isPaid === 'boolean') {
      filter['stipend.isPaid'] = query.isPaid;
    }
    if (query.minStipend !== undefined || query.maxStipend !== undefined) {
      filter['stipend.amount'] = {};
      if (query.minStipend !== undefined) {
        filter['stipend.amount'].$gte = Number(query.minStipend);
      }
      if (query.maxStipend !== undefined) {
        filter['stipend.amount'].$lte = Number(query.maxStipend);
      }
    }
    if (query.durationMonths !== undefined) {
      filter.durationMonths = Number(query.durationMonths);
    }
    if (query.skills) {
      const rawSkills = Array.isArray(query.skills)
        ? query.skills
        : String(query.skills)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      if (rawSkills.length > 0) {
        filter.skills = {
          $in: rawSkills.map((skill) => new RegExp(`^${escapeRegex(skill)}$`, 'i')),
        };
      }
    }
    if (query.search) {
      const regex = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { skills: regex }];
    }

    let sortSpec = { createdAt: -1 };
    if (query.sort === 'oldest') {
      sortSpec = { createdAt: 1 };
    } else if (query.sort === 'deadline') {
      sortSpec = { applicationDeadline: 1 };
    }

    if (typeof InternshipModel.aggregate === 'function') {
      const orgCollectionName = OrganizationModel?.collection?.name || 'organizations';
      const [aggResult] = await InternshipModel.aggregate([
        { $match: filter },
        {
          $lookup: {
            from: orgCollectionName,
            localField: 'organization',
            foreignField: '_id',
            as: 'organizationDoc',
          },
        },
        { $unwind: '$organizationDoc' },
        { $match: { 'organizationDoc.status': ORGANIZATION_STATUSES.APPROVED } },
        { $sort: sortSpec },
        {
          $facet: {
            items: [
              { $skip: skip },
              { $limit: limit },
              {
                $addFields: {
                  organization: {
                    _id: '$organizationDoc._id',
                    organizationName: '$organizationDoc.organizationName',
                    slug: '$organizationDoc.slug',
                    logoUrl: '$organizationDoc.logoUrl',
                    location: '$organizationDoc.location',
                    industry: '$organizationDoc.industry',
                    orgType: '$organizationDoc.orgType',
                    website: '$organizationDoc.website',
                  },
                },
              },
              { $project: { organizationDoc: 0 } },
            ],
            meta: [{ $count: 'total' }],
          },
        },
      ]);

      const items = aggResult?.items || [];
      const total = aggResult?.meta?.[0]?.total || 0;

      return {
        internships: items.map((item) => sanitizeInternship(item, { publicView: true })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    }

    if (OrganizationModel && typeof OrganizationModel.find === 'function') {
      const approvedOrgs = await OrganizationModel.find({
        status: ORGANIZATION_STATUSES.APPROVED,
      });
      const approvedOrgIds = approvedOrgs.map((org) => org._id || org.id);
      filter.organization = { $in: approvedOrgIds };
    }

    const [items, total] = await Promise.all([
      InternshipModel.find(filter)
        .populate('organization', 'organizationName slug logoUrl location industry orgType website status')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit),
      InternshipModel.countDocuments(filter),
    ]);

    return {
      internships: items.map((item) => sanitizeInternship(item, { publicView: true })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getPublicInternshipById(internshipId) {
    const internship = await InternshipModel.findById(internshipId).populate(
      'organization',
      'organizationName slug logoUrl location industry orgType website status'
    );

    if (
      !internship ||
      internship.status !== INTERNSHIP_STATUS.PUBLISHED ||
      !internship.applicationDeadline ||
      new Date(internship.applicationDeadline).getTime() <= Date.now()
    ) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
    }

    if (internship.organization && typeof internship.organization === 'object' && internship.organization.status) {
      if (internship.organization.status !== ORGANIZATION_STATUSES.APPROVED) {
        throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
      }
    } else if (OrganizationModel && typeof OrganizationModel.findById === 'function') {
      const org = await OrganizationModel.findById(internship.organization);
      if (!org || org.status !== ORGANIZATION_STATUSES.APPROVED) {
        throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Internship not found');
      }
    }

    return {
      internship: sanitizeInternship(internship, { publicView: true }),
    };
  }

  async function saveInternship(studentUserId, internshipId) {
    const internship = await InternshipModel.findById(internshipId);
    if (
      !internship ||
      internship.status !== INTERNSHIP_STATUS.PUBLISHED ||
      !internship.applicationDeadline ||
      new Date(internship.applicationDeadline).getTime() <= Date.now()
    ) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Only active published internships can be saved'
      );
    }

    if (OrganizationModel && typeof OrganizationModel.findById === 'function') {
      const orgId =
        typeof internship.organization === 'object' && internship.organization?._id
          ? internship.organization._id
          : internship.organization;
      const org = await OrganizationModel.findById(orgId);
      if (!org || org.status !== ORGANIZATION_STATUSES.APPROVED) {
        throw new ApiError(
          HTTP_STATUS.BAD_REQUEST,
          'Only active published internships can be saved'
        );
      }
    }

    const existing = await SavedInternshipModel.findOne({
      student: studentUserId,
      internship: internshipId,
    });
    if (existing) {
      throw new ApiError(HTTP_STATUS.CONFLICT, 'Internship is already saved');
    }

    try {
      const created = await SavedInternshipModel.create({
        student: studentUserId,
        internship: internshipId,
      });
      const saved = Array.isArray(created) ? created[0] : created;
      return {
        savedInternship: {
          id: String(saved._id || saved.id),
          student: String(saved.student),
          internship: String(saved.internship),
          createdAt: saved.createdAt ?? null,
        },
      };
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(HTTP_STATUS.CONFLICT, 'Internship is already saved');
      }
      throw err;
    }
  }

  async function unsaveInternship(studentUserId, internshipId) {
    const deleted = await SavedInternshipModel.findOneAndDelete({
      student: studentUserId,
      internship: internshipId,
    });
    if (!deleted) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Saved internship not found');
    }
    return { removed: true };
  }

  async function listSavedInternships(studentUserId, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const now = new Date();

    if (typeof SavedInternshipModel.aggregate === 'function') {
      const internshipCollectionName = InternshipModel?.collection?.name || 'internships';
      const orgCollectionName = OrganizationModel?.collection?.name || 'organizations';
      const studentObjId = mongoose.Types.ObjectId.isValid(String(studentUserId))
        ? new mongoose.Types.ObjectId(String(studentUserId))
        : studentUserId;

      const [aggResult] = await SavedInternshipModel.aggregate([
        { $match: { student: studentObjId } },
        {
          $lookup: {
            from: internshipCollectionName,
            localField: 'internship',
            foreignField: '_id',
            as: 'internshipDoc',
          },
        },
        { $unwind: '$internshipDoc' },
        {
          $match: {
            'internshipDoc.status': INTERNSHIP_STATUS.PUBLISHED,
            'internshipDoc.applicationDeadline': { $gt: now },
          },
        },
        {
          $lookup: {
            from: orgCollectionName,
            localField: 'internshipDoc.organization',
            foreignField: '_id',
            as: 'organizationDoc',
          },
        },
        { $unwind: '$organizationDoc' },
        { $match: { 'organizationDoc.status': ORGANIZATION_STATUSES.APPROVED } },
        { $sort: { createdAt: -1 } },
        {
          $facet: {
            items: [
              { $skip: skip },
              { $limit: limit },
              {
                $addFields: {
                  internship: {
                    $mergeObjects: [
                      '$internshipDoc',
                      {
                        organization: {
                          _id: '$organizationDoc._id',
                          organizationName: '$organizationDoc.organizationName',
                          slug: '$organizationDoc.slug',
                          logoUrl: '$organizationDoc.logoUrl',
                          location: '$organizationDoc.location',
                          industry: '$organizationDoc.industry',
                          orgType: '$organizationDoc.orgType',
                          website: '$organizationDoc.website',
                        },
                      },
                    ],
                  },
                },
              },
              { $project: { internshipDoc: 0, organizationDoc: 0 } },
            ],
            meta: [{ $count: 'total' }],
          },
        },
      ]);

      const items = aggResult?.items || [];
      const total = aggResult?.meta?.[0]?.total || 0;

      return {
        savedInternships: items.map((item) => ({
          id: String(item._id || item.id),
          savedAt: item.createdAt ?? null,
          internship: sanitizeInternship(item.internship, { publicView: true }),
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    }

    const allSaved = await SavedInternshipModel.find({ student: studentUserId })
      .populate('internship')
      .sort({ createdAt: -1 });

    let approvedOrgIds = null;
    if (OrganizationModel && typeof OrganizationModel.find === 'function') {
      const approvedOrgs = await OrganizationModel.find({
        status: ORGANIZATION_STATUSES.APPROVED,
      });
      approvedOrgIds = new Set(approvedOrgs.map((o) => String(o._id || o.id)));
    }

    const eligibleSaved = allSaved.filter((item) => {
      const intern = item.internship;
      if (!intern || typeof intern !== 'object' || !intern.title) return false;
      if (intern.status !== INTERNSHIP_STATUS.PUBLISHED) return false;
      if (!intern.applicationDeadline || new Date(intern.applicationDeadline).getTime() <= now.getTime()) {
        return false;
      }
      if (approvedOrgIds) {
        const orgId =
          typeof intern.organization === 'object' && intern.organization?._id
            ? String(intern.organization._id)
            : String(intern.organization);
        if (!approvedOrgIds.has(orgId)) return false;
      }
      return true;
    });

    const total = eligibleSaved.length;
    const paged = eligibleSaved.slice(skip, skip + limit);

    return {
      savedInternships: paged.map((item) => ({
        id: String(item._id || item.id),
        savedAt: item.createdAt ?? null,
        internship: sanitizeInternship(item.internship, { publicView: true }),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  return {
    createInternship,
    listOrganizationInternships,
    getOrganizationInternshipById,
    updateOrganizationInternship,
    updateOrganizationInternshipStatus,
    listPublicInternships,
    getPublicInternshipById,
    saveInternship,
    unsaveInternship,
    listSavedInternships,
  };
}

export const internshipService = createInternshipService();
