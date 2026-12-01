/** @file Builds the canonical health response from the worker lifecycle state. */

export const healthData = (workersRunning: boolean) => ({
  protocolVersion: 1,
  workersRunning,
  testMode: false
});
