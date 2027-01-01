import { types } from "../notification/notification-data.js";
import { sendAlertDigest } from "../notification/send-alert-digest.js";

export const alertPendingDocuments = () => sendAlertDigest(types.documents);
