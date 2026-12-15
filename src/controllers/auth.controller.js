import { getEnv } from '../config/env.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { authService as defaultAuthService } from '../services/auth.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  setAuthCookies,
} from '../utils/cookies.js';

function resolveRefreshToken(req) {
  return (
    req.cookies?.[REFRESH_COOKIE_NAME] ||
    (typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()
      ? req.body.refreshToken.trim()
      : undefined)
  );
}

function formatSessionResponse(data, tokens) {
  return {
    ...data,
    ...(tokens?.accessToken ? { accessToken: tokens.accessToken } : {}),
    ...(tokens?.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
  };
}

/**
 * Factory for authentication HTTP handlers.
 */
export function createAuthController(service = defaultAuthService, { getEnvConfig = getEnv } = {}) {
  return {
    registerStudent: asyncHandler(async (req, res) => {
      const result = await service.registerStudent(req.body);
      res
        .status(HTTP_STATUS.CREATED)
        .json(
          new ApiResponse(
            HTTP_STATUS.CREATED,
            'Student registered successfully. Please verify your email with the OTP sent.',
            result
          )
        );
    }),

    registerOrganization: asyncHandler(async (req, res) => {
      const result = await service.registerOrganization(req.body);
      res
        .status(HTTP_STATUS.CREATED)
        .json(
          new ApiResponse(
            HTTP_STATUS.CREATED,
            'Organization registered successfully. Please verify your email and await admin approval.',
            result
          )
        );
    }),

    verifyEmail: asyncHandler(async (req, res) => {
      const result = await service.verifyEmail(req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Email verified successfully.', result));
    }),

    resendOtp: asyncHandler(async (req, res) => {
      const result = await service.resendOtp(req.body);
      res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, result.message, null));
    }),

    login: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const { tokens, ...data } = await service.login(req.body, env);
      setAuthCookies(res, tokens, env);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Logged in successfully.', formatSessionResponse(data, tokens)));
    }),

    refresh: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const rawRefreshToken = resolveRefreshToken(req);
      try {
        const { tokens, ...data } = await service.refreshTokens(rawRefreshToken, env);
        setAuthCookies(res, tokens, env);
        res
          .status(HTTP_STATUS.OK)
          .json(
            new ApiResponse(HTTP_STATUS.OK, 'Tokens refreshed successfully.', formatSessionResponse(data, tokens))
          );
      } catch (err) {
        if (
          err instanceof ApiError &&
          (err.statusCode === HTTP_STATUS.UNAUTHORIZED ||
            err.statusCode === HTTP_STATUS.FORBIDDEN)
        ) {
          clearAuthCookies(res, env);
        }
        throw err;
      }
    }),

    logout: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const refreshToken = resolveRefreshToken(req);
      const userId = req.user?._id || req.user?.id || null;
      await service.logout({ refreshToken, userId }, env);
      clearAuthCookies(res, env);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Logged out successfully.', null));
    }),

    getCurrentUser: asyncHandler(async (req, res) => {
      const result = await service.getCurrentUser(req.user);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Current user fetched successfully.', result));
    }),

    forgotPassword: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const result = await service.forgotPassword(req.body, env);
      res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, result.message, null));
    }),

    verifyResetOtp: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const result = await service.verifyResetOtp(req.body, env);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Password reset OTP verified successfully.', result));
    }),

    resetPassword: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      await service.resetPassword(req.body);
      clearAuthCookies(res, env);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Password reset successfully.', null));
    }),

    googleLogin: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const { tokens, ...data } = await service.googleLogin(req.body, env);
      setAuthCookies(res, tokens, env);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(
            HTTP_STATUS.OK,
            'Logged in with Google successfully.',
            formatSessionResponse(data, tokens)
          )
        );
    }),

    changePassword: asyncHandler(async (req, res) => {
      const env = getEnvConfig();
      const userId = req.user?._id || req.user?.id;
      const { tokens } = await service.changePassword(userId, req.body, env);
      setAuthCookies(res, tokens, env);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Password changed successfully.', null));
    }),
  };
}

export const authController = createAuthController();
