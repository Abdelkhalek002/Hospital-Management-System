// Importing dependencies
import UserRepository from "../modules/user/user.repository.js";

// To check if the code is in Arabic or not
export const isArabic = (value) => {
  return /^[؀-ۿـ\s]+$/u.test(value);
};

const cairoDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Cairo" });

export const isValidDate = (value) => {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (!match) return false;

  const [, day, offset] = match;
  const midnight = Date.parse(day);
  // Date.parse rolls impossible dates such as February 30 into March.
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) {
    return false;
  }

  // Dates and local times already represent Cairo calendar days.
  const timestamp = offset ? Date.parse(value.replace(" ", "T")) : midnight;
  if (!Number.isFinite(timestamp)) return false;
  const appointmentDay = offset ? cairoDay.format(timestamp) : day;
  return appointmentDay >= cairoDay.format(Date.now());
};

// To check if the account is verified
export const isVerified = async (email) => {
  return await new UserRepository().isVerified(email);
};

export const matchesDomain = (email, configuredDomain) => {
  if (!email || !configuredDomain) return false;
  const target = configuredDomain.replace(/^@/, "").toLowerCase().trim();
  if (!target) return false;
  const emailDomain = (email.split("@")[1] || "").toLowerCase().trim();
  return emailDomain === target || emailDomain.endsWith("." + target);
};

// Allow any valid email for regular user registration
export const isAllowedEmail = () => true;

export const isAdminAllowedEmail = (value) => {
  return (
    matchesDomain(value, process.env.SUPER_ADMIN_EMAIL_DOMAIN) ||
    matchesDomain(value, process.env.ADMIN_EMAIL_DOMAIN)
  );
};

export const isAllowedEmailForLogin = () => true;

export const otpExist = (_, { req }) => {
  return req.body.OTP || req.body.otp;
};
