import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';

const ALERT_TYPES = new Set(['LOW_STOCK', 'OUT_OF_STOCK']);
const WEBHOOK_TIMEOUT_MS = 3000;

function toMilliUnits(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

export function getStockStatus(stockQuantity, reorderLevel) {
  const stock = toMilliUnits(stockQuantity);
  if (stock === 0n) return 'OUT_OF_STOCK';
  return stock <= toMilliUnits(reorderLevel) ? 'LOW_STOCK' : 'NORMAL';
}

export function buildInventoryAlert({
  businessId,
  productId,
  productName,
  previousStock,
  currentStock,
  threshold,
  previousThreshold = threshold,
  eventId = randomUUID(),
}) {
  const previousStatus = previousStock === null
    ? 'NORMAL'
    : getStockStatus(previousStock, previousThreshold);
  const alertType = getStockStatus(currentStock, threshold);

  if (alertType === 'NORMAL' || alertType === previousStatus) return null;
  if (!ALERT_TYPES.has(alertType)) return null;

  return {
    event_id: eventId,
    business_id: String(businessId),
    product_id: String(productId),
    product_name: productName,
    current_stock: String(currentStock),
    threshold: String(threshold),
    alert_type: alertType,
    triggered_at: new Date().toISOString(),
  };
}

export async function dispatchInventoryAlert(
  alert,
  {
    webhookUrl = env.inventoryAlertWebhookUrl,
    webhookToken = env.inventoryAlertWebhookToken,
    fetchImpl = globalThis.fetch,
    logger = console,
    timeoutMs = WEBHOOK_TIMEOUT_MS,
  } = {},
) {
  if (!webhookUrl || !webhookToken) {
    logger.warn(JSON.stringify({
      event: 'inventory_alert',
      status: 'not_configured',
      event_id: alert.event_id,
      alert_type: alert.alert_type,
    }));
    return 'not_configured';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  timeout.unref?.();

  try {
    const response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-inventory-webhook-token': webhookToken,
      },
      body: JSON.stringify(alert),
      signal: controller.signal,
    });

    if (!response.ok) {
      logger.error(JSON.stringify({
        event: 'inventory_alert',
        status: 'failed',
        event_id: alert.event_id,
        http_status: response.status,
      }));
      return 'failed';
    }

    logger.info(JSON.stringify({
      event: 'inventory_alert',
      status: 'delivered',
      event_id: alert.event_id,
    }));
    return 'delivered';
  } catch (error) {
    logger.error(JSON.stringify({
      event: 'inventory_alert',
      status: 'failed',
      event_id: alert.event_id,
      error_code: error.code ?? error.name ?? 'unavailable',
    }));
    return 'failed';
  } finally {
    clearTimeout(timeout);
  }
}
