import { getBookTranscriptStatus } from "@/data/sqlite/shadow-db-transcripts";
import { exportTranscriptEpub, TranscriptEpubExportError } from "@/sharing/transcript-epub-export";
import { Alert } from "react-native";
import { toast } from "react-native-sonner";

/**
 * Ask the user what should happen to this book's Book Transcript before its
 * download is deleted — the Transcript dies with the download (CONTEXT.md
 * lifetime rule), so a complete transcript gets one last Transcript EPUB Export
 * offer. Resolves `true` when the deletion should go ahead.
 *
 * Dismissing the iOS share sheet is NOT a cancellation: only an export FAILURE
 * sends the user back to the choice.
 */
export const confirmTranscriptBeforeDelete = async (libraryItemId: string): Promise<boolean> => {
  const transcript = await getBookTranscriptStatus(libraryItemId).catch(() => null);
  if (!transcript) return true;

  if (transcript.status === "in_progress") {
    return new Promise<boolean>((resolve) => {
      Alert.alert(
        "Stop transcription?",
        "Deleting will stop and discard the in-progress transcription for this book.",
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          { text: "Continue", style: "destructive", onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
  }

  if (transcript.status !== "complete") return true;

  return new Promise<boolean>((resolve) => {
    Alert.alert(
      "Delete transcript too?",
      "Removing this download also removes its transcript. Export it as an EPUB first?",
      [
        {
          text: "Export EPUB then delete",
          onPress: () => {
            void exportTranscriptEpub({ libraryItemId })
              .then(() => resolve(true))
              .catch(async (error: unknown) => {
                toast.error("Export failed", {
                  description:
                    error instanceof TranscriptEpubExportError || error instanceof Error
                      ? error.message
                      : undefined,
                });
                // Export failed — re-ask rather than silently destroying the transcript.
                resolve(await confirmTranscriptBeforeDelete(libraryItemId));
              });
          },
        },
        {
          text: "Delete without exporting",
          style: "destructive",
          onPress: () => resolve(true),
        },
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
};
