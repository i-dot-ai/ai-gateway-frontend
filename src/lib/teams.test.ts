import { describe, expect, it } from 'vitest';
import type { UserBudget } from './litellmKeys';
import { budgetUsedPct, isAppKey, listedTeams, matchesKeyKind, rankByBudgetUsed, splitTeamKeys, usedTagColour, type TeamBudget } from './teams';

function budget(spend: number, maxBudget: number | null): UserBudget {
	return { spend, maxBudget, resetAt: null, tpmLimit: null, rpmLimit: null };
}

function team(name: string, spend: number, maxBudget: number | null): TeamBudget {
	return { id: `t-${name}`, name, budget: budget(spend, maxBudget) };
}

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
			{ alias: 'alpha/app/dev', spend: 999, maxBudget: 500 },
			{ alias: 'alpha/alice@example.gov.uk/evals', spend: 999, maxBudget: null },
			{ alias: 'alpha/app/prod', spend: 999, maxBudget: 5000 },
			{ alias: 'alpha/bob@example.gov.uk/test', spend: 999, maxBudget: null },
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
			{ name: 'prod', spend: 300, maxBudget: 5000 },
			{ name: 'dev', spend: 20, maxBudget: 500 },
		]);
		expect(result.people).toEqual({ count: 2, spend: 6.5 });
		expect(JSON.stringify(result)).not.toContain('@');
	});

	it('keeps an app key that spent in the window but is no longer on the team', () => {
		const result = splitTeamKeys([], [{ key_alias: 'alpha/app/old', spend: 4 }]);
		expect(result.appKeys).toEqual([{ name: 'old', spend: 4, maxBudget: null }]);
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
