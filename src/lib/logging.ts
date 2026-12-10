/**
 * Single source of the frontend's structured logger. OTel export is off
 * until OTEL_ENABLED/OTEL_EXPORTER_OTLP_ENDPOINT are set.
 */
import { configureOtel, createLogger } from '@i-dot-ai-npm/utilities-observability';

const serviceName = process.env.OTEL_SERVICE_NAME || 'core-llm-gateway-frontend';
const otelEnabled = process.env.OTEL_ENABLED === 'true';

if (!otelEnabled) {
  // The library exports whenever an endpoint and service name are set, so
  // switch every signal off explicitly unless OTEL_ENABLED opts in.
  process.env.OTEL_LOGS_EXPORTER ??= 'none';
  process.env.OTEL_TRACES_EXPORTER ??= 'none';
  process.env.OTEL_METRICS_EXPORTER ??= 'none';
}

// configureOtel patches Pino, so it must run before createLogger. Endpoint and
// deployment environment are read from OTEL_EXPORTER_OTLP_ENDPOINT/ENVIRONMENT.
configureOtel({ serviceName });

export const logger = createLogger();
