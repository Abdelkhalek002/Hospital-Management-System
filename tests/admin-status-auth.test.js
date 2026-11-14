import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import * as authService from "../modules/auth/auth.service.js";
import { protect } from "../middlewares/auth.middleware.js";
import { UserType } from "../utils/user-types.js";
import { signToken } from "../modules/auth/jwt.service.js";

describe("Admin Inactivity and Status Isolation Tests", () => {
  const testAdminEmail = `test_inactive_admin_${Date.now()}@example.com`;
  const testPassword = "Password123#";
  let adminId = null;

  before(async () => {
    const hashedPassword = await bcrypt.hash(testPassword, 10);
    const [result] = await pool.query(
      "INSERT INTO admins (username, email, password, role, status) VALUES (?, ?, ?, 'OBSERVER', 'inactive')",
      [`test_admin_${Date.now()}`, testAdminEmail, hashedPassword],
    );
    adminId = result.insertId;
  });

  after(async () => {
    if (adminId) {
      await pool.query("DELETE FROM admins WHERE id = ?", [adminId]);
    }
    await pool.end();
  });

  it("1. Blocks inactive admin from logging in with 403 Forbidden", async () => {
    await assert.rejects(
      async () => {
        await authService.login(UserType.ADMIN, testAdminEmail, testPassword);
      },
      (err) => {
        assert.equal(err.statusCode, 403);
        assert.match(err.message, /inactive or suspended/i);
        return true;
      },
    );
  });

  it("2. Blocks inactive admin with valid JWT token from accessing protected middleware", async () => {
    const token = signToken(
      { id: adminId, email: testAdminEmail, userType: UserType.ADMIN, role: "OBSERVER" },
      "1h",
    );

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
      },
      cookies: {},
    };
    const res = {};

    let errorThrown = null;
    const next = (err) => {
      errorThrown = err;
    };

    await protect(req, res, next);

    assert.ok(errorThrown, "Expected protect middleware to call next with an error");
    assert.equal(errorThrown.statusCode, 403);
    assert.match(errorThrown.message, /inactive or suspended/i);
  });

  it("3. Active admin can log in and their status remains active", async () => {
    // Activate the admin
    await pool.query("UPDATE admins SET status = 'active' WHERE id = ?", [adminId]);

    const result = await authService.login(UserType.ADMIN, testAdminEmail, testPassword);
    assert.ok(result.token, "Expected login to return a token");
    assert.equal(result.user.email, testAdminEmail);

    // Verify DB status was NOT corrupted
    const [[adminRow]] = await pool.query("SELECT status FROM admins WHERE id = ?", [adminId]);
    assert.equal(adminRow.status, "active");
  });

  it("4. Logout does NOT reset admin status to inactive", async () => {
    const res = {
      clearCookie: () => {},
    };

    await authService.logout({
      res,
      userType: UserType.ADMIN,
      userId: adminId,
      clearCookieOptions: {},
    });

    // Verify DB status remains active after logout
    const [[adminRow]] = await pool.query("SELECT status FROM admins WHERE id = ?", [adminId]);
    assert.equal(adminRow.status, "active", "Admin status should remain active after logout");
  });
});
