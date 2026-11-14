import express from "express";

import * as controller from "./user.controller.js";
import * as authMiddleware from "../../middlewares/auth.middleware.js";
import * as fileUploader from "../../middlewares/file-upload.middleware.js";
import { updateValidator, sendMailMessageValidator } from "./user.validator.js";
import { restrictToUser, protect, hasPermission } from "../../middlewares/auth.middleware.js";
import { permissions } from "../../utils/permissions.js";

const router = express.Router();

router.use(protect);

router
  .route("/me")
  .get(restrictToUser, controller.getMe)
  .put(
    restrictToUser,
    fileUploader.uploadProfilePhoto,
    fileUploader.resizeUserPhoto,
    updateValidator,
    controller.updateMe,
  );

router.patch(
  "/me/resubmit-documents",
  restrictToUser,
  fileUploader.uploadAdminStudentFiles,
  fileUploader.resizeNationalIDFiles,
  fileUploader.resizeFeesFile,
  controller.resubmitDocuments,
);

// Users Management (Staff with USERS_READ permission)
router.use(hasPermission(permissions.USERS_READ));

router.route("/").get(controller.getAll);
router
  .route("/:id")
  .get(controller.get)
  .patch(hasPermission(permissions.USERS_WRITE), controller.update);

router.patch(
  "/:id/approve",
  hasPermission(permissions.USERS_WRITE),
  controller.approveDocuments,
);

router.patch(
  "/:id/reject",
  hasPermission(permissions.USERS_WRITE),
  controller.rejectDocuments,
);

router.post(
  "/:id/send-message",
  hasPermission(permissions.USERS_WRITE),
  sendMailMessageValidator,
  controller.sendMailMessage,
);

export default router;

