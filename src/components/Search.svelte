<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import type { SearchResult } from "@/global";
import { panelManager } from "../utils/panel-manager.js";

let keywordDesktop = "";
let keywordMobile = "";
let result: SearchResult[] = [];
let isSearching = false;
let unavailable = false;
let active = -1;
let revision = 0;
let panel: HTMLDivElement;
let desktopInput: HTMLInputElement;
let mobileInput: HTMLInputElement;

const togglePanel = async () => {
	await panelManager.togglePanel("search-panel");
};

const setPanelVisibility = async (
	show: boolean,
	isDesktop: boolean,
): Promise<void> => {
	if (!isDesktop) return;
	await panelManager.togglePanel("search-panel", show);
};

const closeSearchPanel = async (): Promise<void> => {
	revision++;
	await panelManager.closePanel("search-panel");
	// 清空搜索关键词和结果
	keywordDesktop = "";
	keywordMobile = "";
	result = [];
};

async function search(value: string, desktop: boolean) {
	const token = ++revision;
	active = -1;
	result = [];
	if (!value.trim()) {
		isSearching = false;
		return setPanelVisibility(false, desktop);
	}
	isSearching = true;
	setPanelVisibility(true, desktop);
	try {
		if (!window.pagefind) {
			unavailable = true;
			return;
		}
		const response = await window.pagefind.search(value.trim());
		const pages = await Promise.all(
			response.results.slice(0, 15).map((item) => item.data()),
		);
		if (token !== revision) return;
		unavailable = false;
		result = pages.flatMap((page) => {
			const matches =
				page.sub_results?.filter((sub) => sub.url.includes("#")) ?? [];
			return (matches.length ? matches.slice(0, 4) : [page]).map((match) => {
				const url = new URL(match.url, location.origin);
				if (url.pathname.includes("/posts/")) {
					url.hash = new URLSearchParams({
						find: value.trim(),
						section: decodeURIComponent(url.hash.slice(1)),
					}).toString();
				}
				const section = match === page ? "" : match.title;
				return {
					...page,
					url: url.pathname + url.search + url.hash,
					excerpt: match.excerpt,
					meta: { title: page.meta.title + (section ? " › " + section : "") },
				};
			});
		});
	} catch {
		if (token === revision) unavailable = true;
	} finally {
		if (token === revision) isSearching = false;
	}
}

function keydown(e: KeyboardEvent) {
	if (e.isComposing) return;
	if (e.key === "Escape") {
		closeSearchPanel();
		return;
	}
	if (!result.length) return;
	if (e.key === "Enter") {
		e.preventDefault();
		location.assign(result[Math.max(0, active)].url);
		closeSearchPanel();
	} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
		e.preventDefault();
		active =
			active < 0
				? e.key === "ArrowDown"
					? 0
					: result.length - 1
				: (active + (e.key === "ArrowDown" ? 1 : -1) + result.length) %
					result.length;
		const row = panel.querySelectorAll("a")[active];
		if (row)
			panel.scrollTop = Math.max(0, row.offsetTop - panel.clientHeight / 2);
	}
}

onMount(() => {
	const controller = new AbortController();
	const options = { signal: controller.signal };
	document.addEventListener(
		"keydown",
		async (e) => {
			if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
			e.preventDefault();
			if (desktopInput.offsetWidth) desktopInput.focus();
			else {
				await panelManager.togglePanel("search-panel", true);
				mobileInput.focus();
			}
		},
		options,
	);
	document.addEventListener(
		"pagefindready",
		() => {
			if (keywordDesktop) search(keywordDesktop, true);
			else if (keywordMobile) search(keywordMobile, false);
		},
		options,
	);
	return () => controller.abort();
});
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
    <input placeholder="{i18n(I18nKey.search)}" bind:this={desktopInput} bind:value={keywordDesktop} on:keydown={keydown} on:input={e=>search(e.currentTarget.value,true)} aria-label="全站搜索 / Search (Ctrl+K)" on:focus={() => search(keywordDesktop, true)}
           class="transition-all pl-10 text-sm bg-transparent outline-0
         h-full w-40 active:w-60 focus:w-60 text-black/50 dark:text-white/50"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label="Search Panel" id="search-switch"
        class="btn-plain scale-animation lg:!hidden rounded-lg w-11 h-11 active:scale-90">
    <Icon icon="material-symbols:search" class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div bind:this={panel} id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
        <input placeholder="Search" bind:this={mobileInput} bind:value={keywordMobile} on:keydown={keydown} on:input={e=>search(e.currentTarget.value,false)} aria-label="全站搜索 / Search"
               class="pl-10 absolute inset-0 text-sm bg-transparent outline-0
               focus:w-60 text-black/50 dark:text-white/50"
        >
    </div>

    <!-- search results -->
    {#if (keywordDesktop.trim() || keywordMobile.trim()) && !result.length}
        <div role="status" class="p-4 text-sm text-70">
            <span class="ui-lang-zh">{isSearching ? "搜索中…" : unavailable ? "搜索索引暂不可用" : "没有找到结果，试试其他关键词"}</span>
            <span class="ui-lang-en">{isSearching ? "Searching…" : unavailable ? "Search index unavailable" : "No results. Try another keyword."}</span>
        </div>
    {/if}
    {#each result as item, i}
        <a href={item.url} on:click={closeSearchPanel}
           data-no-swup class:chosen={active === i}
           class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
       rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
            <div class="transition text-90 inline-flex font-bold group-hover:text-[var(--primary)]">
                {item.meta.title}<Icon icon="fa6-solid:chevron-right" class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary)]"></Icon>
            </div>
            <div class="transition text-sm text-50">
                {@html item.excerpt}
            </div>
        </a>
    {/each}
</div>

<style>
  .chosen { background:var(--btn-plain-bg-hover); }
  input:focus {
    outline: 0;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
</style>
