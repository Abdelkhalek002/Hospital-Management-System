import assert from "node:assert/strict";
import path from "node:path";
import { mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";

const admin = { id: 3, username: "observer", email: "admin@example.test", role: "OBSERVER" };
const repo = stubMethods({
  existsByField: async () => false,
  create: async () => admin,
  getOne: async () => admin,
  getAll: async () => [admin],
  updateOne: async () => {},
  deleteOne: async () => {},
});
const fs = stubMethods({ unlink: async () => {} });
const bcrypt = stubMethods({ hash: async () => "hashed" });
mockRepository(import.meta.resolve("../../../modules/admin/admin.repository.js"), repo);
mock.module("bcrypt", { defaultExport: bcrypt });
mock.module("fs", { namedExports: { promises: fs } });
const service = await import("../../../modules/admin/admin.service.js");

test("create hashes the password and maps the photo field", async () => {
  const { id, ...input } = admin;
  assert.deepEqual(await service.createOne({ ...input, password: "test-password", profile_photo: "photo.jpg" }), admin);
  assertCalls(bcrypt.hash, ["test-password", 12]);
  assertCalls(repo.create, [{ ...input, password: "hashed", profile_photo_path: "photo.jpg" }]);
});

for (const field of ["username", "email"]) {
  test(`create and update reject a duplicate ${field}`, async () => {
    repo.existsByField.mock.mockImplementation(async (key) => key === field);
    const input = { ...admin, [field]: "duplicate" };
    await assert.rejects(service.createOne(input), { statusCode: 400 });
    await assert.rejects(service.updateOne(admin.id, input), { statusCode: 400 });
    assertCalls(bcrypt.hash);
    assertCalls(repo.create);
    assertCalls(repo.updateOne);
  });
}

test("update hashes a replacement password and unlinks the old photo", async () => {
  repo.getOne.mock.mockImplementationOnce(async () => ({ ...admin, profile_photo_path: "old.jpg" }));
  assert.deepEqual(await service.updateOne(admin.id, { password: "replacement", profile_photo: "new.jpg" }), admin);
  assertCalls(repo.updateOne, [admin.id, { password: "hashed", profile_photo_path: "new.jpg" }]);
  assertCalls(fs.unlink, [path.join("uploads", "admins", "old.jpg")]);
});

test("reads one admin and lists all admins", async () => {
  assert.deepEqual(await service.getOne(admin.id), admin);
  assert.deepEqual(await service.getAll(), [admin]);
  assertCalls(repo.getOne, [admin.id]);
});

test("get, update and delete return 404 for missing records", async () => {
  repo.getOne.mock.mockImplementation(async () => null);
  await assert.rejects(service.getOne(99), { statusCode: 404 });
  await assert.rejects(service.updateOne(99, {}), { statusCode: 404 });
  await assert.rejects(service.deleteOne(99), { statusCode: 404 });
  assertCalls(repo.updateOne);
  assertCalls(repo.deleteOne);
});

test("deletes an ordinary admin and removes their photo", async () => {
  repo.getOne.mock.mockImplementationOnce(async () => ({ ...admin, profile_photo_path: "old.jpg" }));
  assert.deepEqual(await service.deleteOne(admin.id), admin);
  assertCalls(repo.deleteOne, [admin.id]);
  assertCalls(fs.unlink, [path.join("uploads", "admins", "old.jpg")]);
});

test("protects a super admin from deletion", async () => {
  repo.getOne.mock.mockImplementationOnce(async () => ({ ...admin, role: "SUPER_ADMIN" }));
  await assert.rejects(service.deleteOne(admin.id), { statusCode: 400 });
  assertCalls(repo.deleteOne);
  assertCalls(fs.unlink);
});
