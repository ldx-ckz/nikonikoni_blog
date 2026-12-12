import { readdirSync } from "node:fs";
import { copyFile, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = process.cwd();
const folders = ["desktop-banner", "mobile-banner", "post-card"];
export const illustrations = folders.flatMap((folder) =>
	readdirSync(join(root, "public/assets", folder))
		.filter((name) => /\.(jpe?g|png|webp|avif)$/i.test(name))
		.sort()
		.map((name) => ({ folder, src: `/assets/${folder}/${name}` })),
);

export async function buildIllustrations({ dir }) {
	const output = fileURLToPath(dir);
	const cache = join(root, "node_modules/.cache/blog-images");
	for (const folder of folders) {
		for (const base of [cache, output]) {
			await mkdir(join(base, "illustrations", folder), { recursive: true });
		}
	}
	const queue = [...illustrations];
	async function render() {
		while (queue.length) {
			const { src, folder } = queue.pop();
			const input = join(root, "public", src);
			const info = await stat(input);
			const widths = folder === "mobile-banner" ? [480, 960] :
				folder === "desktop-banner" ? [480, 1440, 2400] : [480, 960, 1600];
			for (const width of widths) {
				const name = src.replace("/assets/", "illustrations/") + `.${width}.webp`;
				const file = join(cache, name);
				const cached = await stat(file).catch(() => null);
				if (!cached || cached.mtimeMs < info.mtimeMs) {
					await sharp(input).rotate().resize({ width, withoutEnlargement: true })
						.webp({ quality: width === 480 ? 77 : 84 }).toFile(file);
				}
				await copyFile(file, join(output, name));
			}
		}
	}
	await Promise.all([render(), render()]);
}
