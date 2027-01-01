import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";

const clinic = { id: 8, clinic_name: "Test Clinic", clinicName: "Test Clinic", is_active: true };
const repo = stubMethods({
  getAll: async () => [clinic],
  getById: async () => clinic,
  existsByName: async () => false,
  create: async () => ({ insertId: 8 }),
  update: async () => {},
  delete: async () => {},
});

mockRepository(
  import.meta.resolve("../../../modules/system-data/system-data.repository.js"),
  repo,
  { SYSTEM_DATA_RESOURCES: {} },
  { config: { column: "clinic_name", alias: "clinicName", label: "Clinic" } },
);
const service = await import("../../../modules/system-data/system-data.service.js");

test("lists clinics with filters and retrieves a single clinic", async () => {
  const filters = { isActive: true };
  assert.deepEqual(await service.getAll("clinics", filters), [clinic]);
  assert.deepEqual(await service.getOne("clinics", 8), clinic);
  assertCalls(repo.getAll, [filters]);
  assertCalls(repo.getById, [8]);
});

test("creating a clinic returns the column and alias with the active flag", async () => {
  assert.deepEqual(await service.createOne("clinics", "Test Clinic"), clinic);
  assert.deepEqual(await service.createOne("clinics", "Test Clinic", false), { ...clinic, is_active: false });
  assertCalls(repo.create, ["Test Clinic", true], ["Test Clinic", false]);
});

test("renaming checks uniqueness and excludes the current row", async () => {
  const updated = { ...clinic, clinic_name: "Renamed", clinicName: "Renamed", is_active: false };
  repo.getById.mock.mockImplementationOnce(async () => updated, 1);
  assert.deepEqual(await service.updateOne("clinics", 8, { name: "Renamed", isActive: false }), updated);
  assertCalls(repo.existsByName, ["Renamed", 8]);
  assertCalls(repo.update, [8, { name: "Renamed", isActive: false }]);
});

test("duplicate clinic names prevent creation and renaming", async () => {
  repo.existsByName.mock.mockImplementation(async () => true);
  await assert.rejects(service.createOne("clinics", "Duplicate"), { statusCode: 409 });
  await assert.rejects(service.updateOne("clinics", 8, "Duplicate"), { statusCode: 409 });
  assertCalls(repo.create);
  assertCalls(repo.update);
});

test("missing clinics return 404 before writes", async () => {
  repo.getById.mock.mockImplementation(async () => null);
  await assert.rejects(service.getOne("clinics", 8), { statusCode: 404 });
  await assert.rejects(service.updateOne("clinics", 8, "Renamed"), { statusCode: 404 });
  await assert.rejects(service.deleteOne("clinics", 8), { statusCode: 404 });
  assertCalls(repo.update);
  assertCalls(repo.delete);
});

test("deletion returns the deleted clinic's numeric ID and name", async () => {
  assert.deepEqual(await service.deleteOne("clinics", "8"), { id: 8, name: "Test Clinic" });
  assertCalls(repo.delete, ["8"]);
});

test("deletion maps a foreign key constraint to a bad request", async () => {
  repo.delete.mock.mockImplementationOnce(async () => {
    throw Object.assign(new Error("referenced row"), { code: "ER_ROW_IS_REFERENCED_2" });
  });
  await assert.rejects(service.deleteOne("clinics", 8), { statusCode: 400 });
});
