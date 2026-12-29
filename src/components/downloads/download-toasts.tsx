import { subscribeToDownloadEvents } from "@/downloads/download-events";
import { downloadQueueStore } from "@/downloads/download-queue-store";
import { useOpenBook } from "@/navigation/use-open-book";
import { useEffect } from "react";
import { toast } from "react-native-sonner";

/** Says when a download fails, and once when the queue has emptied. */
export const DownloadToasts = () => {
  const openBook = useOpenBook();

  useEffect(() => {
    let completedCount = 0;
    return subscribeToDownloadEvents(({ status, item, message }) => {
      const title = item.title ?? "Your book";
      if (status === "failed") {
        toast.error(`Couldn't download ${title}`, {
          description: message,
          action: { label: "Open", onClick: () => openBook(item.libraryItemId) },
        });
      } else {
        completedCount += 1;
      }

      const isStillWorking = downloadQueueStore
        .getState()
        .items.some(
          (other) => other.ownerUserId === item.ownerUserId && other.status !== "failed",
        );
      if (isStillWorking || completedCount === 0) return;
      toast.success(
        completedCount === 1 ? "Download complete" : `${completedCount} books downloaded`,
        { description: completedCount === 1 && status === "completed" ? title : undefined },
      );
      completedCount = 0;
    });
  }, [openBook]);

  return null;
};
