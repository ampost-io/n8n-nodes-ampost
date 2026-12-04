'use strict';

// The Code nodes of templates/recover-failed-posts.json, run with n8n's $-helpers stubbed:
// validation, dedupe, routing, the retry cap and the log row of a failed call.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const workflow = require(path.join(__dirname, '..', 'templates', 'recover-failed-posts.json'));
const jsCode = (name) => workflow.nodes.find((node) => node.name === name).parameters.jsCode;

function run(name, { input = [], json = {}, nodes = {}, memory = {} } = {}) {
	const $input = { all: () => input.map((item) => ({ json: item })) };
	const $ = (node) => {
		if (!(node in nodes)) throw new Error(`no paired item from ${node}`);
		return { item: { json: nodes[node] }, first: () => ({ json: nodes[node] }) };
	};
	const fn = new Function('$input', '$json', '$', '$getWorkflowStaticData', jsCode(name));
	return fn($input, json, $, () => memory);
}

const settings = { maxRetries: 2, retryAfterMinutes: 30, saveFixesAs: 'draft', brandVoice: 'Plain' };
const failed = (id, code, extra = {}) => ({
	...settings,
	id,
	type: 'post.platform.failed',
	createdAt: '2026-12-04T10:00:00Z',
	data: {
		post: { id: 'post-1', text: 'Hello', options: { twitter: { text: 'Hello X' } }, media: [{ url: 'https://example.com/a.png', type: 'image', width: 10 }] },
		platformPost: { platform: 'twitter', accountId: 'acc-1', platformSetId: 'set-1', error: { code, message: code.toLowerCase(), ...extra } },
	},
});
const routes = (out) => out.map((item) => item.json.route);

test('empty input and non-events give nothing', () => {
	assert.deepEqual(run('Classify the event'), []);
	const junk = [{}, { id: 'e1' }, { ...settings, id: 'e2', type: 'post.platform.failed', data: {} }, { ...settings, id: 'e3', type: 'webhook.test', data: {} }];
	assert.deepEqual(run('Classify the event', { input: junk }), []);
});

test('routes each failure by its code', () => {
	const out = run('Classify the event', {
		input: [
			failed('e1', 'RATE_LIMITED'),
			failed('e2', 'TWEET_TOO_LONG'),
			failed('e3', 'AUTH_EXPIRED'),
			failed('e4', 'CONTENT_VIOLATION'),
			failed('e5', 'SOMETHING_NEW', { retryable: true }),
		],
	});
	assert.deepEqual(routes(out), ['retry', 'rewrite', 'reconnect', 'person', 'retry']);
	const rewrite = out[1].json;
	assert.equal(rewrite.text, 'Hello X', 'the platform text, not the default');
	assert.deepEqual(rewrite.media, [{ url: 'https://example.com/a.png', type: 'image' }]);
	assert.equal(rewrite.platformSetId, 'set-1');
});

test('skips repeated deliveries and caps retries and rewrites', () => {
	const memory = {};
	const once = run('Classify the event', { input: [failed('e1', 'PLATFORM_ERROR'), failed('e1', 'PLATFORM_ERROR')], memory });
	assert.deepEqual(routes(once), ['retry'], 'the same event id runs once');
	const later = run('Classify the event', { input: [failed('e2', 'PLATFORM_ERROR'), failed('e3', 'PLATFORM_ERROR')], memory });
	assert.deepEqual(routes(later), ['retry', 'person']);
	assert.match(later[1].json.reason, /Still failing after 2 retries/);
	const text = run('Classify the event', { input: [failed('e4', 'DUPLICATE_TWEET'), failed('e5', 'DUPLICATE_TWEET')], memory });
	assert.deepEqual(routes(text), ['rewrite', 'person']);
});

test('account events: reconnect alerts, connected recovers', () => {
	const account = { id: 'acc-1', platform: 'bluesky', username: 'me' };
	const out = run('Classify the event', {
		input: [
			{ ...settings, id: 'a1', type: 'account.needs_reconnect', data: { account } },
			{ ...settings, id: 'a2', type: 'account.connected', data: { account } },
			{ ...settings, id: 'a3', type: 'account.disconnected', data: {} },
		],
	});
	assert.deepEqual(routes(out), ['reconnect', 'recover']);
	assert.ok(out[1].json.accountCodes.includes('AUTH_EXPIRED'));
});

test('picks only recent login failures on the reconnected account', () => {
	const event = { route: 'recover', accountId: 'acc-1', accountCodes: ['AUTH_EXPIRED'], eventId: 'a2' };
	const now = new Date().toISOString();
	const post = (id, accountId, status, code, timestamp = now) => ({ id, createdAt: now, platformPosts: [{ accountId, status, error: code ? { code, timestamp } : null }] });
	const out = run('Pick posts to retry', {
		nodes: { 'Classify the event': event },
		input: [
			post('p1', 'acc-1', 'failed', 'AUTH_EXPIRED'),
			post('p2', 'acc-1', 'failed', 'TWEET_TOO_LONG'),
			post('p3', 'acc-2', 'failed', 'AUTH_EXPIRED'),
			post('p4', 'acc-1', 'published', null),
			post('p5', 'acc-1', 'failed', 'AUTH_EXPIRED', '2020-01-01T00:00:00Z'),
		],
	});
	assert.deepEqual(out.map((item) => item.json.postId), ['p1']);
	assert.deepEqual(run('Pick posts to retry', { nodes: { 'Classify the event': event }, input: [] }), []);
});

test('the fixed post is cut at a word and targets the failed account', () => {
	const event = { platform: 'twitter', platformSetId: 'set-1', maxLength: 20, postId: 'post-1', text: 'old', linkUrl: 'https://example.com', media: [], saveFixesAs: 'queue' };
	const { json } = run('Build the fixed post', { json: { text: '"Twelve words that are far too long for twenty"' }, nodes: { 'Write the limits': event } });
	assert.equal(json.body.text, 'Twelve words that…');
	assert.deepEqual(json.body.targets, [{ platformSetId: 'set-1', platforms: ['twitter'] }]);
	assert.equal(json.body.useQueue, true);
	assert.equal(json.body.linkUrl, 'https://example.com');
	const empty = run('Build the fixed post', { json: { text: '' }, nodes: { 'Write the limits': { ...event, saveFixesAs: 'draft' } } });
	assert.equal(empty.json.rewritten, false);
	assert.equal(empty.json.body.useQueue, undefined);
});

test('log rows: failed calls, retries, fixes and alerts', () => {
	const classified = { route: 'retry', at: 't', event: 'post.platform.failed', platform: 'twitter', account: 'acc-1', accountId: 'acc-1', postId: 'post-1', code: 'RATE_LIMITED', reason: 'rate', attempt: 1 };
	const log = (json, nodes) => run('Write the log row', { json, nodes }).json;

	const failedCall = log({ error: 'Ampost: 409 INVALID_STATUS_TRANSITION' }, { 'Classify the event': classified });
	assert.equal(failedCall.needsPerson, true);
	assert.match(failedCall.action, /^Failed: Ampost: 409/);

	const retried = log({ id: 'post-1', status: 'partial', platformPosts: [{ accountId: 'acc-1', status: 'pending' }] }, { 'Classify the event': classified });
	assert.deepEqual([retried.needsPerson, retried.action], [false, 'Retried (attempt 1): pending']);

	const rewrite = { ...classified, route: 'rewrite' };
	const saved = log({ id: 'post-2', status: 'draft' }, { 'Classify the event': rewrite, 'Build the fixed post': { rewritten: true } });
	assert.equal(saved.needsPerson, false);
	assert.match(saved.action, /new post \(draft, post-2\)/);
	const refused = log({ valid: false, errors: [], targets: [{ errors: [{ message: 'Too long' }] }] }, { 'Classify the event': rewrite, 'Build the fixed post': { rewritten: true } });
	assert.deepEqual([refused.needsPerson, refused.action], [true, 'The rewrite did not pass Ampost: Too long']);

	const reconnect = log({}, { 'Classify the event': { ...classified, route: 'reconnect' } });
	assert.equal(reconnect.needsPerson, true);
	assert.match(reconnect.action, /Reconnect the account/);

	const recovered = log({ id: 'p1', status: 'posting', platformPosts: [{ accountId: 'acc-1', status: 'publishing' }] }, {
		'Pick posts to retry': { ...classified, route: 'recover', postId: 'p1', attempt: undefined },
	});
	assert.equal(recovered.postId, 'p1');
	assert.equal(recovered.needsPerson, false);
});
