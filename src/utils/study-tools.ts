export function setupStudyTools(host: HTMLElement, signal: AbortSignal) {
	const article = document.getElementById("post-container")!;
	const preview = host.querySelector<HTMLElement>("[data-preview]")!;
	const copy = host.querySelector<HTMLButtonElement>("[data-latex]")!;
	const en = () => document.documentElement.dataset.uiLang === "en";
	let active: Element | null = null;
	let hideTimer = 0;
	function hide() {
		clearTimeout(hideTimer);
		preview.hidden = true;
		active = null;
	}
	function show(target: Element) {
		clearTimeout(hideTimer);
		if (target === active) return;
		const content = preview.querySelector("p")!;
		const tex = target.querySelector(
			'annotation[encoding="application/x-tex"]',
		)?.textContent;
		if (tex) {
			copy.hidden = false;
			content.textContent = tex;
			copy.textContent = en() ? "Copy LaTeX" : "复制 LaTeX";
			copy.onclick = async () => {
				try {
					await navigator.clipboard.writeText(tex);
					copy.textContent = en() ? "Copied" : "已复制";
				} catch {
					window.prompt("LaTeX", tex);
				}
			};
		} else {
			const anchor = document.getElementById(
				target.getAttribute("href")?.slice(1) || "",
			);
			const paragraph = anchor?.closest("p, li");
			if (!paragraph) return;
			copy.hidden = true;
			content.textContent =
				paragraph.textContent?.replace(/↩.*$/, "").trim() || "";
		}
		active = target;
		preview.hidden = false;
		const box = target.getBoundingClientRect();
		preview.style.left =
			Math.max(8, Math.min(innerWidth - preview.offsetWidth - 8, box.left)) +
			"px";
		preview.style.top =
			Math.max(
				8,
				box.bottom + preview.offsetHeight + 12 < innerHeight
					? box.bottom + 6
					: box.top - preview.offsetHeight - 6,
			) + "px";
	}
	const selector =
		'.markdown-content a[href^="#ref-"], .markdown-content .katex';
	const enhance = () => {
		for (const formula of article.querySelectorAll<HTMLElement>(
			".markdown-content .katex:has(annotation)",
		)) {
			formula.tabIndex = 0;
			formula.setAttribute("aria-label", "查看公式 / View LaTeX");
		}
	};
	enhance();
	document.addEventListener("article:unlocked", enhance, { signal });
	for (const type of ["pointerover", "focusin", "click"]) {
		article.addEventListener(
			type,
			(event) => {
				const target = (event.target as Element).closest(selector);
				if (target) show(target);
			},
			{ signal },
		);
	}
	article.addEventListener(
		"keydown",
		(event) => {
			if (
				event.key === "Enter" &&
				(event.target as Element).matches(".katex")
			) {
				show(event.target as Element);
				copy.focus();
			}
		},
		{ signal },
	);
	const later = () => {
		hideTimer = window.setTimeout(hide, 240);
	};
	article.addEventListener(
		"pointerout",
		(event) => {
			if (active && !active.contains(event.relatedTarget as Node | null))
				later();
		},
		{ signal },
	);
	preview.onpointerenter = () => clearTimeout(hideTimer);
	preview.onpointerleave = later;
	document.addEventListener(
		"keydown",
		(e) => {
			if (e.key === "Escape") hide();
		},
		{ signal },
	);
	document.addEventListener(
		"pointerdown",
		(e) => {
			if (
				!preview.contains(e.target as Node) &&
				!active?.contains(e.target as Node)
			)
				hide();
		},
		{ signal },
	);
	window.addEventListener("scroll", hide, { signal, passive: true });
	signal.addEventListener("abort", hide);
}
