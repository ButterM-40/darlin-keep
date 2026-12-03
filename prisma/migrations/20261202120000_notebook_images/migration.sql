-- CreateTable
CREATE TABLE "NotebookImage" (
    "id" TEXT NOT NULL,
    "notebookId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotebookImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotebookImage_notebookId_createdAt_idx" ON "NotebookImage"("notebookId", "createdAt");

-- AddForeignKey
ALTER TABLE "NotebookImage" ADD CONSTRAINT "NotebookImage_notebookId_fkey" FOREIGN KEY ("notebookId") REFERENCES "Notebook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookImage" ADD CONSTRAINT "NotebookImage_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
