-- Reward credits and wallet money.
ALTER TABLE `orders`
  ADD COLUMN `walletCents` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `walletRefundedCents` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `creditsEarned` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `creditsStatus` VARCHAR(12) NOT NULL DEFAULT 'NONE';

CREATE TABLE `wallets` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `creditsPending` INTEGER NOT NULL DEFAULT 0,
  `creditsAvailable` INTEGER NOT NULL DEFAULT 0,
  `creditsDebt` INTEGER NOT NULL DEFAULT 0,
  `balanceCents` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `wallets_userId_key`(`userId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `wallet_transactions` (
  `id` VARCHAR(191) NOT NULL,
  `walletId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(20) NOT NULL,
  `orderId` VARCHAR(191) NULL,
  `pendingDelta` INTEGER NOT NULL DEFAULT 0,
  `availableDelta` INTEGER NOT NULL DEFAULT 0,
  `debtDelta` INTEGER NOT NULL DEFAULT 0,
  `balanceDeltaCents` INTEGER NOT NULL DEFAULT 0,
  `note` VARCHAR(255) NULL,
  `createdBy` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `wallet_transactions_walletId_createdAt_idx`(`walletId`, `createdAt`),
  INDEX `wallet_transactions_userId_idx`(`userId`),
  INDEX `wallet_transactions_orderId_idx`(`orderId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `wallets` ADD CONSTRAINT `wallets_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `wallet_transactions` ADD CONSTRAINT `wallet_transactions_walletId_fkey` FOREIGN KEY (`walletId`) REFERENCES `wallets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
