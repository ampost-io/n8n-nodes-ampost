'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { NodeHelpers } = require('n8n-workflow');
const { Ampost } = require('../dist/nodes/Ampost/Ampost.node');
const { AmpostTrigger } = require('../dist/nodes/AmpostTrigger/AmpostTrigger.node');

const dir = path.join(__dirname, '..', 'templates');
const files = fs.readdirSync(dir).filter((file) => file.endsWith('.json'));
const descriptions = {
	'n8n-nodes-ampost.ampost': new Ampost().description,
	'n8n-nodes-ampost.ampostTrigger': new AmpostTrigger().description,
};

test('there are templates', () => {
	assert.ok(files.length >= 5);
});

for (const file of files) {
	test(`template ${file}`, () => {
		const workflow = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
		assert.ok(workflow.name, 'has a name');
		const names = new Set(workflow.nodes.map((node) => node.name));
		assert.equal(names.size, workflow.nodes.length, 'node names are unique');

		for (const [from, connection] of Object.entries(workflow.connections)) {
			assert.ok(names.has(from), `connection from unknown node ${from}`);
			// main, plus ai_languageModel and the like for AI sub-nodes
			for (const outputs of Object.values(connection))
				for (const output of outputs)
					for (const target of output)
						assert.ok(names.has(target.node), `connection to ${target.node}`);
		}

		// n8n's template guidelines: one overview note (How it works, Setup) naming the community
		// node package, its tested version and install guide, plus section notes from 4 nodes up.
		const stickies = workflow.nodes.filter((node) => node.type === 'n8n-nodes-base.stickyNote');
		const overview = stickies[0]?.parameters.content ?? '';
		assert.match(overview, /### How it works/, 'the overview note says how it works');
		assert.match(overview, /### Setup/, 'the overview note explains the setup');
		assert.match(overview, /\*\*n8n-nodes-ampost\*\* \(tested with \d+\.\d+\.\d+\)/, 'names the tested version');
		assert.match(overview, /docs\.n8n\.io\/integrations\/community-nodes\/installation/, 'links the install guide');
		assert.match(overview, /https:\/\/ampost\.io\/\?ref=n8n/, 'links ampost.io with ref=n8n');
		// n8n verified the node on 2026-12-03 (0.2.0): no note may say it is unverified or self-hosted only.
		assert.match(overview, /verified by n8n/, 'says the node is verified by n8n');
		assert.doesNotMatch(overview, /until n8n verifies|not verified|needs self-hosted/i, 'no unverified or self-hosted-only claim');
		const words = overview.split(/\s+/).length;
		assert.ok(words >= 100 && words <= 300, `overview has ${words} words, n8n asks for 100-300`);
		const working = workflow.nodes.length - stickies.length;
		if (working >= 4) assert.ok(stickies.length >= 2, 'section notes group the nodes');

		// No note covers part of a node: a section note holds its nodes whole, and the overview none.
		const box = (node) => {
			const [x, y] = node.position;
			const { width = 100, height = 100 } = node.type === 'n8n-nodes-base.stickyNote' ? node.parameters : {};
			return { left: x, top: y, right: x + width, bottom: y + height };
		};
		for (const sticky of stickies) {
			const n = box(sticky);
			for (const node of workflow.nodes.filter((candidate) => candidate.type !== 'n8n-nodes-base.stickyNote')) {
				const b = box(node);
				const apart = b.right <= n.left || b.left >= n.right || b.bottom <= n.top || b.top >= n.bottom;
				const inside = b.left >= n.left && b.right <= n.right && b.top >= n.top && b.bottom <= n.bottom;
				assert.ok(apart || (inside && sticky !== stickies[0]), `${sticky.name} overlaps ${node.name}`);
			}
		}

		const ampostNodes = workflow.nodes.filter((node) => descriptions[node.type]);
		assert.ok(ampostNodes.length > 0, 'uses the Ampost node');
		for (const node of ampostNodes) {
			const description = descriptions[node.type];
			assert.equal(node.typeVersion, description.version);
			assert.deepEqual(
				Object.keys(node.credentials ?? {}),
				['ampostApi'],
				`${node.name} credential`,
			);
			const withDefaults = NodeHelpers.getNodeParameters(
				description.properties,
				node.parameters,
				true,
				false,
				node,
				description,
			);
			for (const key of Object.keys(node.parameters)) {
				assert.ok(key in withDefaults, `${node.name}: ${key} is not a parameter here`);
			}
			const issues = NodeHelpers.getNodeParametersIssues(
				description.properties,
				{ ...node, parameters: withDefaults },
				description,
			);
			assert.equal(issues, null, `${node.name}: ${JSON.stringify(issues)}`);
		}

		// Templates never carry a key.
		assert.doesNotMatch(JSON.stringify(workflow), /amp_live_|amp_test_|whsec_/);
	});
}
