import "./setup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import db from "../../config/db.js";
import { assignHospital, getTransferred, initiateTransfer } from "../../modules/transfer/transfer.service.js";

after(() => db.end());

test("a reservation becomes a pending transfer and can be assigned to a hospital", async (t) => {
  const fixtureName = `test-${randomUUID()}`;
  let hospitalId;
  let clinicId;
  let reservationId;
  t.after(async () => {
    if (reservationId) {
      await db.execute("DELETE FROM transfers WHERE reservation_id = ?", [reservationId]);
      await db.execute("DELETE FROM reservations WHERE id = ?", [reservationId]);
    }
    if (clinicId) await db.execute("DELETE FROM clinics WHERE id = ?", [clinicId]);
    if (hospitalId) await db.execute("DELETE FROM external_hospitals WHERE id = ?", [hospitalId]);
  });

  const [hospital] = await db.execute(
    "INSERT INTO external_hospitals (hospital_name) VALUES (?)",
    [fixtureName],
  );
  hospitalId = hospital.insertId;
  const [clinic] = await db.execute("INSERT INTO clinics (clinic_name) VALUES (?)", [fixtureName]);
  clinicId = clinic.insertId;

  const [reservation] = await db.execute(
    "INSERT INTO reservations (patient_name, clinic_id) VALUES (?, ?)",
    [fixtureName, clinic.insertId],
  );
  reservationId = reservation.insertId;

  const { transfer_id: transferId, status } = await initiateTransfer({
    reservation_id: reservationId,
    transfer_reason: "Further examination",
  });
  assert.equal(status, "pending");

  const [[updatedReservation]] = await db.execute("SELECT status FROM reservations WHERE id = ?", [reservationId]);
  assert.equal(updatedReservation.status, "محول");
  const [[pending]] = await db.execute("SELECT status, hospital_id FROM transfers WHERE id = ?", [transferId]);
  assert.deepEqual(pending, { status: "pending", hospital_id: null });

  await assert.rejects(initiateTransfer({ reservation_id: reservationId }), { statusCode: 409 });
  const list = await getTransferred({ page: 1, limit: 10, status: "pending", searchKey: fixtureName });
  assert.ok(list.data.some((item) => item.transfer_id === transferId));

  const details = await assignHospital(transferId, { hospital_id: hospital.insertId });
  assert.equal(details.hospital_name, fixtureName);
  const [[completed]] = await db.execute("SELECT status, hospital_id FROM transfers WHERE id = ?", [transferId]);
  assert.deepEqual(completed, { status: "completed", hospital_id: hospital.insertId });

  await assert.rejects(assignHospital(transferId, { hospital_id: -1 }), { statusCode: 404 });
});
