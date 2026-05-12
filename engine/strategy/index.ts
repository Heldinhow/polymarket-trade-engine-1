import type { Strategy } from "./types.ts";
import { simulationStrategy } from "./simulation.ts";
import { lateEntry } from "./late-entry.ts";
import { btcCorrelated } from "./btc-correlated.ts";
import { contraryMove } from "./contrary-move.ts";
import { contraryTp } from "./contrary-tp.ts";
import { twoSidedTp } from "./two-sided-tp.ts";
import { ethBtcCorrelationTp } from "./eth-btc-correlation-tp.ts";

export const strategies: Record<string, Strategy> = {
  "simulation": simulationStrategy,
  "late-entry": lateEntry,
  "btc-correlated": btcCorrelated,
  "contrary-move": contraryMove,
  "contrary-tp": contraryTp,
  "two-sided-tp": twoSidedTp,
  "eth-btc-correlation-tp": ethBtcCorrelationTp,
};

export const DEFAULT_STRATEGY = "simulation";

export type { Strategy, StrategyContext } from "./types.ts";
