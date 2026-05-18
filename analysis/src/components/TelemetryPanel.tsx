import { useMemo } from "react";
import type { ParsedRun } from "../types";
import type { LogEntry } from "../parse";

type TelemetrySignal = {
  baseAsset: string;
  targetAsset: string;
  side: "UP" | "DOWN";
  basePrice: number;
  targetPrice: number;
  difference: number;
};

type TelemetrySync = {
  syncRate: number;
  concordant: number;
  divergent: number;
};

type TelemetryPosition = {
  side: "UP" | "DOWN";
  shares: number;
  entryPrice: number;
};

type TelemetryData = {
  signal?: TelemetrySignal | null;
  sync?: TelemetrySync | null;
  position?: TelemetryPosition | null;
};

function extractTelemetry(entries: LogEntry[]): TelemetryData {
  const result: TelemetryData = {};
  
  for (const entry of entries) {
    if (entry.type === "telemetry") {
      if (entry.signal) result.signal = entry.signal;
      if (entry.sync) result.sync = entry.sync;
      if (entry.position !== undefined) result.position = entry.position;
    }
  }
  
  return result;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

function formatPrice(value: number): string {
  return value.toFixed(4);
}

type Props = {
  run: ParsedRun | null;
};

export function TelemetryPanel({ run }: Props) {
  const telemetry = useMemo(
    () => (run ? extractTelemetry(run.raw) : null),
    [run],
  );

  if (!run) return null;

  const isEthBtcStrategy = run.strategy === "eth-btc-correlation-tp";

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-toolbar-left">
          <span className="card-title">TELEMETRY</span>
          {isEthBtcStrategy && (
            <span className="badge badge-eth-btc">ETH-BTC Correlation</span>
          )}
        </div>
      </div>
      <div className="card-body">
        {telemetry ? (
          <div className="telemetry-grid">
            {/* Signal */}
            <div className="telemetry-section">
              <h3 className="telemetry-section-title">Signal</h3>
              {telemetry.signal ? (
                <table className="telemetry-table">
                  <tbody>
                    <tr>
                      <td className="telemetry-label">Direction</td>
                      <td className={`telemetry-value ${telemetry.signal.side === "UP" ? "up" : "down"}`}>
                        {telemetry.signal.side}
                      </td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">{telemetry.signal.baseAsset} Price</td>
                      <td className="telemetry-value">{formatPrice(telemetry.signal.basePrice)}</td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">{telemetry.signal.targetAsset} Price</td>
                      <td className="telemetry-value">{formatPrice(telemetry.signal.targetPrice)}</td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">Divergence</td>
                      <td className="telemetry-value">
                        {telemetry.signal.difference >= 0 ? "+" : ""}
                        {formatPrice(telemetry.signal.difference)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <p className="telemetry-empty">No signal recorded</p>
              )}
            </div>

            {/* Sync */}
            <div className="telemetry-section">
              <h3 className="telemetry-section-title">ETH-BTC Sync</h3>
              {telemetry.sync ? (
                <table className="telemetry-table">
                  <tbody>
                    <tr>
                      <td className="telemetry-label">Sync Rate</td>
                      <td className={`telemetry-value ${telemetry.sync.syncRate >= 0.8 ? "up" : "neutral"}`}>
                        {formatPct(telemetry.sync.syncRate)}
                      </td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">Concordant</td>
                      <td className="telemetry-value up">{telemetry.sync.concordant}</td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">Divergent</td>
                      <td className="telemetry-value down">{telemetry.sync.divergent}</td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <p className="telemetry-empty">No sync data</p>
              )}
            </div>

            {/* Position */}
            <div className="telemetry-section">
              <h3 className="telemetry-section-title">Position</h3>
              {telemetry.position ? (
                <table className="telemetry-table">
                  <tbody>
                    <tr>
                      <td className="telemetry-label">Side</td>
                      <td className={`telemetry-value ${telemetry.position.side === "UP" ? "up" : "down"}`}>
                        {telemetry.position.side}
                      </td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">Shares</td>
                      <td className="telemetry-value">{telemetry.position.shares}</td>
                    </tr>
                    <tr>
                      <td className="telemetry-label">Entry Price</td>
                      <td className="telemetry-value">{formatPrice(telemetry.position.entryPrice)}</td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <p className="telemetry-empty">No position</p>
              )}
            </div>
          </div>
        ) : (
          <p className="telemetry-empty">No telemetry data available</p>
        )}
      </div>
    </div>
  );
}
