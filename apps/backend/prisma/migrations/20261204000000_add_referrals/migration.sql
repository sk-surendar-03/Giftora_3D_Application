-- Referrals: a code per customer, who referred whom, and the referral rows.
ALTER TABLE `users`
  ADD COLUMN `referralCode` VARCHAR(12) NULL,
  ADD COLUMN `referredByUserId` VARCHAR(191) NULL,
  ADD UNIQUE INDEX `users_referralCode_key`(`referralCode`),
  ADD INDEX `users_referredByUserId_idx`(`referredByUserId`);

ALTER TABLE `registration_otps` ADD COLUMN `referralCode` VARCHAR(12) NULL;

CREATE TABLE `referrals` (
  `id` VARCHAR(191) NOT NULL,
  `referrerId` VARCHAR(191) NOT NULL,
  `referredId` VARCHAR(191) NOT NULL,
  `code` VARCHAR(12) NOT NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'JOINED',
  `orderId` VARCHAR(191) NULL,
  `referrerCredits` INTEGER NOT NULL DEFAULT 0,
  `friendCredits` INTEGER NOT NULL DEFAULT 0,
  `voidReason` VARCHAR(255) NULL,
  `rewardedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `referrals_referredId_key`(`referredId`),
  INDEX `referrals_referrerId_idx`(`referrerId`),
  INDEX `referrals_status_idx`(`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
