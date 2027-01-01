import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCalls } from "../../helpers/mocks.js";
import { mockOtpDependencies } from "../../helpers/otp-mocks.js";
import { otp, otpRecord } from "../../helpers/fixtures.js";

const base = "../../../modules/auth/password-reset/";
const { account, repository, bcrypt, mail } = mockOtpDependencies(import.meta.resolve(base + "password-reset.repository.js"));
const service = await import(base + "password-reset.service.js");
const { email } = account;

test("sends a reset code and stores its hash with a ten-minute expiry", async () => {
  repository.findOtpByEmail.mock.mockImplementationOnce(async () => null);
  await service.sendPasswordResetOtp(email);
  assertCalls(repository.upsertOtp, [email, `hashed:${otp}`, new Date(otpRecord.expires_at)]);
  assertCalls(mail.sendOtpMail, [account, otp]);
});

test("reset email respects the cooldown", async () => {
  await assert.rejects(service.sendPasswordResetOtp(email), { statusCode: 429 });
  assertCalls(repository.upsertOtp);
  assertCalls(mail.sendOtpMail);
});

test("reset email failure invalidates the code", async () => {
  repository.findOtpByEmail.mock.mockImplementationOnce(async () => null);
  mail.sendOtpMail.mock.mockImplementationOnce(async () => { throw new Error("SMTP unavailable"); });
  await assert.rejects(service.sendPasswordResetOtp(email), { statusCode: 500 });
  assertCalls(repository.invalidateOtp, [email]);
});

test("a valid code updates the password hash and consumes the code together", async () => {
  await service.resetPasswordWithOtp({ email, otp: Number(otp), newPassword: "different-password" });
  assertCalls(repository.updatePasswordAndConsumeOtp, [email, "hashed:different-password"]);
});

test("password confirmation mismatch stops before looking up the code", async () => {
  await assert.rejects(service.resetPasswordWithOtp({
    email, otp, password: "new-password", password_confirm: "other",
  }), { statusCode: 400 });
  assertCalls(repository.findOtpByEmail);
  assertCalls(repository.updatePasswordAndConsumeOtp);
});

for (const [name, record, code, statusCode, increment, invalidate] of [
  ["used code", { ...otpRecord, used: true }, otp, 400, false, false],
  ["expired code", { ...otpRecord, expires_at: otpRecord.last_sent_at }, otp, 400, false, true],
  ["incorrect code", otpRecord, "000000", 400, true, false],
  ["fifth incorrect code", { ...otpRecord, attempts_count: 4 }, "000000", 429, true, true],
]) {
  test(`password reset rejects invalid codes (${name})`, async () => {
    repository.findOtpByEmail.mock.mockImplementationOnce(async () => record);
    await assert.rejects(service.resetPasswordWithOtp({ email, otp: code, password: "new-password" }), { statusCode });
    assertCalls(repository.incrementAttempts, ...(increment ? [[email]] : []));
    assertCalls(repository.invalidateOtp, ...(invalidate ? [[email]] : []));
    assertCalls(repository.updatePasswordAndConsumeOtp);
  });
}

test("password reset rejects reusing the current password", async () => {
  const password = "current-password";
  bcrypt.compare.mock.mockImplementationOnce(async (value, hash) =>
    value === password && hash === account.password, 1);
  await assert.rejects(service.resetPasswordWithOtp({ email, otp, password }), { statusCode: 400 });
  assertCalls(bcrypt.compare, [otp, otpRecord.otp_hash], [password, account.password]);
  assertCalls(repository.updatePasswordAndConsumeOtp);
});
