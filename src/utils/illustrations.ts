import { illustrations as files } from "../../scripts/illustrations.mjs";
import { url } from "./url-utils";

export const illustrations: { folder: string; src: string }[] = files;
const originals = new Set(illustrations.map((image) => image.src));

export function artwork(src: string, width: 480 | 960 | 1440 | 1600 | 2400) {
	if (!src.startsWith("/")) return src;
	if (!import.meta.env.PROD || !originals.has(src)) return url(src);
	return url(src.replace("/assets/", "/illustrations/") + `.${width}.webp`);
}

export function coverSources(src: string) {
	if (!import.meta.env.PROD || !originals.has(src)) return undefined;
	return ([480, 960, 1600] as const)
		.map((width) => `${artwork(src, width)} ${width}w`)
		.join(", ");
}
