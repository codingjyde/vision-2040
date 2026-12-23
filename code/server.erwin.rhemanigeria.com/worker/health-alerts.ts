export interface HealthMetrics { serviceUp: boolean; fallbackCount: number; fallbackWindowMinutes: number; queueDepth: number; queuePreviousDepth: number; }
export interface Alert { kind: string; message: string; }
export function evaluateHealthAlerts(m: HealthMetrics): Alert[] {
  const alerts: Alert[] = [];
  if (!m.serviceUp) alerts.push({ kind: 'service_down', message: 'Service health check failed' });
  if (m.fallbackCount >= 3) alerts.push({ kind: 'repeated_fallback', message: `Repeated model fallback (${m.fallbackCount} in ${m.fallbackWindowMinutes} minutes)` });
  if (m.queueDepth > m.queuePreviousDepth + 10) alerts.push({ kind: 'queue_growth', message: `Worker queue growth: ${m.queuePreviousDepth} -> ${m.queueDepth}` });
  return alerts;
}
export async function sendOperatorAlerts(m: HealthMetrics, operatorId: string | undefined, send: (operatorId: string, alert: Alert) => Promise<void>): Promise<Alert[]> {
  if (!operatorId) return []; // Operator-only: no designated operator, no alerts.
  const alerts = evaluateHealthAlerts(m);
  for (const a of alerts) await send(operatorId, a);
  return alerts;
}
