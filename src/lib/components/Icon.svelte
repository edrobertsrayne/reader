<script lang="ts">
	import type { Component } from 'svelte';
	import type { LucideProps } from '@lucide/svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bookmark from '@lucide/svelte/icons/bookmark';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Check from '@lucide/svelte/icons/check';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Contrast from '@lucide/svelte/icons/contrast';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Info from '@lucide/svelte/icons/info';
	import List from '@lucide/svelte/icons/list';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Mail from '@lucide/svelte/icons/mail';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import Library from '@lucide/svelte/icons/library';
	import Moon from '@lucide/svelte/icons/moon';
	import Menu from '@lucide/svelte/icons/menu';
	import PanelLeft from '@lucide/svelte/icons/panel-left';
	import PanelRight from '@lucide/svelte/icons/panel-right';
	import Pin from '@lucide/svelte/icons/pin';
	import Plus from '@lucide/svelte/icons/plus';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Rss from '@lucide/svelte/icons/rss';
	import Search from '@lucide/svelte/icons/search';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import SquareCheck from '@lucide/svelte/icons/square-check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
	import Sun from '@lucide/svelte/icons/sun';
	import X from '@lucide/svelte/icons/x';

	const icons: Record<string, Component<LucideProps>> = {
		inbox: Inbox,
		'panel-left': PanelLeft,
		'panel-right': PanelRight,
		plus: Plus,
		'sign-out': LogOut,
		external: ExternalLink,
		ellipsis: Ellipsis,
		'arrow-right': ArrowRight,
		bookmark: Bookmark,
		wand: WandSparkles,
		info: Info,
		list: List,
		back: ArrowLeft,
		check: Check,
		clock: Clock,
		pin: Pin,
		menu: Menu,
		settings: SlidersHorizontal,
		close: X,
		select: SquareCheck,
		calendar: Calendar,
		theme: Contrast,
		search: Search,
		mail: Mail,
		'chevron-left': ChevronLeft,
		'chevron-right': ChevronRight,
		trash: Trash2,
		'chevron-down': ChevronDown,
		'chevron-up': ChevronUp,
		rss: Rss,
		moon: Moon,
		sun: Sun,
		library: Library,
		compose: PenLine,
		keyboard: Keyboard,
		help: CircleQuestionMark
	};

	let {
		name,
		size = 16,
		class: className = ''
	}: { name: string; size?: number; class?: string } = $props();

	const Glyph = $derived(icons[name]);
</script>

{#if Glyph}
	<Glyph {size} strokeWidth={1.75} class={className} aria-hidden="true" />
{/if}
