import { describe, expect, it } from 'vitest';
import type { LitellmCost } from './litellm';
import { formatWholeDollars, percentile, spendRange } from './spendRange';
import { HEALTH_CHECK_KEY_TOKEN } from './trends';

function cost(overrides: Partial<LitellmCost> = {}): LitellmCost {
	return {
		date: '2024-06-01',
		model_name: 'gpt-4',
		spend: 1,
		total_tokens: 100,
		prompt_tokens: 60,
		completion_tokens: 40,
		cache_read_input_tokens: 0,
		cache_creation_input_tokens: 0,
		api_requests: 2,
		failed_requests: 0,
		key_alias: 'personal/alice@example.gov.uk/default',
		key_token: 'tok-alice',
		user_id: 'user-alice',
		team_id: 'team-personal',
		team_name: 'personal',
		...overrides,
	};
}

/** One personal-key row per user, spending 1, 2, ... n. */
function users(n: number): LitellmCost[] {
	return Array.from({ length: n }, (_, i) => cost({ user_id: `user-${i + 1}`, key_token: `tok-${i + 1}`, spend: i + 1 }));
}

describe('spendRange', () => {
	describe('percentile', () => {
		it('interpolates linearly between closest ranks, as PERCENTILE_CONT', () => {
			expect(percentile([1, 2, 3, 4], 0.25)).toBe(1.75);
			expect(percentile([1, 2, 3, 4], 0.75)).toBe(3.25);
			expect(percentile([5], 0.25)).toBe(5);
		});
	});

	describe('spendRange', () => {
		it('takes the 25th and 75th percentiles of per-user spend', () => {
			expect(spendRange(users(11))).toEqual({ p25: 3.5, p75: 8.5 });
		});

		it("adds up spend across each user's keys and days before ranking", () => {
			const costs = [
				...users(3),
				cost({ user_id: 'user-3', key_token: 'tok-3b', spend: 7 }),
				cost({ user_id: 'user-3', date: '2024-06-02', spend: 10 }),
			];
			// user-3 totals 3 + 7 + 10 = 20.
			expect(spendRange(costs)).toEqual({ p25: 1.5, p75: 11 });
		});

		it('counts keys with no team as personal', () => {
			const costs = users(4).map((c) => ({ ...c, team_id: '', team_name: '' }));
			expect(spendRange(costs)).toEqual(spendRange(users(4)));
		});

		it('leaves out team keys, unowned keys, the health-check key and users with no spend', () => {
			const costs = [
				...users(4),
				cost({ user_id: 'user-team', team_id: 'team-a', team_name: 'Team A', spend: 1000 }),
				cost({ user_id: null, spend: 1000 }),
				cost({ user_id: 'user-health', key_token: HEALTH_CHECK_KEY_TOKEN, spend: 1000 }),
				cost({ user_id: 'user-idle', spend: 0 }),
			];
			expect(spendRange(costs)).toEqual(spendRange(users(4)));
		});

		it('is undefined when nobody spent anything', () => {
			expect(spendRange([])).toBeUndefined();
			expect(spendRange([cost({ spend: 0 })])).toBeUndefined();
		});
	});

	describe('formatWholeDollars', () => {
		it('rounds to the nearest dollar with thousands separators', () => {
			expect(formatWholeDollars(8.4)).toBe('$8');
			expect(formatWholeDollars(94.5)).toBe('$95');
			expect(formatWholeDollars(1249.6)).toBe('$1,250');
		});
	});
});
