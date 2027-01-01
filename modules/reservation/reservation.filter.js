/**
 * Query filter extractors and parsers for reservation endpoints.
 */

/**
 * Helper to parse month representation (string name or number 1-12) to integer (1-12).
 *
 * @param {string|number} val
 * @returns {number|null}
 */
export const parseMonth = (val) => {
  if (!val) return null;
  const num = parseInt(val, 10);
  if (!isNaN(num) && num >= 1 && num <= 12) return num;
  const names = {
    january: 1, jan: 1,
    february: 2, feb: 2,
    march: 3, mar: 3,
    april: 4, apr: 4,
    may: 5,
    june: 6, jun: 6,
    july: 7, jul: 7,
    august: 8, aug: 8,
    september: 9, sep: 9, sept: 9,
    october: 10, oct: 10,
    november: 11, nov: 11,
    december: 12, dec: 12,
  };
  const key = String(val).trim().toLowerCase();
  return names[key] || null;
};

/**
 * Extract and sanitize pagination query parameters.
 *
 * @param {Object} query - req.query or req
 * @returns {{ page: number, limit: number }}
 */
export const parsePagination = (query = {}) => {
  const q = query?.query || query;
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(parseInt(q.limit, 10) || 10, 100);
  return { page, limit };
};

/**
 * Extract and sanitize query filters for admin all reservations list.
 *
 * @param {Object} query - req.query or req
 * @returns {Object} Cleaned query filters
 */
export const getAdminReservationsFilter = (query = {}) => {
  const q = query?.query || query;
  const { page, limit } = parsePagination(q);
  const searchKey = q.searchKey || "";
  const examType = q.examType || q.exam_type || null;
  const month = parseMonth(q.month);
  const year = q.year ? parseInt(q.year, 10) : null;
  const clinicId = q.clinic_id || q.clinicId || null;
  const status = q.status || null;
  const isOverdue = q.is_overdue === "true" ? true : q.is_overdue === "false" ? false : null;
  const date = q.date || null;
  const facultyId = q.faculty_id || q.facultyId || null;
  const levelId = q.level_id || q.levelId || null;
  const gender = q.gender || null;
  const nationalityId = q.nationality_id || q.nationalityId || null;
  const userId = q.user_id || q.userId || q.student_id || q.studentId || null;

  return {
    page,
    limit,
    searchKey,
    examType,
    month,
    year,
    clinicId,
    status,
    isOverdue,
    date,
    facultyId,
    levelId,
    gender,
    nationalityId,
    userId,
    user_id: userId,
  };
};

/**
 * Extract and sanitize query filters for emergency reservations list.
 *
 * @param {Object} query - req.query or req
 * @returns {Object} Cleaned query filters
 */
export const getEmergencyReservationsFilter = (query = {}) => {
  const q = query?.query || query;
  const { page, limit } = parsePagination(q);
  const searchKey = q.searchKey || "";
  const month = parseMonth(q.month);
  const year = q.year ? parseInt(q.year, 10) : null;

  return {
    page,
    limit,
    searchKey,
    month,
    year,
  };
};

/**
 * Extract and sanitize query filters for student/user reservations list.
 *
 * @param {Object} query - req.query or req
 * @returns {{ page: number, limit: number }}
 */
export const getMyReservationsFilter = (query = {}) => {
  return parsePagination(query);
};

export default {
  parseMonth,
  parsePagination,
  getAdminReservationsFilter,
  getEmergencyReservationsFilter,
  getMyReservationsFilter,
};
