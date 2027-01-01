import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { signToken, verifyToken } from "../../../modules/auth/jwt.service.js";

const secret = "synthetic-unit-test-secret";
const originalSecret = process.env.JWT_SECRET;
before(() => { process.env.JWT_SECRET = secret; });
after(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});

test("tokens carry the identifier and normalize administrator types", async () => {
  for (const [account, type] of [
    [{ id: 1, email: "student@example.test" }, "users"],
    [{ id: 2, email: "admin@example.test", userType: "super_admins", role: "SUPER_ADMIN" }, "admins"],
  ]) {
    const decoded = await verifyToken(signToken(account, "1h"), secret);
    assert.equal(decoded.id, account.id);
    assert.equal(decoded.email, account.email);
    assert.equal(decoded.type, type);
    assert.equal(decoded.role, account.role);
    assert.equal(decoded.exp - decoded.iat, 3600);
  }
});

test("verification rejects malformed and expired JWTs", async () => {
  await assert.rejects(verifyToken("invalid", secret), { name: "JsonWebTokenError" });
  const expired = signToken({ id: 1, email: "student@example.test" }, -1);
  await assert.rejects(verifyToken(expired, secret), { name: "TokenExpiredError" });
});

test("signing requires a configured secret", (t) => {
  delete process.env.JWT_SECRET;
  t.after(() => { process.env.JWT_SECRET = secret; });
  assert.throws(() => signToken({ id: 1 }), { statusCode: 500 });
});
