-- Online payment (Razorpay): the gateway's order id, how it was paid, when, refunds and failures.
ALTER TABLE `payments`
  ADD COLUMN `gatewayOrderId` VARCHAR(64) NULL,
  ADD COLUMN `method` VARCHAR(30) NULL,
  ADD COLUMN `paidAt` DATETIME(3) NULL,
  ADD COLUMN `refundedCents` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `failureReason` VARCHAR(255) NULL,
  ADD UNIQUE INDEX `payments_gatewayOrderId_key`(`gatewayOrderId`);
