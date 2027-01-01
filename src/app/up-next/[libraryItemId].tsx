import { LibraryItemScreen } from "@/components/detail/library-item-screen";
import { useLocalSearchParams } from "expo-router";

export default function UpNextLibraryItem() {
  const { libraryItemId } = useLocalSearchParams<{ libraryItemId: string }>();
  return <LibraryItemScreen libraryItemId={libraryItemId} />;
}
