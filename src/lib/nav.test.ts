import { describe, expect, it } from 'vitest';
import { navState } from './nav';

describe('navState', () => {
	it('marks the page itself, ignoring a trailing slash', () => {
		expect(navState('/teams', '/teams')).toBe('page');
		expect(navState('/teams', '/teams/')).toBe('page');
		expect(navState('/', '/')).toBe('page');
	});

	it('marks the section for pages under it', () => {
		expect(navState('/teams', '/teams/t-alpha')).toBe('section');
		expect(navState('/models', '/models/abc')).toBe('section');
		expect(navState('/tooling', '/tooling/claude-code')).toBe('section');
	});

	it('does not match a different section that shares a prefix, or treat everything as under home', () => {
		expect(navState('/teams', '/teamsx')).toBeNull();
		expect(navState('/', '/teams')).toBeNull();
		expect(navState('/models', '/teams/t-1')).toBeNull();
	});
});
