import { Alert } from "react-native";

type Confirmation = { title: string; message: string; button: string; isDestructive?: boolean };

const confirm = (
  { title, message, button, isDestructive = true }: Confirmation,
  onConfirm: () => void,
) =>
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: button, style: isDestructive ? "destructive" : "default", onPress: onConfirm },
  ]);

export const confirmDeleteShelf = (name: string, onConfirm: () => void) =>
  confirm(
    {
      title: "Delete bookshelf?",
      message: `Delete "${name}"? This cannot be undone.`,
      button: "Delete",
    },
    onConfirm,
  );

export const confirmDeletePlaylist = (name: string, onConfirm: () => void) =>
  confirm(
    {
      title: "Delete playlist?",
      message: `Delete "${name}" from Audiobookshelf? This cannot be undone.`,
      button: "Delete",
    },
    onConfirm,
  );

export const confirmRemoveMissingShelf = (name: string, onConfirm: () => void) =>
  confirm(
    {
      title: "Remove missing shelf?",
      message: `Remove "${name}" from this device?`,
      button: "Remove",
    },
    onConfirm,
  );

export const confirmRemoveFromApp = (name: string, onConfirm: () => void) =>
  confirm(
    {
      title: "Remove from app view?",
      message: `Hide "${name}" from app views while keeping it on Audiobookshelf?`,
      button: "Remove",
    },
    onConfirm,
  );

export const confirmConvertToPlaylist = (name: string, onConfirm: () => void) =>
  confirm(
    {
      title: "Convert to Playlist Shelf?",
      message: `Convert "${name}" to a playlist synced with Audiobookshelf?`,
      button: "Convert",
      isDestructive: false,
    },
    onConfirm,
  );

export const alertPlaylistNotCreated = () =>
  Alert.alert(
    "Unable to create playlist shelf",
    "Playlist shelves need a connection to your Audiobookshelf server.",
  );

export const alertPlaylistExists = (name: string) =>
  Alert.alert(
    "Playlist already exists",
    `Audiobookshelf already has a playlist named “${name}”, so a second one wasn’t made.`,
  );

export const alertShelfNameTaken = (name: string) =>
  Alert.alert(
    "Name already in use",
    `You already have a shelf named “${name}”. Rename it first, then restore this playlist.`,
  );
