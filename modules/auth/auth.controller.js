// IMPORTING DEPENDENCIES
import asyncHandler from "express-async-handler";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";

import * as authService from "./auth.service.js";
import { StatusCode } from "../../utils/status-codes.js";
import { UserType } from "../../utils/user-types.js";
import { pick } from "../../utils/pick-from-body-request.js";
import ApiError from "../../utils/api-error.js";
import { verifyToken } from "./jwt.service.js";
import { matchesDomain } from "../../utils/custom-validators.js";
import { rolePermissions } from "../../utils/permissions.js";
import { recordAuditLog } from "../../utils/audit-log.js";
import { AuditAction } from "../../utils/audit-actions.js";


dotenv.config();

const getCookieOptions = (req) => ({
  maxAge: Number(process.env.JWT_COOKIE_EXPIRES_IN) * 24 * 60 * 60 * 1000,
  httpOnly: true,
  secure: req.secure || req.headers["x-forwarded-proto"] === "https",
  sameSite: "lax",
});

const getClearCookieOptions = (req) => {
  const cookieOptions = getCookieOptions(req);
  return {
    httpOnly: cookieOptions.httpOnly,
    secure: cookieOptions.secure,
    sameSite: cookieOptions.sameSite,
  };
};

//----------------------------------SIGNUP---------------------------------------
const allowedFields = [
  "username",
  "email",
  "password",
  "national_id",
  "nationality_id",
  "level_id",
  "gov_id",
  "faculty_id",
  "gender",
  "birth_date",
  "phone_number",
  "user_profile_photo",
  "national_id_file",
  "fees_file",
];

export const signup = asyncHandler(async (req, res) => {
  const studentData = pick(req.body, allowedFields);
  const data = await authService.signup(studentData);

  return res.status(StatusCode.CREATED).json({
    status: "success",
    message:
      "تم إنشاء الحساب بنجاح. برجاء تفقد بريدك الإلكتروني لإدخال رمز التحقق لتفعيل الحساب",
    email: data.email,
    requiresVerification: true,
  });
});

//--------------------------------------LOGIN------------------------------------
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const ipAddress =
    req?.headers?.["x-forwarded-for"]?.split(",")?.[0]?.trim() ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    null;
  const userAgent = req?.headers?.["user-agent"]
    ? String(req.headers["user-agent"]).substring(0, 255)
    : null;

  const userLogin = async (userEmail, userPassword) =>
    await authService.login(UserType.USER, userEmail, userPassword, { ipAddress, userAgent });

  const adminLogin = async (adminEmail, adminPassword) =>
    await authService.login(UserType.ADMIN, adminEmail, adminPassword, { ipAddress, userAgent });

  if (!email || !password) {
    return res.status(StatusCode.BAD_REQUEST).json({
      success: false,
      error: "برجاء كتابة الايميل وكلمة المرور",
    });
  }

  const loginFn =
    matchesDomain(email, process.env.SUPER_ADMIN_EMAIL_DOMAIN) ||
    matchesDomain(email, process.env.ADMIN_EMAIL_DOMAIN)
      ? adminLogin
      : userLogin;

  const { token, user } = (await loginFn(email, password)) || {};
  if (!token) {
    throw new ApiError("Login failed", StatusCode.UNAUTHORIZED);
  }

  res.cookie("jwt", token, getCookieOptions(req));

  if (user?.role && user?.role !== "USER") {
    recordAuditLog({
      adminId: user.id,
      action: AuditAction.AUTH_ADMIN_LOGIN,
      entityType: "admin",
      entityId: user.id,
      status: "SUCCESS",
      details: { email: user.email, role: user.role },
      ipAddress,
      userAgent,
      method: "تسجيل دخول أدمن للنظام",
    });
  }

  return res.status(StatusCode.OK).json({
    success: true,
    token,
    data: {
      id: user?.id,
      username: user?.username,
      email: user?.email,
      role: user?.role,
      status: user?.status ?? user?.is_active,
      permissions: rolePermissions[user?.role] || [],
    },
  });
});

//--------------------------------------LOGOUT-----------------------------------
export const logout = asyncHandler(async (req, res) => {
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    token = req.headers.authorization.split(" ")[1];
  } else if (req.cookies?.jwt) {
    token = req.cookies.jwt;
  }

  let decoded;
  if (token) {
    try {
      decoded = await verifyToken(token, process.env.JWT_SECRET);
    } catch (error) {
      decoded = jwt.decode(token);
    }
  }

  await authService.logout({
    res,
    userType: decoded?.userType || decoded?.type,
    userId: decoded?.id,
    clearCookieOptions: getClearCookieOptions(req),
  });

  return res.status(StatusCode.OK).json({
    success: true,
    message: "Logged out successfully",
  });
});
