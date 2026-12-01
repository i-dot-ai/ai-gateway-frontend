/**
 * How a header nav item relates to the current path: it is the page itself, the
 * section the page sits in (a model under /models, a team under /teams), or
 * neither. Home is only ever the page, or every path would sit under it.
 */
export function navState(href: string, path: string): "page" | "section" | null {
	const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
	if (trimmed === href) return "page";
	if (href !== "/" && trimmed.startsWith(`${href}/`)) return "section";
	return null;
}
