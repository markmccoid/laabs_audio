import { useEffect } from "react";
import { useActiveLibraryExperience } from "../auth/active-library-experience";
import { useAuthStore } from "../auth/auth-store";
import { useHomeShelves } from "../hooks/use-home-shelves";
import { publishCarPlayShelves } from "./carplay-service";

/**
 * Invisible bridge between the home-shelf derivation (React/query-bound) and
 * the CarPlay service. Mounted once in the root layout: whenever the visible
 * shelves change, they're handed to the CarPlay service, which renders them in
 * the car and snapshots them for headless cold launches.
 */
export const CarPlayShelfPublisher = () => {
	const { visibleShelves, progressByBookId, homeScopeKey, isCatalogLoading } = useHomeShelves();
	const status = useAuthStore((state) => state.status);
	const experience = useActiveLibraryExperience();
	// The catalog only loads for a book library; for any other it would look like it never finishes.
	const isLoading =
		status === "authenticated" &&
		(experience === "unresolved" || (experience === "book" && isCatalogLoading));

	useEffect(() => {
		// Who is signed in isn't known yet, so neither is what the car should show.
		if (status === "hydrating") return;
		publishCarPlayShelves({
			visibleShelves,
			progressByBookId,
			scopeKey: homeScopeKey,
			isLoading,
		});
	}, [visibleShelves, progressByBookId, homeScopeKey, isLoading, status]);

	return null;
};
