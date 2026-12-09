/**
 * Pure helpers for placing a user's spend among other users' - the "You're in
 * the top 25% of users by spend" line on the home page. Kept free of any
 * fetch/DOM code so the calculation can be unit tested without mocking network
 * calls, matching costs.ts / usage.ts.
 */
import type { LitellmCost } from "./litellm";
import { isHealthCheckCost } from "./trends";

/** The 25th and 75th percentiles of per-user spend over `PERCENTILE_WINDOW_DAYS`. */
export interface SpendPercentiles {
	p25: number;
	p75: number;
}

export type SpendBand = "bottom 25%" | "middle 50%" | "top 25%";

/** The window the percentiles cover; a user's spend is scaled to it before comparing. */
export const PERCENTILE_WINDOW_DAYS = 30;

/** Fewer active users than this and the percentiles say little (and say too much about individuals). */
export const MIN_USERS = 10;

// Alias of the team personal keys are scoped to (see litellmKeys.ts).
const PERSONAL_TEAM_NAME = "personal";

function isPersonalKey(cost: LitellmCost): boolean {
	return cost.team_id === "" || cost.team_name === PERSONAL_TEAM_NAME;
}

/** Linear interpolation between closest ranks, as Postgres' PERCENTILE_CONT. `sorted` must be ascending and non-empty. */
export function percentile(sorted: ReadonlyArray<number>, p: number): number {
	const rank = p * (sorted.length - 1);
	const lower = Math.floor(rank);
	const upper = Math.ceil(rank);
	return sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower);
}

/**
 * The 25th and 75th percentiles of per-user spend across personal keys, counting
 * only users who spent something. Undefined when there are fewer than MIN_USERS.
 */
export function spendPercentiles(costs: ReadonlyArray<LitellmCost>): SpendPercentiles | undefined {
	const spendByUser = new Map<string, number>();
	for (const c of costs) {
		if (!c.user_id || !isPersonalKey(c) || isHealthCheckCost(c)) continue;
		spendByUser.set(c.user_id, (spendByUser.get(c.user_id) ?? 0) + c.spend);
	}
	const totals = [...spendByUser.values()].filter((s) => s > 0).sort((a, b) => a - b);
	if (totals.length < MIN_USERS) return undefined;
	return { p25: percentile(totals, 0.25), p75: percentile(totals, 0.75) };
}

/** Which band `spend` over `days` falls in, once scaled to the percentiles' window. Undefined for no spend. */
export function spendBand(spend: number, days: number, percentiles: SpendPercentiles): SpendBand | undefined {
	if (spend <= 0 || days <= 0) return undefined;
	const scaled = (spend * PERCENTILE_WINDOW_DAYS) / days;
	if (scaled < percentiles.p25) return "bottom 25%";
	if (scaled > percentiles.p75) return "top 25%";
	return "middle 50%";
}
