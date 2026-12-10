import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserBudget } from './litellmKeys';
import { budgetPeriodStart, budgetUsedPct, isAppKey, listedTeams, matchesKeyKind, rankByBudgetUsed, spendByTeam, splitTeamKeys, usedTagColour, type TeamBudget } from './teams';

function budget(spend: number, maxBudget: number | null): UserBudget {
	return { spend, maxBudget, resetAt: null, tpmLimit: null, rpmLimit: null };
}

function team(name: string, spend: number, maxBudget: number | null): TeamBudget {
	return { id: `t-${name}`, name, budget: budget(spend, maxBudget), periodStart: null };
}

describe('spendByTeam', () => {
	it('sums spend per team', () => {
		const totals = spendByTeam([
			{ team_id: 'a', spend: 1.5 },
			{ team_id: 'b', spend: 2 },
			{ team_id: 'a', spend: 0.5 },
		]);
		expect(totals.get('a')).toBe(2);
		expect(totals.get('b')).toBe(2);
	});

	it('skips keys with no team', () => {
		expect([...spendByTeam([{ team_id: '', spend: 3 }]).keys()]).toEqual([]);
	});
});

describe('budgetUsedPct', () => {
	it('is spend as a share of the cap', () => {
		expect(budgetUsedPct(budget(750, 1000))).toBe(75);
		expect(budgetUsedPct(budget(1100, 1000))).toBeCloseTo(110);
	});

	it('is null when there is no cap', () => {
		expect(budgetUsedPct(budget(100, null))).toBeNull();
		expect(budgetUsedPct(budget(100, 0))).toBeNull();
	});
});

describe('rankByBudgetUsed', () => {
	it('puts the team closest to its budget first and uncapped teams last, by spend', () => {
		const teams = [team('beta', 250, 1000), team('free', 50, null), team('alpha', 900, 1000), team('big-free', 900, null)];
		expect(rankByBudgetUsed(teams).map((t) => t.name)).toEqual(['alpha', 'beta', 'big-free', 'free']);
	});

	it('breaks ties by spend, then by name', () => {
		const teams = [team('gamma', 0, 1000), team('zeta', 2, 100000), team('delta', 0, 1000), team('epsilon', 0, 1000)];
		expect(rankByBudgetUsed(teams).map((t) => t.name)).toEqual(['zeta', 'delta', 'epsilon', 'gamma']);
	});
});

describe('isAppKey', () => {
	it('matches the {team}/app/{env} shape only', () => {
		expect(isAppKey('alpha/app/prod')).toBe(true);
		expect(isAppKey('alpha/alice@example.gov.uk/evals')).toBe(false);
		expect(isAppKey('legacy-key')).toBe(false);
		expect(isAppKey(null)).toBe(false);
	});
});

describe('splitTeamKeys', () => {
	it('lists app keys by name with spend from the usage rows, and rolls people up without their aliases', () => {
		const keys = [
			{ alias: 'alpha/app/dev', spend: 999, maxBudget: 500, resetAt: null },
			{ alias: 'alpha/alice@example.gov.uk/evals', spend: 999, maxBudget: null, resetAt: null },
			{ alias: 'alpha/app/prod', spend: 999, maxBudget: 5000, resetAt: null },
			{ alias: 'alpha/bob@example.gov.uk/test', spend: 999, maxBudget: null, resetAt: null },
		];
		const costs = [
			{ key_alias: 'alpha/app/prod', spend: 200 },
			{ key_alias: 'alpha/app/prod', spend: 100 },
			{ key_alias: 'alpha/app/dev', spend: 20 },
			{ key_alias: 'alpha/alice@example.gov.uk/evals', spend: 5 },
			{ key_alias: null, spend: 1.5 },
		];
		const result = splitTeamKeys(keys, costs);
		expect(result.appKeys).toEqual([
			{ name: 'prod', spend: 300, maxBudget: 5000, resetAt: null },
			{ name: 'dev', spend: 20, maxBudget: 500, resetAt: null },
		]);
		expect(result.people).toEqual({ count: 2, spend: 6.5 });
		expect(JSON.stringify(result)).not.toContain('@');
	});

	it('uses a key\'s own counter when it has its own budget period, so it matches its budget', () => {
		const keys = [{ alias: 'alpha/app/prod', spend: 42, maxBudget: 100, resetAt: '2026-12-16T00:00:00Z' }];
		const result = splitTeamKeys(keys, [{ key_alias: 'alpha/app/prod', spend: 300 }]);
		expect(result.appKeys).toEqual([{ name: 'prod', spend: 42, maxBudget: 100, resetAt: '2026-12-16T00:00:00Z' }]);
	});

	it('keeps an app key that spent in the window but is no longer on the team', () => {
		const result = splitTeamKeys([], [{ key_alias: 'alpha/app/old', spend: 4 }]);
		expect(result.appKeys).toEqual([{ name: 'old', spend: 4, maxBudget: null, resetAt: null }]);
	});
});

describe('usedTagColour', () => {
	it('is amber from 75%, red from 90%, plain below', () => {
		expect(usedTagColour(74.9)).toBeNull();
		expect(usedTagColour(75)).toBe('yellow');
		expect(usedTagColour(90)).toBe('red');
		expect(usedTagColour(120)).toBe('red');
	});
});


describe('matchesKeyKind', () => {
	it('keeps product keys, people\'s keys, or both', () => {
		const product = 'alpha/app/prod';
		const person = 'alpha/alice@example.gov.uk/evals';
		expect([matchesKeyKind(product, 'all'), matchesKeyKind(person, 'all')]).toEqual([true, true]);
		expect([matchesKeyKind(product, 'product'), matchesKeyKind(person, 'product')]).toEqual([true, false]);
		expect([matchesKeyKind(product, 'people'), matchesKeyKind(person, 'people')]).toEqual([false, true]);
	});
});

describe('listedTeams', () => {
	it('leaves out the personal team only', () => {
		const teams = [team('alpha', 1, 1000), team('personal', 900, null), team('zeta', 0, 1000)];
		expect(listedTeams(teams).map((t) => t.name)).toEqual(['alpha', 'zeta']);
	});
});

describe('budgetPeriodStart', () => {
	it('steps back from the reset by the duration', () => {
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', '30d')).toBe('2026-11-16');
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', '1w')).toBe('2026-12-09');
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', '1mo')).toBe('2026-11-16');
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', 'monthly')).toBe('2026-11-16');
		expect(budgetPeriodStart('2026-12-16T12:00:00Z', '24h')).toBe('2026-12-15');
	});

	it('treats 30d as a calendar month, as LiteLLM resets it on the 1st', () => {
		expect(budgetPeriodStart('2026-03-01T00:00:00Z', '30d')).toBe('2026-02-01');
		expect(budgetPeriodStart('2027-01-01T00:00:00Z', '30d')).toBe('2026-12-01');
		expect(budgetPeriodStart('2026-03-01T00:00:00Z', '29d')).toBe('2026-01-31');
	});

	it('is null when the reset or duration is missing or unreadable', () => {
		expect(budgetPeriodStart(null, '30d')).toBeNull();
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', null)).toBeNull();
		expect(budgetPeriodStart('not a date', '30d')).toBeNull();
		expect(budgetPeriodStart('2026-12-16T00:00:00Z', 'fortnightly')).toBeNull();
	});
});

describe('LiteLLM team reads', () => {
	const ORIGINAL_ENV = { ...process.env };
	const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

	beforeEach(() => {
		process.env.LITELLM_URL = 'https://litellm.example.com';
		process.env.LITELLM_MASTER_KEY = 'test-key';
		vi.resetModules();
		vi.unstubAllGlobals();
	});

	afterEach(() => {
		process.env = { ...ORIGINAL_ENV };
		vi.unstubAllGlobals();
	});

	describe('getTeamBudgets', () => {
		it('reads the team list with the admin key and maps each team, leaving out personal', async () => {
			const fetchMock = vi.fn().mockResolvedValue(
				json({
					teams: [
						{ team_id: 't-1', team_alias: 'alpha', spend: 250, max_budget: 1000, budget_duration: '30d', budget_reset_at: '2026-12-16T00:00:00Z', tpm_limit: 10, rpm_limit: 5 },
						{ team_id: 't-2', team_alias: null, spend: 0, max_budget: null },
						{ team_id: 't-3', team_alias: 'personal', spend: 900, max_budget: null },
					],
				}),
			);
			vi.stubGlobal('fetch', fetchMock);
			const { getTeamBudgets } = await import('./teams');

			const result = await getTeamBudgets();

			const [url, init] = fetchMock.mock.calls[0];
			expect(String(url)).toBe('https://litellm.example.com/v2/team/list?page_size=100');
			expect(init.headers).toEqual({ Authorization: 'Bearer test-key' });
			expect(result).toEqual({
				teams: [
					{ id: 't-1', name: 'alpha', budget: { spend: 250, maxBudget: 1000, resetAt: '2026-12-16T00:00:00Z', tpmLimit: 10, rpmLimit: 5 }, periodStart: '2026-11-16' },
					{ id: 't-2', name: 't-2', budget: { spend: 0, maxBudget: null, resetAt: null, tpmLimit: null, rpmLimit: null }, periodStart: null },
				],
			});
		});

		it('returns an error, and no teams, when LiteLLM fails or sends no list', async () => {
			vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ detail: 'nope' }, 500)).mockResolvedValueOnce(json({ detail: 'odd' })));
			const { getTeamBudgets } = await import('./teams');

			expect(await getTeamBudgets()).toEqual({ teams: [], error: 'LiteLLM returned 500' });
			expect(await getTeamBudgets()).toEqual({ teams: [], error: 'LiteLLM returned no team list' });
		});

		it('returns an error when LiteLLM is unreachable', async () => {
			vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')));
			const { getTeamBudgets } = await import('./teams');

			const result = await getTeamBudgets();

			expect(result.teams).toEqual([]);
			expect(result.error).toBeDefined();
		});
	});

	describe('getTeamInfo', () => {
		it('reads one team by id and maps its budget and keys', async () => {
			const fetchMock = vi.fn().mockResolvedValue(
				json({
					team_info: { team_id: 't-1', team_alias: 'alpha', spend: 120, max_budget: 1000, budget_duration: '30d', budget_reset_at: '2026-12-16T00:00:00Z' },
					keys: [
						{ key_alias: 'alpha/app/prod', spend: 100, max_budget: 500, budget_reset_at: '2026-12-16T00:00:00Z' },
						{ key_alias: null, spend: 'n/a', max_budget: null, budget_reset_at: null },
					],
				}),
			);
			vi.stubGlobal('fetch', fetchMock);
			const { getTeamInfo } = await import('./teams');

			const result = await getTeamInfo('t-1');

			expect(String(fetchMock.mock.calls[0][0])).toBe('https://litellm.example.com/team/info?team_id=t-1');
			expect(result.error).toBeUndefined();
			expect(result.team).toMatchObject({ id: 't-1', name: 'alpha', periodStart: '2026-11-16' });
			expect(result.team!.budget).toMatchObject({ spend: 120, maxBudget: 1000 });
			expect(result.keys).toEqual([
				{ alias: 'alpha/app/prod', spend: 100, maxBudget: 500, resetAt: '2026-12-16T00:00:00Z' },
				{ alias: 'unknown', spend: 0, maxBudget: null, resetAt: null },
			]);
		});

		it('is not found for a 404 or the personal team, so neither page is shown', async () => {
			vi.stubGlobal(
				'fetch',
				vi
					.fn()
					.mockResolvedValueOnce(json({ detail: 'Team not found' }, 404))
					.mockResolvedValueOnce(json({ team_info: { team_id: 't-p', team_alias: 'personal' }, keys: [{ key_alias: 'personal/a@example.com/x' }] })),
			);
			const { getTeamInfo } = await import('./teams');

			expect(await getTeamInfo('nope')).toEqual({ keys: [], notFound: true });
			expect(await getTeamInfo('t-p')).toEqual({ keys: [], notFound: true });
		});

		it('is an error, not "not found", when LiteLLM fails or sends no team info', async () => {
			vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ detail: 'boom' }, 500)).mockResolvedValueOnce(json({ keys: [] })));
			const { getTeamInfo } = await import('./teams');

			expect(await getTeamInfo('t-1')).toEqual({ keys: [], error: 'LiteLLM returned 500' });
			expect(await getTeamInfo('t-1')).toEqual({ keys: [], error: 'LiteLLM returned no team info' });
		});
	});
});
