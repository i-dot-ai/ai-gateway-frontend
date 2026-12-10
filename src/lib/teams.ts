/**
 * Team budgets and keys for the /teams pages, read live from LiteLLM. A
 * team's budget caps the spend of every key in it.
 */
import { apiUrl, getLitellmConfig, logger, REQUEST_TIMEOUT_MS, unknownErrorMessage } from './litellm';
import { PERSONAL_TEAM_ALIAS, keyName, parseBudget, type UserBudget } from './litellmKeys';

const NO_BUDGET: UserBudget = { spend: 0, maxBudget: null, resetAt: null, tpmLimit: null, rpmLimit: null };

export interface TeamBudget {
	id: string;
	name: string;
	budget: UserBudget;
	/** First day (YYYY-MM-DD, UTC) of the current budget period, or null when the team has none. */
	periodStart: string | null;
}

export interface TeamKey {
	alias: string;
	/** LiteLLM's counter: spend in the key's own budget period, or ever when it has none. */
	spend: number;
	/** The key's own cap, or null if only the team budget applies. */
	maxBudget: number | null;
	/** When the key's own budget period resets, or null when it has none. */
	resetAt: string | null;
}

// LiteLLM's budget_duration: a number and unit (s, m, h, d, w or mo), or a word.
const DURATION_WORDS: Record<string, string> = { daily: "1d", weekly: "7d", monthly: "30d" };
const UNIT_SECONDS: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/**
 * The first day of the budget period that ends at `resetAt`, as YYYY-MM-DD in
 * UTC. Null when either value is missing or can't be read, so callers never
 * show a period they can't name.
 */
export function budgetPeriodStart(resetAt: string | null | undefined, duration: string | null | undefined): string | null {
	if (!resetAt || !duration) return null;
	const end = new Date(resetAt);
	if (Number.isNaN(end.getTime())) return null;
	const match = /^(\d+)(mo|[smhdw]?)$/.exec(DURATION_WORDS[duration.trim().toLowerCase()] ?? duration.trim());
	if (!match) return null;
	const value = Number(match[1]);
	const start = new Date(end);
	// LiteLLM resets a 30d budget on the 1st of each month, so its period is a calendar month.
	const months = match[2] === "mo" ? value : match[2] === "d" && value === 30 ? 1 : 0;
	if (months) start.setUTCMonth(start.getUTCMonth() - months);
	else start.setTime(end.getTime() - value * UNIT_SECONDS[match[2]] * 1000);
	return start.toISOString().slice(0, 10);
}

/** Share of the budget spent this period, 0-100+, or null when the team has no cap. */
export function budgetUsedPct(budget: UserBudget): number | null {
	if (budget.maxBudget === null || budget.maxBudget <= 0) return null;
	return (budget.spend / budget.maxBudget) * 100;
}

/** Tag colour for a share of budget used: amber from 75%, red from 90%, or null for plain text. */
export function usedTagColour(pct: number): "red" | "yellow" | null {
	if (pct >= 90) return "red";
	if (pct >= 75) return "yellow";
	return null;
}

/**
 * The teams the /teams pages show: every team except personal, which holds
 * everyone's personal keys rather than a product's.
 */
export function listedTeams(teams: ReadonlyArray<TeamBudget>): TeamBudget[] {
	return teams.filter((t) => t.name !== PERSONAL_TEAM_ALIAS);
}

/** Closest to its budget first, teams with no cap last; ties go to higher spend, then name. */
export function rankByBudgetUsed(teams: ReadonlyArray<TeamBudget>): TeamBudget[] {
	const used = (t: TeamBudget) => budgetUsedPct(t.budget) ?? -Infinity;
	return [...teams].sort(
		(a, b) => used(b) - used(a) || b.budget.spend - a.budget.spend || a.name.localeCompare(b.name),
	);
}

/** Total spend per team_id. Rows for keys with no team are skipped. */
export function spendByTeam(costs: ReadonlyArray<{ team_id: string; spend: number }>): Map<string, number> {
	const totals = new Map<string, number>();
	for (const c of costs) {
		if (c.team_id) totals.set(c.team_id, (totals.get(c.team_id) ?? 0) + c.spend);
	}
	return totals;
}

/** App keys look like `{team}/app/{env}`; people's team keys carry an email there instead. */
export function isAppKey(alias: string | null | undefined): boolean {
	return (alias ?? '').split('/')[1] === 'app';
}

export type KeyKind = "all" | "product" | "people";

/** Which of a team's keys its page counts: product (app) keys, people's team keys, or both. */
export const KEY_KINDS: ReadonlyArray<{ value: KeyKind; label: string }> = [
	{ value: "all", label: "All keys" },
	{ value: "product", label: "Product keys" },
	{ value: "people", label: "People's keys" },
];

/** Whether a key with this alias counts under `kind`. */
export function matchesKeyKind(alias: string | null | undefined, kind: KeyKind): boolean {
	if (kind === "all") return true;
	return isAppKey(alias) === (kind === "product");
}

/**
 * App keys listed one by one, people's keys rolled into a count and a total so
 * no one's email (part of their key alias) is shown to other people.
 *
 * A key with its own budget period shows LiteLLM's counter for that period,
 * which is what its budget is checked against. Every other figure comes from
 * `costs`, which the caller limits to the team's budget period: people's keys
 * mostly have no period, so their counters never reset and would mix periods.
 * A product key with usage that is no longer on the team still counts.
 */
export function splitTeamKeys(
	keys: ReadonlyArray<TeamKey>,
	costs: ReadonlyArray<{ key_alias: string | null; spend: number }>,
): {
	appKeys: Array<{ name: string; spend: number; maxBudget: number | null; resetAt: string | null }>;
	people: { count: number; spend: number };
} {
	const spendByAlias = new Map<string, number>();
	let peopleSpend = 0;
	for (const c of costs) {
		if (isAppKey(c.key_alias)) spendByAlias.set(c.key_alias!, (spendByAlias.get(c.key_alias!) ?? 0) + c.spend);
		else peopleSpend += c.spend;
	}
	const appKeyInfo = new Map(keys.filter((k) => isAppKey(k.alias)).map((k) => [k.alias, k]));
	const appKeys = [...new Set([...appKeyInfo.keys(), ...spendByAlias.keys()])]
		.map((alias) => {
			const key = appKeyInfo.get(alias);
			const ownPeriod = key?.resetAt ? key : undefined;
			return {
				name: keyName(alias),
				spend: ownPeriod ? ownPeriod.spend : (spendByAlias.get(alias) ?? 0),
				maxBudget: key?.maxBudget ?? null,
				resetAt: ownPeriod?.resetAt ?? null,
			};
		})
		.sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));
	return { appKeys, people: { count: keys.filter((k) => !isAppKey(k.alias)).length, spend: peopleSpend } };
}

function toTeamBudget(t: any): TeamBudget {
	return {
		id: t.team_id,
		name: t.team_alias || t.team_id,
		budget: parseBudget(t) ?? NO_BUDGET,
		periodStart: budgetPeriodStart(t.budget_reset_at, t.budget_duration),
	};
}

async function getJson(path: string, params: Record<string, string>): Promise<{ body?: any; status?: number; error?: string }> {
	const { config, error: configError } = getLitellmConfig();
	if (!config) return { error: configError };
	try {
		const response = await fetch(apiUrl(config, path, params), {
			headers: { Authorization: `Bearer ${config.apiKey}` },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		const body = await response.json().catch(() => null);
		if (!response.ok) {
			logger.error({ status: response.status, path }, `LiteLLM returned ${response.status}`);
			return { status: response.status, error: `LiteLLM returned ${response.status}` };
		}
		return { body, status: response.status };
	} catch (e) {
		logger.error({ err: e, path }, 'Unknown error contacting LiteLLM');
		return { error: unknownErrorMessage(e) };
	}
}

/** Every listed team with its budget. Uncached, so spend is current. */
export async function getTeamBudgets(): Promise<{ teams: TeamBudget[]; error?: string }> {
	const { body, error } = await getJson('/v2/team/list', { page_size: '100' });
	if (error) return { teams: [], error };
	if (!Array.isArray(body?.teams)) return { teams: [], error: 'LiteLLM returned no team list' };
	// One page of 100 covers every team today; say so if that stops being true.
	if ((body.total_pages ?? 1) > 1) logger.warn({ totalPages: body.total_pages }, 'Team list has more than one page; only the first is shown');
	return {
		teams: listedTeams(body.teams.map(toTeamBudget)),
	};
}

export interface TeamInfoResult {
	team?: TeamBudget;
	keys: TeamKey[];
	/** True when there is no such team, so the page can 404. */
	notFound?: boolean;
	error?: string;
}

/** One team's budget and its keys' spend. */
export async function getTeamInfo(teamId: string): Promise<TeamInfoResult> {
	const { body, status, error } = await getJson('/team/info', { team_id: teamId });
	if (status === 404) return { keys: [], notFound: true };
	if (error) return { keys: [], error };
	if (!body?.team_info) return { keys: [], error: 'LiteLLM returned no team info' };
	const team = toTeamBudget(body.team_info);
	if (listedTeams([team]).length === 0) return { keys: [], notFound: true };
	const keys: TeamKey[] = (Array.isArray(body.keys) ? body.keys : []).map((k: any) => ({
		alias: k.key_alias ?? 'unknown',
		spend: typeof k.spend === 'number' ? k.spend : 0,
		maxBudget: typeof k.max_budget === 'number' ? k.max_budget : null,
		resetAt: typeof k.budget_reset_at === 'string' ? k.budget_reset_at : null,
	}));
	return { team, keys };
}
