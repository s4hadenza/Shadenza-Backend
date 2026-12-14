/**
 * Platform user roles.
 * Public signup may only assign STUDENT or ORGANIZATION.
 */
export const ROLES = Object.freeze({
  STUDENT: 'student',
  ORGANIZATION: 'organization',
  ADMIN: 'admin',
});

export const PUBLIC_SIGNUP_ROLES = Object.freeze([
  ROLES.STUDENT,
  ROLES.ORGANIZATION,
]);
