ALTER TABLE reservations ADD COLUMN is_overdue BOOLEAN NOT NULL DEFAULT false,
  ADD INDEX reservations_cron_idx (status, date, id);

ALTER TABLE users ADD COLUMN documents_submitted_at DATETIME(0) NULL,
  ADD INDEX users_document_queue_idx (document_status, verified, documents_submitted_at);
UPDATE users SET documents_submitted_at = UTC_TIMESTAMP()
WHERE verified = true AND document_status = 'pending';

ALTER TABLE transfers ADD COLUMN assignment_version VARCHAR(36) NULL,
  ADD INDEX transfers_pending_queue_idx (status, hospital_id, created_at);

CREATE TABLE notifications (
  id INT NOT NULL AUTO_INCREMENT,
  type VARCHAR(64) NOT NULL,
  recipient_type VARCHAR(8) NOT NULL,
  recipient_id INT NOT NULL,
  entity_id INT NULL,
  context_key VARCHAR(36) NOT NULL,
  deduplication_key VARCHAR(191) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  next_retry_at DATETIME(0) NULL,
  locked_until DATETIME(0) NULL,
  lock_token VARCHAR(36) NULL,
  last_error VARCHAR(100) NULL,
  sent_at DATETIME(0) NULL,
  created_at DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  updated_at DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  PRIMARY KEY (id),
  UNIQUE INDEX notifications_dedupe_key (deduplication_key),
  INDEX notifications_due_idx (status, next_retry_at, id),
  INDEX notifications_lease_idx (status, locked_until)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
