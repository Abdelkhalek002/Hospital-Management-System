import "./setup.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

import pool from "../../config/db.js";

let serverInstance;
let baseUrl;
let uploadRoot;
const originalCwd = process.cwd();
const lookupIds = {};
const lookups = [
  ["nationalityId", "nationality", "nationality_name"],
  ["levelId", "levels", "level_name"],
  ["govId", "governorates", "gov_name"],
  ["facultyId", "faculties", "faculty_name"],
];
const testUsersToCleanup = new Set();

const generateTestCredentials = (prefix = "test") => {
  const randomSuffix = String(randomInt(10_000_000, 100_000_000));
  const username = `${prefix}_${randomSuffix}`;
  const email = `${username}@fci.helwan.edu.eg`;
  const nationalId = `2990101${randomSuffix.slice(0, 7)}`;
  const phoneNumber = `010${randomSuffix}`;

  return { username, email, nationalId, phoneNumber };
};

const buildSignupFormData = ({
  username,
  email,
  nationalId,
  phoneNumber,
  password = "Pass1234#",
  nationalityId = lookupIds.nationalityId,
  levelId = lookupIds.levelId,
  govId = lookupIds.govId,
  facultyId = lookupIds.facultyId,
  gender = "ذكر",
  birthDate = "2000-01-01",
  photoField = "user_profile_photo",
  photoBlob = new Blob(["fake-photo-data"], { type: "image/jpeg" }),
  photoFilename = "profile.jpg",
  nidBlob = new Blob(["fake-nid-data"], { type: "image/jpeg" }),
  nidFilename = "national-id.jpg",
  feesBlob = new Blob(["%PDF-1.4 fake-fees-data"], { type: "application/pdf" }),
  feesFilename = "fees.pdf",
  omitPhoto = false,
  omitNid = false,
  omitFees = false,
}) => {
  const form = new FormData();
  form.append("username", username);
  form.append("email", email);
  form.append("password", password);
  form.append("national_id", nationalId);
  form.append("nationality_id", nationalityId);
  form.append("level_id", levelId);
  form.append("gov_id", govId);
  form.append("faculty_id", facultyId);
  form.append("gender", gender);
  form.append("birth_date", birthDate);
  form.append("phone_number", phoneNumber);

  if (!omitPhoto && photoBlob) {
    form.append(photoField, photoBlob, photoFilename);
  }
  if (!omitNid && nidBlob) {
    form.append("national_id_file", nidBlob, nidFilename);
  }
  if (!omitFees && feesBlob) {
    form.append("fees_file", feesBlob, feesFilename);
  }

  return form;
};

describe("Signup File Upload Flow", () => {
  before(async () => {
    const fixtureName = `test-${randomUUID()}`;
    for (const [key, table, column] of lookups) {
      const [result] = await pool.execute(`INSERT INTO ${table} (${column}) VALUES (?)`, [fixtureName]);
      lookupIds[key] = result.insertId;
    }
    uploadRoot = await fs.mkdtemp(path.join(os.tmpdir(), "hospital-signup-test-"));
    process.chdir(uploadRoot);
    const { default: app } = await import("../../app.js");
    serverInstance = app.listen(0, "127.0.0.1");
    await once(serverInstance, "listening");
    baseUrl = `http://127.0.0.1:${serverInstance.address().port}`;
  });

  after(async () => {
    try {
      if (serverInstance?.listening) {
        await new Promise((resolve, reject) => {
          serverInstance.close((error) => error ? reject(error) : resolve());
        });
      }
      for (const { email } of testUsersToCleanup) {
        await pool.execute("DELETE FROM email_verification_otps WHERE email = ?", [email]);
        await pool.execute("DELETE FROM users WHERE email = ?", [email]);
      }
      for (const [key, table] of lookups) {
        if (lookupIds[key]) await pool.execute(`DELETE FROM ${table} WHERE id = ?`, [lookupIds[key]]);
      }
    } finally {
      process.chdir(originalCwd);
      await Promise.all([
        pool.end(),
        uploadRoot && fs.rm(uploadRoot, { recursive: true, force: true }),
      ]);
    }
  });

  it("1. Successfully registers student with user_profile_photo and saves files correctly", async () => {
    const creds = generateTestCredentials("upld_p");
    testUsersToCleanup.add(creds);

    const form = buildSignupFormData({
      ...creds,
      photoField: "user_profile_photo",
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 201, "Expected HTTP 201 Created");
    const json = await response.json();
    assert.equal(json.status, "success");
    assert.equal(json.email, creds.email);
    assert.equal(json.requiresVerification, true);

    // Verify DB record
    const [rows] = await pool.query(
      "SELECT username, email, user_image_path, national_id_path, fees_path FROM users WHERE email = ?",
      [creds.email],
    );
    assert.equal(rows.length, 1, "User should be present in database");
    const user = rows[0];

    assert.match(user.user_image_path, /^students\/[^\/]+\/profile-.*\.jpeg$/);
    assert.match(user.national_id_path, /^students\/[^\/]+\/national-id-.*\.jpeg$/);
    assert.match(user.fees_path, /^students\/[^\/]+\/fees-.*\.pdf$/);

    // Verify files on filesystem
    const diskProfilePath = path.join(process.cwd(), "uploads", user.user_image_path);
    const diskNidPath = path.join(process.cwd(), "uploads", user.national_id_path);
    const diskFeesPath = path.join(process.cwd(), "uploads", user.fees_path);

    await assert.doesNotReject(fs.stat(diskProfilePath), "Profile photo must exist on disk");
    await assert.doesNotReject(fs.stat(diskNidPath), "National ID file must exist on disk");
    await assert.doesNotReject(fs.stat(diskFeesPath), "Fees PDF file must exist on disk");
  });

  it("2. Successfully registers student with PNG user_profile_photo", async () => {
    const creds = generateTestCredentials("upld_png");
    testUsersToCleanup.add(creds);

    const form = buildSignupFormData({
      ...creds,
      photoField: "user_profile_photo",
      photoBlob: new Blob(["fake-png-content"], { type: "image/png" }),
      photoFilename: "avatar.png",
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 201, "Expected HTTP 201 Created for PNG profile photo");
    const json = await response.json();
    assert.equal(json.status, "success");

    const [rows] = await pool.query(
      "SELECT user_image_path FROM users WHERE email = ?",
      [creds.email],
    );
    assert.equal(rows.length, 1);
    assert.match(rows[0].user_image_path, /^students\/[^\/]+\/profile-.*\.jpeg$/);
  });

  it("3. Rejects unsupported file formats with HTTP 400", async () => {
    const creds = generateTestCredentials("bad_fmt");

    const form = buildSignupFormData({
      ...creds,
      photoBlob: new Blob(["plain text file"], { type: "text/plain" }),
      photoFilename: "malicious.txt",
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 400, "Expected HTTP 400 Bad Request for unsupported file type");
    const json = await response.json();
    assert.equal(json.status, "fail");
    assert.match(
      json.message || JSON.stringify(json.errors),
      /Only image files \(JPG, PNG, WebP\) and PDFs are allowed!/i,
    );
  });

  it("4. Rejects signup when user_profile_photo is missing", async () => {
    const creds = generateTestCredentials("no_photo");

    const form = buildSignupFormData({
      ...creds,
      omitPhoto: true,
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 400, "Expected HTTP 400 for missing photo");
    const json = await response.json();
    assert.equal(json.status, "fail");
    assert.match(json.message, /user profile photo is required/);
  });

  it("5. Rejects signup when national_id_file is missing", async () => {
    const creds = generateTestCredentials("no_nid");

    const form = buildSignupFormData({
      ...creds,
      omitNid: true,
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 400, "Expected HTTP 400 for missing national ID file");
    const json = await response.json();
    assert.equal(json.status, "fail");
    assert.match(json.message, /national id file is required/);
  });

  it("6. Rejects signup when fees_file is missing", async () => {
    const creds = generateTestCredentials("no_fees");

    const form = buildSignupFormData({
      ...creds,
      omitFees: true,
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 400, "Expected HTTP 400 for missing fees file");
    const json = await response.json();
    assert.equal(json.status, "fail");
    assert.match(json.message, /fees file is required/);
  });

  it("7. Rejects files exceeding the 10 MB limit", async () => {
    const creds = generateTestCredentials("big_file");

    // Create an 11 MB buffer
    const oversizedBuffer = new Uint8Array(11 * 1024 * 1024);
    const oversizedBlob = new Blob([oversizedBuffer], { type: "image/jpeg" });

    const form = buildSignupFormData({
      ...creds,
      photoBlob: oversizedBlob,
    });

    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      body: form,
    });

    assert.equal(response.status, 400, "Expected HTTP 400 for file size > 10MB");
    const json = await response.json();
    assert.equal(json.status, "fail");
    assert.match(
      json.message || JSON.stringify(json.errors),
      /File too large|كبير جداً|الحد الأقصى|خطأ في رفع الملف/i,
    );
  });
});
