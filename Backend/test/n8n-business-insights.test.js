import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const workflowUrl = new URL(
  '../n8n/workflows/business-insights.json',
  import.meta.url,
);
const workflow = JSON.parse(await readFile(workflowUrl, 'utf8'));

function nodeNamed(name) {
  const node = workflow.nodes.find((entry) => entry.name === name);
  assert.ok(node, `Expected workflow node "${name}".`);
  return node;
}

function runCode(name, json, nodeLookup = () => undefined) {
  const node = nodeNamed(name);
  const code = new Function('$json', '$', node.parameters.jsCode);
  return code(json, nodeLookup);
}

function contextWithAlerts(lowStockCount, outOfStockCount) {
  return {
    data: {
      inventory: {},
      completed_sales: {},
      inventory_alerts: {
        low_stock: {
          total_products: lowStockCount,
          products: lowStockCount > 0 ? [{ name: 'Tea' }] : [],
        },
        out_of_stock: {
          total_products: outOfStockCount,
          products: outOfStockCount > 0 ? [{ name: 'Coffee' }] : [],
        },
      },
    },
  };
}

test('business insights workflow is an inactive, credential-free import template', () => {
  const nodeNames = new Set(workflow.nodes.map((node) => node.name));
  const targets = new Set();
  for (const [source, outputs] of Object.entries(workflow.connections)) {
    assert.ok(nodeNames.has(source), `Unknown source node "${source}".`);
    for (const output of outputs.main ?? []) {
      for (const connection of output) {
        assert.ok(
          nodeNames.has(connection.node),
          `Unknown target node "${connection.node}".`,
        );
        targets.add(connection.node);
      }
    }
  }
  for (const node of workflow.nodes) {
    if (node.type === 'n8n-nodes-base.code') {
      assert.doesNotThrow(() => new Function('$json', '$', node.parameters.jsCode));
    }
    if (node.type !== 'n8n-nodes-base.webhook') {
      assert.ok(targets.has(node.name), `Unconnected node "${node.name}".`);
    }
  }

  assert.equal(workflow.active, false);
  assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
  assert.equal(workflow.settings.saveDataErrorExecution, 'none');
  assert.ok(workflow.nodes.every((node) => !node.credentials));
});

test('question validation accepts supported input and rejects unsafe shapes', () => {
  const valid = runCode('Validate business question', {
    body: {
      question: 'Which products have low stock?',
      history: [{ role: 'user', content: 'Show my inventory.' }],
    },
  });
  const invalid = runCode('Validate business question', {
    body: {
      question: 'x'.repeat(1001),
      business_id: 'another-business',
    },
  });

  assert.equal(valid.json.valid, true);
  assert.deepEqual(valid.json.history, [
    { role: 'user', content: 'Show my inventory.' },
  ]);
  assert.equal(invalid.json.valid, false);
});

test('conditional inventory outcomes are preserved for the assistant response', () => {
  const questionLookup = () => ({
    first: () => ({
      json: {
        question: 'What inventory issues require attention?',
        history: [],
      },
    }),
  });
  const cases = [
    {
      context: contextWithAlerts(1, 0),
      marker: 'Mark inventory attention required',
      expected: 'attention_required',
    },
    {
      context: contextWithAlerts(0, 0),
      marker: 'Mark no active inventory alerts',
      expected: 'no_active_inventory_alerts',
    },
  ];

  for (const testCase of cases) {
    const summary = runCode('Summarize inventory attention', testCase.context);
    assert.equal(summary.json.inventoryAttention.required, testCase.expected === 'attention_required');
    const marked = runCode(testCase.marker, summary.json);
    const request = runCode('Prepare assistant request', marked.json, questionLookup);
    assert.equal(request.json.inventoryDecision, testCase.expected);
    assert.equal(request.json.question, 'What inventory issues require attention?');
  }
});
