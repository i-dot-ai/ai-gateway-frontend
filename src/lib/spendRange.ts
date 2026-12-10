/**
 * Pure helpers for the typical spend range on the home page - "Most users spent
 * between $8 and $95 in the last 30 days". Kept free of any fetch/DOM code so
 * the calculation can be unit tested without mocking network calls, matching
 * costs.ts / usage.ts.
 */
import type { LitellmCost } from "./litellm";
import { PERSONAL_TEAM_ALIAS } from "./litellmKeys";
import { isHealthCheckCost } from "./trends";

/** The 25th and 75th percentiles of per-user spend. */
export interface SpendRange {
	p25: number;
	p75: number;
}

function isPersonalKey(cost: LitellmCost): boolean {
	return cost.team_id === "" || cost.team_name === PERSONAL_TEAM_ALIAS;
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
 * only users who spent something. Undefined when nobody did.
 */
export function spendRange(costs: ReadonlyArray<LitellmCost>): SpendRange | undefined {
	const spendByUser = new Map<string, number>();
	for (const c of costs) {
		if (!c.user_id || !isPersonalKey(c) || isHealthCheckCost(c)) continue;
		spendByUser.set(c.user_id, (spendByUser.get(c.user_id) ?? 0) + c.spend);
	}
	const totals = [...spendByUser.values()].filter((s) => s > 0).sort((a, b) => a - b);
	if (totals.length === 0) return undefined;
	return { p25: percentile(totals, 0.25), p75: percentile(totals, 0.75) };
}

/** Spend to the nearest whole dollar ("$8", "$1,250"). */
export function formatWholeDollars(spend: number): string {
	return `$${Math.round(spend).toLocaleString("en-GB")}`;
}
