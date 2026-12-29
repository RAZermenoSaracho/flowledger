-- AlterTable
ALTER TABLE "Group" ADD COLUMN     "currency" TEXT;

-- CreateTable
CREATE TABLE "GroupCategoryBudget" (
    "categoryId" TEXT NOT NULL,
    "amount" DECIMAL(38,18) NOT NULL,
    "currency" TEXT NOT NULL,

    CONSTRAINT "GroupCategoryBudget_pkey" PRIMARY KEY ("categoryId")
);

-- AddForeignKey
ALTER TABLE "GroupCategoryBudget" ADD CONSTRAINT "GroupCategoryBudget_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

