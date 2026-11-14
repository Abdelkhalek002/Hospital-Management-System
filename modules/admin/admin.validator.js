// IMPORTING DEPENDENCIES
import { body } from "express-validator";
import handleValidationErrors from "../../middlewares/validator.middleware.js";
import { roles } from "../../utils/roles.js";

const validAdminRoles = [
  roles.SUPER_ADMIN,
  roles.MEDICAL_TESTS_MANAGER,
  roles.OBSERVER,
  roles.MEDICAL_CHECK_MANAGER,
  roles.COUNTER,
  roles.TRANSFER_CLERK,
];

const roleMap = {
  // Canonical backend enum values
  [roles.SUPER_ADMIN]: roles.SUPER_ADMIN,
  [roles.MEDICAL_TESTS_MANAGER]: roles.MEDICAL_TESTS_MANAGER,
  [roles.OBSERVER]: roles.OBSERVER,
  [roles.MEDICAL_CHECK_MANAGER]: roles.MEDICAL_CHECK_MANAGER,
  [roles.COUNTER]: roles.COUNTER,
  [roles.TRANSFER_CLERK]: roles.TRANSFER_CLERK,

  // Standard case/format variations
  super_admin: roles.SUPER_ADMIN,
  superadmin: roles.SUPER_ADMIN,

  medical_tests_manager: roles.MEDICAL_TESTS_MANAGER,
  medicaltestsmanager: roles.MEDICAL_TESTS_MANAGER,

  medical_check_manager: roles.MEDICAL_CHECK_MANAGER,
  medicalcheckmanager: roles.MEDICAL_CHECK_MANAGER,

  counter: roles.COUNTER,

  transfer_clerk: roles.TRANSFER_CLERK,
  transferclerk: roles.TRANSFER_CLERK,
  transfer: roles.TRANSFER_CLERK,

  observer: roles.OBSERVER,
  viewer: roles.OBSERVER,
};

export const sanitizeRole = (val) => {
  if (typeof val === "string") {
    const raw = val.trim();
    if (roleMap[raw]) return roleMap[raw];
    const key = raw.toLowerCase();
    if (roleMap[key]) return roleMap[key];
    const upperKey = raw.toUpperCase();
    if (roleMap[upperKey]) return roleMap[upperKey];
    const simplified = key.replace(/[-_\s]/g, "");
    if (roleMap[simplified]) return roleMap[simplified];
    return val;
  }
  return val;
};

export const sanitizeStatus = (val) => {
  if (val === true || val === 1 || val === "1") return "ACTIVE";
  if (val === false || val === 0 || val === "0") return "INACTIVE";
  if (typeof val === "string") {
    const upper = val.trim().toUpperCase();
    if (upper === "ACTIVE" || upper === "INACTIVE") return upper;
  }
  return val;
};

export const addNewAdminValidator = [
  body("username")
    .customSanitizer(
      (val, { req }) => val || req.body?.userName || req.body?.name,
    )
    .notEmpty()
    .withMessage("username is required"),
  body("email")
    .notEmpty()
    .withMessage("email is required")
    .isEmail()
    .withMessage("email is not valid"),
  body("password")
    .notEmpty()
    .withMessage("password is required")
    .isLength({ min: 8 })
    .withMessage("password must be at least 8 characters long")
    .matches(/[A-Z]/)
    .withMessage("password must contain at least one uppercase letter")
    .matches(/[a-z]/)
    .withMessage("password must contain at least one lowercase letter")
    .matches(/[\W_]/)
    .withMessage("password must contain at least one symbol/special character"),
  body("role")
    .notEmpty()
    .withMessage("role is required")
    .customSanitizer(sanitizeRole)
    .isIn(validAdminRoles)
    .withMessage("Invalid admin role"),
  body("status")
    .optional()
    .customSanitizer(sanitizeStatus)
    .isIn(["ACTIVE", "INACTIVE"])
    .withMessage("Invalid status value (ACTIVE, INACTIVE)"),
  body("profile_photo").optional(),
  handleValidationErrors,
];

export const updateAdminValidator = [
  body("username")
    .optional()
    .customSanitizer(
      (val, { req }) => val || req.body?.userName || req.body?.name,
    )
    .notEmpty()
    .withMessage("username cannot be empty"),
  body("email")
    .optional()
    .notEmpty()
    .withMessage("email cannot be empty")
    .isEmail()
    .withMessage("email is not valid"),
  body("password")
    .optional()
    .isLength({ min: 8 })
    .withMessage("password must be at least 8 characters long")
    .matches(/[A-Z]/)
    .withMessage("password must contain at least one uppercase letter")
    .matches(/[a-z]/)
    .withMessage("password must contain at least one lowercase letter")
    .matches(/[\W_]/)
    .withMessage("password must contain at least one symbol/special character"),
  body("role")
    .optional()
    .notEmpty()
    .withMessage("role cannot be empty")
    .customSanitizer(sanitizeRole)
    .isIn(validAdminRoles)
    .withMessage("Invalid admin role"),
  body("status")
    .optional()
    .customSanitizer(sanitizeStatus)
    .isIn(["ACTIVE", "INACTIVE"])
    .withMessage("Invalid status value (ACTIVE, INACTIVE)"),
  body("profile_photo").optional(),
  handleValidationErrors,
];

