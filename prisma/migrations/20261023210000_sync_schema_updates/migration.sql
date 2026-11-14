-- AlterTable
ALTER TABLE `admin_log` ADD COLUMN `action` VARCHAR(100) NULL,
    ADD COLUMN `details` JSON NULL,
    ADD COLUMN `entity_id` INTEGER NULL,
    ADD COLUMN `entity_type` VARCHAR(50) NULL,
    ADD COLUMN `ip_address` VARCHAR(45) NULL,
    ADD COLUMN `status` VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    ADD COLUMN `user_agent` VARCHAR(255) NULL;

-- AlterTable
ALTER TABLE `admins` MODIFY `role` ENUM('SUPER_ADMIN', 'MEDICAL_TESTS_MANAGER', 'MEDICAL_CHECK_MANAGER', 'COUNTER', 'TRANSFER_CLERK', 'OBSERVER') NOT NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `document_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    ADD COLUMN `rejection_reason` VARCHAR(500) NULL,
    ADD COLUMN `reviewed_at` DATETIME(0) NULL,
    ADD COLUMN `reviewed_by` INTEGER NULL;

-- CreateTable
CREATE TABLE `email_verification_otps` (
    `email` VARCHAR(255) NOT NULL,
    `otp_hash` VARCHAR(255) NOT NULL,
    `expires_at` DATETIME(0) NOT NULL,
    `attempts_count` INTEGER NOT NULL DEFAULT 0,
    `used` BOOLEAN NOT NULL DEFAULT false,
    `last_sent_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`email`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
