import { getPlace, type Place, savePlace } from "./reading";

export function setupReader(host: HTMLElement, signal: AbortSignal) {
	const id = host.dataset.id!;
	const article = document.getElementById("post-container")!;
	const focus = host.querySelector<HTMLButtonElement>("[data-focus]")!;
	const sliders = host.querySelectorAll<HTMLInputElement>("input[type=range]");
	const key = "nikonikoni:reader";
	const units: Record<string, string> = { size: "px", line: "", width: "vw" };
	let settings: Record<string, string> = {};
	try {
		settings = JSON.parse(localStorage.getItem(key) || "{}") || {};
	} catch {}
	function apply() {
		for (const input of sliders) {
			input.value = settings[input.name] || input.defaultValue;
			const text = input.value + units[input.name];
			input.parentElement!.querySelector("output")!.textContent = text;
			document.documentElement.style.setProperty(
				"--reading-" + input.name,
				text,
			);
		}
		const enabled = settings.focus === "on";
		document.body.classList.toggle("reading-focus", enabled);
		focus.setAttribute("aria-pressed", String(enabled));
	}
	const change = () => {
		const anchor = currentHeading();
		const before = anchor?.getBoundingClientRect().top;
		apply();
		if (anchor && before !== undefined)
			window.scrollBy({
				top: anchor.getBoundingClientRect().top - before,
				behavior: "instant",
			});
		try {
			localStorage.setItem(key, JSON.stringify(settings));
		} catch {}
	};
	focus.onclick = () => {
		settings.focus = settings.focus === "on" ? "off" : "on";
		change();
	};
	for (const input of sliders)
		input.oninput = () => {
			settings[input.name] = input.value;
			change();
		};
	host.querySelector<HTMLButtonElement>("[data-reset]")!.onclick = () => {
		settings = {};
		change();
	};
	apply();

	const banner = host.querySelector<HTMLElement>(".resume")!;
	const saved = getPlace(id);
	const params = new URLSearchParams(location.search);
	let pending: Place | null = null;
	let timer = 0;
	let headings: HTMLElement[] = [];
	const currentHeading = () =>
		headings.findLast((node) => node.getBoundingClientRect().top <= 105);
	const flush = () => {
		clearTimeout(timer);
		if (pending) savePlace(id, pending);
		pending = null;
	};
	const init = () => {
		const body = article.querySelector<HTMLElement>(".markdown-content");
		if (!body || signal.aborted) return;
		headings = Array.from(
			body.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4)[id]"),
		);
		const resume = () => {
			if (!saved) return;
			banner.hidden = true;
			const target = headings.find((node) => node.id === saved.heading);
			const bounds = body.getBoundingClientRect();
			const offset = target
				? target.getBoundingClientRect().top + saved.offset - 100
				: bounds.top -
					100 +
					saved.progress * Math.max(0, bounds.height - innerHeight + 124);
			window.scrollBy({ top: offset, behavior: "instant" });
		};
		if (saved && saved.progress < 0.99 && !location.hash) {
			if (params.has("resume")) resume();
			else {
				const title = headings
					.find((node) => node.id === saved.heading)
					?.textContent?.replace(/#$/, "");
				banner.querySelector("span")!.textContent =
					(title || "") + " " + Math.round(saved.progress * 100) + "%";
				banner.hidden = false;
				host.querySelector<HTMLButtonElement>("[data-resume]")!.onclick =
					resume;
				host.querySelector<HTMLButtonElement>("[data-restart]")!.onclick =
					() => {
						pending = null;
						savePlace(id, null);
						banner.hidden = true;
						window.scrollTo({ top: 0, behavior: "instant" });
					};
			}
		}
		window.addEventListener(
			"scroll",
			() => {
				const bounds = body.getBoundingClientRect();
				const length = bounds.height - innerHeight + 124;
				if (length <= 0 || bounds.top > 60 || !body.isConnected) return;
				banner.hidden = true;
				const heading = currentHeading();
				pending = {
					progress: Math.min(1, (100 - bounds.top) / length),
					heading: heading?.id || "",
					offset: heading ? 100 - heading.getBoundingClientRect().top : 0,
					time: Date.now(),
				};
				clearTimeout(timer);
				timer = window.setTimeout(flush, 250);
			},
			{ signal, passive: true },
		);
	};
	document.addEventListener("article:unlocked", init, { signal, once: true });
	window.addEventListener("pagehide", flush, { signal });
	requestAnimationFrame(() => requestAnimationFrame(init));
	return () => {
		flush();
		if (!document.querySelector("article-reading-tools")) {
			document.body.classList.remove("reading-focus");
			for (const name of Object.keys(units))
				document.documentElement.style.removeProperty("--reading-" + name);
		}
	};
}
