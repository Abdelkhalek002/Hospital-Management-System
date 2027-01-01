/**
 * DTO / Resource transformers for Reservation responses.
 * Each endpoint has its own dedicated resource transformer for independent control.
 */

/**
 * Format any file/image path into a fully qualified URL.
 */
export const formatImageUrl = (filePath, req = null) => {
  if (!filePath) return null;
  const str = String(filePath).trim();
  if (!str) return null;

  if (str.startsWith("http://") || str.startsWith("https://")) {
    return encodeURI(str);
  }

  let cleanPath = str.replace(/\\/g, "/").replace(/^\/+/, "");

  if (cleanPath.startsWith("api/v1/uploads/")) {
    cleanPath = cleanPath.replace(/^api\/v1\/uploads\//, "");
  } else if (cleanPath.startsWith("uploads/")) {
    cleanPath = cleanPath.replace(/^uploads\//, "");
  }

  const encodedPath = cleanPath
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");

  const base =
    req && typeof req.get === "function"
      ? `${req.protocol}://${req.get("host")}`
      : process.env.BASE_URL || `http://localhost:${process.env.PORT || 7000}`;

  return `${base}/api/v1/uploads/${encodedPath}`;
};

// ==========================================
// 1. Single Reservation by ID (viewRequest)
// ==========================================
export const toSingleReservationResource = (reservation, req = null) => {
  if (!reservation) return null;
  const item = Array.isArray(reservation) ? reservation[0] : reservation;
  if (!item) return null;

  const result = {
    id: item.id,
    clinicId: item.clinic_id,
    clinicName: item.clinic_name,
    examType: item.exam_type ?? item.examType,
    status: item.status,
    is_overdue: Boolean(item.is_overdue),
    date: item.date,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    patientName: item.patient_name || item.user_name || null,
    nationalId: item.national_id != null ? String(item.national_id) : null,
    phoneNumber: item.phone_number || null,
  };

  const imagePath =
    item.user_image_path || item.user_image_file || item.userImage;
  if (imagePath) {
    result.userImage = formatImageUrl(imagePath, req);
  }

  return result;
};

// ==========================================
// 2. Student / User Reservations List (getMyReservations)
// ==========================================
export const toMyReservationsListResource = (items = [], req = null) => {
  return items.map((item) => {
    const res = {
      id: item.id,
      clinicId: item.clinic_id,
      clinicName: item.clinic_name,
      examType: item.exam_type ?? item.examType,
      status: item.status,
      is_overdue: Boolean(item.is_overdue),
      date: item.date,
      transfer:
        item.transferReason || item.ex_hosp_name
          ? {
            transferReason: item.transferReason,
            notes: item.notes,
            externalHospital: item.ex_hosp_name,
          }
          : null,
    };

    const imagePath =
      item.user_image_path || item.user_image_file || item.userImage;
    if (imagePath) {
      res.userImage = formatImageUrl(imagePath, req);
    }

    return res;
  });
};

// ==========================================
// 3. Admin All Reservations List (adminGetAllReservations)
// ==========================================
export const toAdminReservationsListResource = (items = [], req = null) => {
  return items.map((item) => {
    const userId = item.user_id ?? item.student_id ?? null;
    const userName = item.user_name ?? item.student_name ?? item.patient_name ?? item.Name;
    const rawImage = item.user_image_path || item.user_image_file || item.userImage;
    const userImgUrl = formatImageUrl(rawImage, req);

    const userObj = {
      id: userId,
      name: userName,
      national_id: item.national_id != null ? String(item.national_id) : null,
      phone_number: item.phone_number || null,
      profile_photo_url: userImgUrl,
      is_walk_in: !userId,
    };

    return {
      id: item.id,
      examType: item.exam_type,
      status: item.status,
      is_overdue: Boolean(item.is_overdue),
      date: item.date,
      clinic: item.clinic_name,
      level: item.level_name,
      user: userObj,
    };
  });
};

// ==========================================
// 4. Admin Single Reservation by ID (adminViewRequest)
// ==========================================
export const toAdminReservationResource = (item, req = null) => {
  if (!item) return null;
  const row = Array.isArray(item) ? item[0] : item;
  if (!row) return null;

  const rawImage = row.user_image_path || row.user_image_file || row.userImage;
  const userImgUrl = formatImageUrl(rawImage, req);
  const patientName =
    row.patient_name || row.Name || row.user_name || row.student_name || row.username || null;
  const nationalId = row.national_id != null ? String(row.national_id) : null;
  const phoneNumber = row.phone_number || row.user_phone || null;
  const userId = row.user_id ?? row.student_id ?? null;

  return {
    id: row.id,
    emergencyUser_id: row.id,
    name: patientName,
    patientName,
    nationalId,
    phoneNumber,
    clinicId: row.clinic_id,
    clinicName: row.clinic_name,
    levelId: row.level_id ?? null,
    levelName: row.level_name ?? null,
    facultyId: row.faculty_id ?? null,
    facultyName: row.faculty_name ?? null,
    govId: row.gov_id ?? null,
    govName: row.gov_name ?? null,
    nationalityId: row.nationality_id ?? null,
    nationalityName: row.nationality_name ?? null,
    time: row.date,
    date: row.date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    examType: row.exam_type ?? row.examType,
    status: row.status,
    is_overdue: Boolean(row.is_overdue),
    userImage: userImgUrl,

    user: {
      id: userId,
      user_id: userId,
      student_id: userId,
      name: patientName,
      email: row.user_email || row.student_email || null,
      national_id: nationalId,
      phone_number: phoneNumber,
      profile_photo_url: userImgUrl,
      faculty_id: row.faculty_id ?? null,
      faculty_name: row.faculty_name ?? null,
      level_id: row.level_id ?? null,
      level_name: row.level_name ?? null,
      gov_id: row.gov_id ?? null,
      gov_name: row.gov_name ?? null,
      nationality_id: row.nationality_id ?? null,
      nationality_name: row.nationality_name ?? null,
      is_walk_in: !userId,
    },

    transfer: row.transfer_id
      ? {
          id: row.transfer_id,
          transferId: row.transfer_id,
          status: row.transfer_status,
          externalHospital: row.transfered_to,
          hospital_name: row.transfered_to,
          transferReason: row.transferReason,
          notes: row.transfer_notes ?? row.notes ?? null,
        }
      : null,
  };
};

export const toSingleEmergencyReservationResource = toAdminReservationResource;

// ==========================================
// 5. Emergency Reservations List (adminGetAllEmergencyReservations)
// ==========================================
export const toEmergencyReservationsListResource = (
  items = [],
  req = null,
) => {
  return items.map((item) => {
    const rawImage = item.user_image_path || item.user_image_file || item.userImage;
    const userImgUrl = formatImageUrl(rawImage, req);
    const displayName = item.patient_name || item.Name || item.user_name || item.student_name;
    const nationalId = item.national_id != null ? String(item.national_id) : null;

    return {
      id: item.id,
      emergencyUser_id: item.id,
      name: displayName,
      nationalId,
      phoneNumber: item.phone_number,
      time: item.date,
      date: item.date,
      clinicName: item.clinic_name,
      levelName: item.level_name,
      facultyName: item.faculty_name,
      govName: item.gov_name,
      nationality: item.Nationlaity || item.nationality_name,
      userImage: userImgUrl,
    };
  });
};

// ==========================================
// 6. Accept / Decline Status (isAccepted)
// ==========================================
export const toAcceptStatusResource = (id, accepted) => ({
  id: Number(id),
  accepted,
  status: accepted ? "مقبول" : "مرفوض",
});

// Generic fallbacks / aliases
export const toReservationResource = toSingleReservationResource;
export const toReservationCollection = toMyReservationsListResource;
export const toEmergencyReservationResource =
  toSingleEmergencyReservationResource;
export const toEmergencyReservationCollection =
  toEmergencyReservationsListResource;
