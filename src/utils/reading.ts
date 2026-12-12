export type Place = {
	progress: number;
	heading: string;
	offset: number;
	time: number;
};

const prefix = "nikonikoni:read:";

export function getPlace(id: string): Place | null {
	try {
		const value = JSON.parse(localStorage.getItem(prefix + id) || "null");
		return value?.progress > 0 &&
			value.progress <= 1 &&
			typeof value.heading === "string"
			? value
			: null;
	} catch {
		return null;
	}
}

export function savePlace(id: string, place: Place | null) {
	try {
		if (place) localStorage.setItem(prefix + id, JSON.stringify(place));
		else localStorage.removeItem(prefix + id);
	} catch {
		// Reading remains available when storage is disabled.
	}
}
