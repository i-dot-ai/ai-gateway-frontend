import { describe, expect, it } from 'vitest';
import type { LitellmCost } from './litellm';
import { MIN_USERS, percentile, spendBand, spendPercentiles } from './spendBand';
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

describe('spendBand', () => {
	describe('percentile', () => {
		it('interpolates linearly between closest ranks, as PERCENTILE_CONT', () => {
			expect(percentile([1, 2, 3, 4], 0.25)).toBe(1.75);
			expect(percentile([1, 2, 3, 4], 0.75)).toBe(3.25);
			expect(percentile([5], 0.25)).toBe(5);
		});
	});

	describe('spendPercentiles', () => {
		it('takes the 25th and 75th percentiles of per-user spend', () => {
			expect(spendPercentiles(users(11))).toEqual({ p25: 3.5, p75: 8.5 });
		});

		it('adds up spend across each user\'s keys before ranking', () => {
			const costs = [
				...users(10),
				cost({ user_id: 'user-10', key_token: 'tok-10b', spend: 90 }),
			];
			// user-10 now totals 100, so the top of the range moves but the count doesn't.
			expect(spendPercentiles(costs)).toEqual(spendPercentiles([...users(9), cost({ user_id: 'user-10', spend: 100 })]));
		});

		it('counts keys with no team as personal', () => {
			const costs = users(10).map((c) => ({ ...c, team_id: '', team_name: '' }));
			expect(spendPercentiles(costs)).toBeDefined();
		});

		it('leaves out team keys, unowned keys, the health-check key and users with no spend', () => {
			const costs = [
				...users(10),
				cost({ user_id: 'user-team', team_id: 'team-a', team_name: 'Team A', spend: 1000 }),
				cost({ user_id: null, spend: 1000 }),
				cost({ user_id: 'user-health', key_token: HEALTH_CHECK_KEY_TOKEN, spend: 1000 }),
				cost({ user_id: 'user-idle', spend: 0 }),
			];
			expect(spendPercentiles(costs)).toEqual(spendPercentiles(users(10)));
		});

		it(`is undefined with fewer than ${MIN_USERS} active users`, () => {
			expect(spendPercentiles(users(MIN_USERS - 1))).toBeUndefined();
			expect(spendPercentiles(users(MIN_USERS))).toBeDefined();
		});
	});

	describe('spendBand', () => {
		const percentiles = { p25: 10, p75: 50 };

		it('places 30-day spend in its band, with the boundaries in the middle', () => {
			expect(spendBand(9.99, 30, percentiles)).toBe('bottom 25%');
			expect(spendBand(10, 30, percentiles)).toBe('middle 50%');
			expect(spendBand(50, 30, percentiles)).toBe('middle 50%');
			expect(spendBand(50.01, 30, percentiles)).toBe('top 25%');
		});

		it('scales spend from each window to 30 days', () => {
			expect(spendBand(14, 7, percentiles)).toBe('top 25%'); // $60 / 30 days
			expect(spendBand(2, 7, percentiles)).toBe('bottom 25%'); // ~$8.57 / 30 days
			expect(spendBand(90, 90, percentiles)).toBe('middle 50%'); // $30 / 30 days
			expect(spendBand(180, 90, percentiles)).toBe('top 25%'); // $60 / 30 days
		});

		it('is undefined with no spend', () => {
			expect(spendBand(0, 30, percentiles)).toBeUndefined();
		});
	});
});
