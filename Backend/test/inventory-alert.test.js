import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  buildInventoryAlert,
  dispatchInventoryAlert,
  getStockStatus,
} from '../src/services/inventory-alert.service.js';

const alertPayload = {
  event_id: 'stock-movement-123',
  business_id: '32',
  product_id: '456',
  product_name: 'Sample product',
  current_stock: '2.000',
  threshold: '5.000',
  alert_type: 'LOW_STOCK',
  triggered_at: '2026-12-05T10:00:00.000Z',
};

async function loadWorkflow() {
  return JSON.parse(
    await readFile(
      new URL('../n8n/workflows/inventory-alerts.json', import.meta.url),
      'utf8',
    ),
  );
}

function runCodeNode(workflow, nodeName, input, staticData = {}) {
  const node = workflow.nodes.find((candidate) => candidate.name === nodeName);
  assert.ok(node, `Expected workflow node "${nodeName}" to exist.`);
  const itemJson = Object.hasOwn(input, 'json') ? input.json : input;
  const execute = new Function(
    '$json',
    '$getWorkflowStaticData',
    node.parameters.jsCode,
  );
  return execute(itemJson, () => staticData);
}

function createLogger() {
  const entries = [];
  return {
    entries,
    info: (message) => entries.push(JSON.parse(message)),
    warn: (message) => entries.push(JSON.parse(message)),
    error: (message) => entries.push(JSON.parse(message)),
  };
}

test('stock status uses zero first and the existing inclusive reorder threshold', () => {
  assert.equal(getStockStatus('0', '5'), 'OUT_OF_STOCK');
  assert.equal(getStockStatus('5.000', '5'), 'LOW_STOCK');
  assert.equal(getStockStatus('5.001', '5'), 'NORMAL');
});

test('only status transitions into an alert create notifications', () => {
  const normalStock = buildInventoryAlert({
    businessId: '32',
    productId: '456',
    productName: 'Sample product',
    previousStock: '8',
    currentStock: '7',
    threshold: '5',
  });
  const unchangedLowStock = buildInventoryAlert({
    businessId: '32',
    productId: '456',
    productName: 'Sample product',
    previousStock: '4',
    currentStock: '3',
    threshold: '5',
  });
  const lowStock = buildInventoryAlert({
    businessId: '32',
    productId: '456',
    productName: 'Sample product',
    previousStock: '6',
    currentStock: '5',
    threshold: '5',
    eventId: 'stock-movement-123',
  });
  const outOfStock = buildInventoryAlert({
    businessId: '32',
    productId: '456',
    productName: 'Sample product',
    previousStock: '1',
    currentStock: '0',
    threshold: '5',
    eventId: 'stock-movement-124',
  });
  const thresholdChanged = buildInventoryAlert({
    businessId: '32',
    productId: '456',
    productName: 'Sample product',
    previousStock: '8',
    previousThreshold: '5',
    currentStock: '8',
    threshold: '10',
    eventId: 'threshold-change-1',
  });
  const newOutOfStockProduct = buildInventoryAlert({
    businessId: '32',
    productId: '789',
    productName: 'New product',
    previousStock: null,
    currentStock: '0',
    threshold: '5',
    eventId: 'product-789-initial',
  });

  assert.equal(normalStock, null);
  assert.equal(unchangedLowStock, null);
  assert.equal(thresholdChanged.alert_type, 'LOW_STOCK');
  assert.equal(newOutOfStockProduct.alert_type, 'OUT_OF_STOCK');
  assert.deepEqual(
    {
      event_id: lowStock.event_id,
      business_id: lowStock.business_id,
      product_id: lowStock.product_id,
      product_name: lowStock.product_name,
      current_stock: lowStock.current_stock,
      threshold: lowStock.threshold,
      alert_type: lowStock.alert_type,
    },
    {
      event_id: 'stock-movement-123',
      business_id: '32',
      product_id: '456',
      product_name: 'Sample product',
      current_stock: '5',
      threshold: '5',
      alert_type: 'LOW_STOCK',
    },
  );
  assert.equal(outOfStock.alert_type, 'OUT_OF_STOCK');
});

test('webhook dispatch authenticates and records a successful response', async () => {
  const logger = createLogger();
  let request;
  const status = await dispatchInventoryAlert(alertPayload, {
    webhookUrl: 'https://n8n.example.test/webhook/inventory-alerts',
    webhookToken: 'test-secret',
    logger,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200 };
    },
  });

  assert.equal(status, 'delivered');
  assert.equal(request.options.headers['x-inventory-webhook-token'], 'test-secret');
  assert.equal(JSON.parse(request.options.body).event_id, alertPayload.event_id);
  assert.equal(logger.entries[0].status, 'delivered');
});

test('webhook dispatch fails safely when unavailable or rejected', async () => {
  const unavailableLogger = createLogger();
  const unavailable = await dispatchInventoryAlert(alertPayload, {
    webhookUrl: 'http://localhost:5678/webhook/inventory-alerts',
    webhookToken: 'test-secret',
    logger: unavailableLogger,
    fetchImpl: async () => { throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' }); },
  });
  const rejectedLogger = createLogger();
  const rejected = await dispatchInventoryAlert(alertPayload, {
    webhookUrl: 'https://n8n.example.test/webhook/inventory-alerts',
    webhookToken: 'test-secret',
    logger: rejectedLogger,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });

  assert.equal(unavailable, 'failed');
  assert.equal(unavailableLogger.entries[0].error_code, 'ECONNREFUSED');
  assert.equal(rejected, 'failed');
  assert.equal(rejectedLogger.entries[0].http_status, 503);
});

test('webhook dispatch reports when the endpoint is not configured', async () => {
  const logger = createLogger();
  const status = await dispatchInventoryAlert(alertPayload, {
    webhookUrl: '',
    webhookToken: '',
    logger,
  });

  assert.equal(status, 'not_configured');
  assert.equal(logger.entries[0].status, 'not_configured');
});

test('n8n workflow rejects malformed alert payloads and deduplicates event IDs', async () => {
  const workflow = await loadWorkflow();
  const staticData = {};
  const valid = runCodeNode(
    workflow,
    'Validate alert payload',
    { body: alertPayload },
    staticData,
  );
  const invalid = runCodeNode(
    workflow,
    'Validate alert payload',
    { body: { ...alertPayload, alert_type: 'LOW_STOCK', current_stock: '0' } },
    staticData,
  );
  const firstDelivery = runCodeNode(
    workflow,
    'Deduplicate event',
    valid,
    staticData,
  );
  const repeatedDelivery = runCodeNode(
    workflow,
    'Deduplicate event',
    valid,
    staticData,
  );

  assert.equal(valid.json.valid, true);
  assert.equal(invalid.json.valid, false);
  assert.equal(invalid.json.error, 'invalid_payload');
  assert.equal(firstDelivery.json.duplicate, false);
  assert.equal(repeatedDelivery.json.duplicate, true);
});

test('n8n workflow validates out-of-stock events and rejects malformed IDs', async () => {
  const workflow = await loadWorkflow();
  const valid = runCodeNode(
    workflow,
    'Validate alert payload',
    {
      body: {
        ...alertPayload,
        current_stock: '0.000',
        alert_type: 'OUT_OF_STOCK',
      },
    },
  );
  const invalid = runCodeNode(
    workflow,
    'Validate alert payload',
    { body: { ...alertPayload, product_id: '1; DROP' } },
  );

  assert.equal(valid.json.valid, true);
  assert.equal(invalid.json.valid, false);
  assert.ok(invalid.json.details.includes('invalid_product_id'));
});
