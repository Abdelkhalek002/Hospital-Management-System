import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";
import { user } from "../../helpers/fixtures.js";
import { UserType } from "../../../utils/user-types.js";

const repository = stubMethods({
  existsByField: async () => false,
  create: async () => 7,
  findByEmail: async () => user,
  setOffline: async () => {},
});
const bcrypt = stubMethods({ hash: async () => "hashed", compare: async () => true });
const jwt = stubMethods({
  signToken: () => "signed",
  verifyToken: async () => ({ type: UserType.USER, email: user.email, iat: 100 }),
});
const mail = stubMethods({ sendVerificationOtp: async () => {} });
const audit = stubMethods({ recordAuditLog: () => {} });

mockRepository(import.meta.resolve("../../../modules/user/user.repository.js"), repository);
mockRepository(import.meta.resolve("../../../repositories/base.repository.js"), {});
mock.module("bcrypt", { defaultExport: bcrypt });
mock.module(import.meta.resolve("../../../modules/auth/jwt.service.js"), { namedExports: jwt });
mock.module(import.meta.resolve("../../../modules/auth/email-verification/email-verification.service.js"), { namedExports: mail });
mock.module(import.meta.resolve("../../../services/email.service.js"), { namedExports: {} });
mock.module(import.meta.resolve("../../../utils/audit-log.js"), { namedExports: audit });

const service = await import("../../../modules/auth/auth.service.js");
const signupData = {
  email: user.email, national_id: 29901011234567, phone_number: "01000000000",
  password: "new-password", user_profile_photo: "profile.jpg",
  national_id_file: "id.jpg", fees_file: "fees.pdf",
};

test("signup stores hashed credentials and document paths and requests verification", async () => {
  assert.deepEqual(await service.signup(signupData), {
    newUser: 7, email: user.email, requiresVerification: true,
  });
  assertCalls(bcrypt.hash, ["new-password", 12]);
  assertCalls(repository.create, [{
    ...signupData, password: "hashed", national_id: "29901011234567",
    user_image_path: "profile.jpg", national_id_path: "id.jpg", fees_path: "fees.pdf",
  }]);
  assertCalls(mail.sendVerificationOtp, [user.email]);
});

for (const [field, message] of [
  ["email", "Email"], ["national_id", "National ID"], ["phone_number", "Phone number"],
]) {
  test(`signup rejects a duplicate ${field} before writing or emailing`, async () => {
    repository.existsByField.mock.mockImplementation(async (key) => key === field);
    await assert.rejects(service.signup(signupData), new RegExp(message));
    assertCalls(repository.create);
    assertCalls(mail.sendVerificationOtp);
  });
}

test("login returns the user and a token after checking the password", async () => {
  assert.deepEqual(await service.login(UserType.USER, user.email, "password"), { user, token: "signed" });
  assertCalls(bcrypt.compare, ["password", user.password]);
  assert.equal(jwt.signToken.mock.calls[0].arguments[0].userType, UserType.USER);
});

for (const [name, type, account, matched, statusCode] of [
  ["unsupported account type", "invalid", user, true, 400],
  ["missing account", UserType.USER, null, true, 404],
  ["incorrect password", UserType.USER, user, false, 401],
  ["unverified account", UserType.USER, { ...user, verified: false }, true, 403],
  ["inactive administrator", UserType.ADMIN, { ...user, status: "inactive" }, true, 403],
]) {
  test(`login rejects invalid credentials or account state (${name})`, async () => {
    repository.findByEmail.mock.mockImplementation(async () => account);
    bcrypt.compare.mock.mockImplementation(async () => matched);
    await assert.rejects(service.login(type, user.email, "password"), { statusCode });
    assertCalls(jwt.signToken);
    if (type === UserType.ADMIN) {
      assert.equal(audit.recordAuditLog.mock.calls[0].arguments[0].details.reason, "ACCOUNT_INACTIVE");
    }
  });
}

test("an administrator's incorrect password is audited without issuing a token", async () => {
  repository.findByEmail.mock.mockImplementationOnce(async () => ({ ...user, role: "OBSERVER" }));
  bcrypt.compare.mock.mockImplementationOnce(async () => false);
  await assert.rejects(service.login(UserType.ADMIN, user.email, "wrong"), { statusCode: 401 });
  assert.equal(audit.recordAuditLog.mock.calls[0].arguments[0].details.reason, "INVALID_PASSWORD");
  assertCalls(jwt.signToken);
});

test("logout clears the JWT cookie and marks the account offline", async (t) => {
  const clearCookie = t.mock.fn();
  const options = { path: "/" };
  await service.logout({ res: { clearCookie }, userType: UserType.ADMIN, userId: 7, clearCookieOptions: options });
  assertCalls(clearCookie, ["jwt", options]);
  assertCalls(repository.setOffline, [UserType.ADMIN, 7]);
});

test("protect returns the current account for a valid token", async () => {
  assert.deepEqual(await service.protect("signed"), user);
  assertCalls(repository.findByEmail, [user.email]);
});

test("protect rejects deleted accounts and tokens issued before a password change", async () => {
  repository.findByEmail.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.protect("signed"), { statusCode: 401, message: /no longer exists/ });
  repository.findByEmail.mock.mockImplementationOnce(async () => ({
    ...user, password_changed_at: new Date(101_000),
  }));
  await assert.rejects(service.protect("signed"), { statusCode: 401, message: /changed their password/ });
});
