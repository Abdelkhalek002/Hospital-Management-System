import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls } from "../../helpers/mocks.js";
import { mockOtpDependencies } from "../../helpers/otp-mocks.js";
import { otp, otpRecord } from "../../helpers/fixtures.js";

const base = "../../../modules/auth/email-verification/";
const { account, repository, mail } = mockOtpDependencies(import.meta.resolve(base + "email-verification.repository.js"));
mock.module(import.meta.resolve("../../../modules/auth/jwt.service.js"), { namedExports: { signToken: () => "signed" } });
const service = await import(base + "email-verification.service.js");
const { email } = account;

test("sends a hashed, time-limited verification code", async () => {
  repository.findOtpByEmail.mock.mockImplementationOnce(async () => null);
  assert.equal((await service.sendVerificationOtp(email)).email, email);
  assertCalls(repository.upsertOtp, [email, `hashed:${otp}`, new Date(otpRecord.expires_at)]);
  assertCalls(mail.sendActivationOtpMail, [account, otp]);
});

test("resend enforces the cooldown and allows a new code at 60 seconds", async (t) => {
  await assert.rejects(service.resendVerificationOtp(email), { statusCode: 429 });
  assertCalls(mail.sendActivationOtpMail);
  t.mock.timers.tick(60_000);
  await service.resendVerificationOtp(email);
  assertCalls(mail.sendActivationOtpMail, [account, otp]);
});

test("a valid code verifies the email and leaves documents pending", async () => {
  const result = await service.verifyEmailOtp({ email, otp: ` ${otp} ` });
  assert.equal(result.token, "signed");
  assert.deepEqual(result.user, {
    id: account.id, username: account.username, email, role: "USER",
    verified: true, document_status: "pending", is_active: false,
  });
  assertCalls(repository.activateUserAndConsumeOtp, [email]);
});

test("an expired code is invalidated at its expiry time", async (t) => {
  t.mock.timers.tick(600_000);
  await assert.rejects(service.verifyEmailOtp({ email, otp }), { statusCode: 400 });
  assertCalls(repository.invalidateOtp, [email]);
  assertCalls(repository.activateUserAndConsumeOtp);
});

test("the fifth incorrect code is counted and invalidated", async () => {
  repository.findOtpByEmail.mock.mockImplementationOnce(async () => ({ ...otpRecord, attempts_count: 4 }));
  await assert.rejects(service.verifyEmailOtp({ email, otp: "000000" }), { statusCode: 429 });
  assertCalls(repository.incrementAttempts, [email]);
  assertCalls(repository.invalidateOtp, [email]);
  assertCalls(repository.activateUserAndConsumeOtp);
});

test("verification mail failure invalidates the stored code", async (t) => {
  t.mock.method(console, "error", () => {});
  repository.findOtpByEmail.mock.mockImplementationOnce(async () => null);
  mail.sendActivationOtpMail.mock.mockImplementationOnce(async () => { throw new Error("SMTP unavailable"); });
  await assert.rejects(service.sendVerificationOtp(email), { statusCode: 500 });
  assertCalls(repository.invalidateOtp, [email]);
});
