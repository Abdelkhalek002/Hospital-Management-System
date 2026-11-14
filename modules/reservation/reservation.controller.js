// IMPORTING DEPENDENCIES
import asyncHandler from "express-async-handler";
import { StatusCode } from "../../utils/status-codes.js";
import { logAction } from "../../utils/audit-log.js";
import { AuditAction } from "../../utils/audit-actions.js";
import { pick } from "../../utils/pick-from-body-request.js";
import * as service from "./reservation.service.js";
import * as resource from "./reservation.resource.js";
import * as filter from "./reservation.filter.js";
import * as transferService from "../transfer/transfer.service.js";

// Re-export helper for backward compatibility
export const parseMonth = filter.parseMonth;

// ==========================================
// Emergency / Counter Reservations Endpoints (Admin)
// ==========================================

//@desc     submit medical examination request (emergency / counter)
//@route    POST /api/v1/Reservations
//@access   private (SUPER_ADMIN, COUNTER)
export const adminCreateRequest = asyncHandler(async (req, res) => {
  const allowedFields = [
    "Name",
    "name",
    "patient_name",
    "national_id",
    "phone_number",
    "level_id",
    "clinic_id",
    "gov_id",
    "faculty_id",
    "nationality_id",
    "user_id",
  ];
  const data = pick(req.body, allowedFields);

  const newId = await service.createEmergencyReservation(data, req.user);
  return res.status(StatusCode.OK).json({ message: "تم الحجز بنجاح", id: newId });
});

//@desc     modify medical examination request (emergency / counter)
//@route    PUT /api/v1/Reservations/:id
//@access   private (SUPER_ADMIN, COUNTER)
export const adminUpdateRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.emergencyUser_id || req.params.id;
  const allowedFields = [
    "Name",
    "name",
    "patient_name",
    "national_id",
    "phone_number",
    "clinic_id",
  ];
  const data = pick(req.body, allowedFields);

  await service.updateEmergencyReservation(reservationId, data, req.user);
  return res.status(StatusCode.OK).json({ message: "تم تعديل الحجز بنجاح" });
});

//@desc     view medical examination request (by ID)
//@route    GET /api/v1/Reservations/:id
//@access   private
export const adminViewRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.emergencyUser_id || req.params.id;
  const results = await service.getReservationById(reservationId);
  const resourceData = resource.toAdminReservationResource(results, req);

  return res.status(StatusCode.OK).json({
    status: "success",
    data: resourceData,
    ...resourceData,
  });
});

//@desc     view list of medical examinations (all or filtered by examType, month, year, clinic_id, status)
//@route    GET /api/v1/Reservations
//@access   private
export const adminGetAllReservations = asyncHandler(async (req, res) => {
  const filters = filter.getAdminReservationsFilter(req.query);
  const responseData = await service.getAllAdminReservations(filters);

  return res.status(StatusCode.OK).json({
    totalPages: responseData.totalPages,
    currentPage: responseData.currentPage,
    results: resource.toAdminReservationsListResource(
      responseData.results,
      req,
    ),
  });
});

//@desc     view list of emergency medical examinations
//@route    GET /api/v1/Reservations/emergency, GET /api/v1/EmergencyReservations
//@access   private
export const adminGetAllEmergencyReservations = asyncHandler(
  async (req, res) => {
    const filters = filter.getEmergencyReservationsFilter(req.query);
    const responseData = await service.getAllEmergencyReservations(filters);

    return res.status(StatusCode.OK).json({
      totalPages: responseData.totalPages,
      currentPage: responseData.currentPage,
      results: resource.toEmergencyReservationsListResource(
        responseData.results,
        req,
      ),
    });
  },
);

//@desc     delete medical examination request
//@route    DELETE /api/v1/Reservations/:id
//@access   private (SUPER_ADMIN, COUNTER)
export const adminDeleteRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.emergencyUser_id || req.params.id;
  await service.deleteEmergencyReservation(reservationId, req.user);
  return res.status(StatusCode.OK).json({ message: "تم حذف الحجز بنجاح" });
});

// ==========================================
// Student / User Medical Examination Endpoints
// ==========================================

//@desc     submit medical examination request
//@route    POST /api/v1/myreservations
//@access   public
export const createRequest = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { clinic_id, date, examType } = req.body;

  const newId = await service.createReservation(userId, { clinic_id, date, examType });
  const reservation = await service.getReservationById(newId);

  return res.status(StatusCode.CREATED).json({
    message: "تم حجز الكشف بنجاح",
    data: resource.toSingleReservationResource(reservation, req),
  });
});

//@desc     modify medical examination request
//@route    PUT /api/v1/myreservations/:medicEx_id
//@access   public
export const updateRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.medicEx_id || req.params.id;
  const { clinic_id, date, examType } = req.body;

  await service.updateReservation(reservationId, { clinic_id, date, examType });
  return res
    .status(StatusCode.CREATED)
    .json({ message: "تم تعديل الحجز بنجاح", medicEx_id: reservationId, id: reservationId });
});

//@desc     view medical examination request (single by ID)
//@route    GET /api/v1/myreservations/:student_id/:medicEx_id
//@access   public
export const viewRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.medicEx_id || req.params.id;
  const results = await service.getReservationById(reservationId);
  return res
    .status(StatusCode.OK)
    .json(resource.toSingleReservationResource(results, req));
});

//@desc     view all my medical examinations (user list)
//@route    GET /api/v1/myreservations
//@access   public
export const getMyReservations = asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const { page, limit } = filter.getMyReservationsFilter(req.query);

  const isApproved =
    Boolean(req.user?.role) ||
    (Boolean(req.user?.is_active) && req.user?.document_status === "approved");

  if (!isApproved) {
    return res.status(StatusCode.OK).json({
      totalPages: 0,
      currentPage: page,
      results: [],
    });
  }

  const responseData = await service.getMyReservations({
    user_id: userId,
    student_id: userId,
    page,
    limit,
  });

  return res.status(StatusCode.OK).json({
    totalPages: responseData.totalPages,
    currentPage: responseData.currentPage,
    results: resource.toMyReservationsListResource(
      responseData.results,
      req,
    ),
  });
});

//@desc     cancel request only if not already accepted
//@route    DELETE /api/v1/myreservations/:medicEx_id
//@access   public
export const cancelRequest = asyncHandler(async (req, res) => {
  const reservationId = req.params.medicEx_id || req.params.id;
  await service.cancelReservation(reservationId);
  return res.status(StatusCode.OK).json({ message: "تم الغاء الكشف بنجاح" });
});

//@desc     accept reservation or decline it
//@route    PUT /api/v1/Reservations/:id
//@access   private
export const isAccepted = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const accepted = await service.isAccepted(id, status);

  logAction(req, {
    action: accepted ? AuditAction.RESERVATION_ACCEPT : AuditAction.RESERVATION_REJECT,
    entityType: "reservation",
    entityId: id,
    details: { status },
  });

  return res.status(StatusCode.OK).json({
    message: accepted ? "تم قبول الكشف" : "تم رفض الكشف",
    data: resource.toAcceptStatusResource(id, accepted),
  });
});

//@desc     convert reservation to transfer (Counter)
//@route    POST /api/v1/Reservations/:id/transfer
//@access   private (SUPER_ADMIN, COUNTER)
export const convertToTransfer = asyncHandler(async (req, res) => {
  const reservationId = req.params.emergencyUser_id || req.params.id;
  const allowedFields = ["transfer_reason", "notes"];
  const data = pick(req.body, allowedFields);
  data.reservation_id = reservationId;

  const result = await transferService.initiateTransfer(data);

  logAction(req, {
    action: AuditAction.RESERVATION_TRANSFER,
    entityType: "reservation",
    entityId: reservationId,
    details: { transfer_reason: data.transfer_reason },
  });

  return res.status(StatusCode.CREATED).json({
    message: "تم تحويل الكشف بنجاح إلى قسم التحويلات",
    data: result,
  });
});