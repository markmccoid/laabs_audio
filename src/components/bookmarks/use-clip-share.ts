import { playerService } from "@/player";
import {
  deleteClipExportFile,
  extractClipExportFile,
  getClipExportErrorMessage,
  type ClipExportExtractionInput,
} from "@/sharing/clip-export-extractor";
import {
  createClipTranscriptExportFile,
  deleteClipTranscriptExportFile,
  type ClipTranscriptExportInput,
} from "@/sharing/clip-transcript-export";
import type { ClipTranscriptExportStage } from "@/transcription/clip-transcript-export-log";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { toast } from "react-native-sonner";

/**
 * Sharing a Clip Bookmark — its audio, or its text as Markdown — from any bookmark
 * editor (books and episodes). It owns the busy flags and the shared steps: hand
 * the Listening Position back from any preview, build the temporary file, open the
 * share sheet, report failures, and always delete the file afterwards. Callers
 * decide whether a clip can be shared and, for text, where the words come from.
 */

const getClipTranscriptExportErrorMessage = (error: unknown) => {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Unable to export clip transcript";
};

const shareFile = async (
  file: { fileUri: string; mimeType: string; uti: string },
  dialogTitle: string,
): Promise<boolean> => {
  if (!(await Sharing.isAvailableAsync())) {
    toast.info("Sharing is not available on this device");
    return false;
  }
  await Sharing.shareAsync(file.fileUri, { dialogTitle, mimeType: file.mimeType, UTI: file.uti });
  return true;
};

export type ClipTranscriptTextBuilder = (
  markStage: (stage: ClipTranscriptExportStage) => void,
) => Promise<ClipTranscriptExportInput>;

export const useClipShare = ({ logTag }: { logTag: string }) => {
  const [isExportingAudio, setIsExportingAudio] = useState(false);
  const [isExportingTranscript, setIsExportingTranscript] = useState(false);

  const shareAudio = async (input: ClipExportExtractionInput & { dialogTitle: string }) => {
    let fileUri: string | null = null;
    setIsExportingAudio(true);
    try {
      await playerService.restoreListeningPositionAfterPreview();
      const result = await extractClipExportFile(input);
      fileUri = result.fileUri;
      await shareFile(result, input.dialogTitle);
    } catch (error) {
      console.warn(`[${logTag}] Failed to export clip`, error);
      toast.error(getClipExportErrorMessage(error));
    } finally {
      setIsExportingAudio(false);
      await deleteClipExportFile(fileUri);
    }
  };

  /**
   * `buildInput` produces the document (transcript or recognized speech); it can
   * mark its own stages so a failure is logged against the step that broke.
   */
  const shareTranscript = async ({
    dialogTitle,
    buildInput,
    onError,
  }: {
    dialogTitle: string;
    buildInput: ClipTranscriptTextBuilder;
    onError?: (error: unknown, stage: ClipTranscriptExportStage) => void;
  }) => {
    let fileUri: string | null = null;
    let stage: ClipTranscriptExportStage = "unknown";
    const markStage = (next: ClipTranscriptExportStage) => {
      stage = next;
    };
    setIsExportingTranscript(true);
    try {
      markStage("restore_listening_position");
      await playerService.restoreListeningPositionAfterPreview();
      const input = await buildInput(markStage);
      markStage("create_export_file");
      const result = await createClipTranscriptExportFile(input);
      fileUri = result.fileUri;
      markStage("check_sharing");
      if (!(await Sharing.isAvailableAsync())) {
        toast.info("Sharing is not available on this device");
        return;
      }
      markStage("share_export_file");
      await Sharing.shareAsync(result.fileUri, {
        dialogTitle,
        mimeType: result.mimeType,
        UTI: result.uti,
      });
    } catch (error) {
      console.warn(`[${logTag}] Failed to export clip transcript`, error);
      onError?.(error, stage);
      toast.error(getClipTranscriptExportErrorMessage(error));
    } finally {
      setIsExportingTranscript(false);
      await deleteClipTranscriptExportFile(fileUri);
    }
  };

  return { isExportingAudio, isExportingTranscript, shareAudio, shareTranscript };
};
