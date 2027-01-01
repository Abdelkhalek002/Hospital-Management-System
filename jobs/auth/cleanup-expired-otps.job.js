import EmailVerification from "../../modules/auth/email-verification/email-verification.repository.js";
import PasswordReset from "../../modules/auth/password-reset/password-reset.repository.js";

async function cleanupInBatches(repository) {
  let total = 0;
  while (true) {
    const deleted = await repository.cleanupConsumedAndExpiredOtps({ batch: true });
    total += deleted;
    if (deleted < 100) return total;
  }
}

export async function cleanupExpiredOtps() {
  const results = await Promise.allSettled([
    cleanupInBatches(new EmailVerification()),
    cleanupInBatches(new PasswordReset()),
  ]);
  if (results.some(({ status }) => status === "rejected")) throw new Error("OTP cleanup failed");
  return { verification: results[0].value, passwordReset: results[1].value };
}
