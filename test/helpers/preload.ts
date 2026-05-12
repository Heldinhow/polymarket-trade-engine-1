import { mock } from "bun:test";

class MockLog {
  write() {}
  flush() {}
  setDashboardProvider() {}
  refreshDashboard() {}
}
mock.module("../../engine/log", () => ({
  log: new MockLog(),
}));

mock.module("../../engine/logger", () => ({
  Logger: class {
    setSnapshotProvider() {}
    setMarketResultProvider() {}
    setTickerProvider() {}

    startSlot() {}
    endSlot() {}
    destroy() {}
    log() {}
    snapshot() {}
  },
}));
