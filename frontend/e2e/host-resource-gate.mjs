/** Host-memory hysteresis shared by the isolated agent fixture test driver. */
export function createHostResourceGate({ readFreeMiB, publish, pauseBelowMiB = 1792, resumeAboveMiB = 2304, intervalMs = 5000 }) {
  let state = 'CRITICAL';
  let forcedCritical = false;
  let timer;

  function refresh() {
    try {
      const freeMiB = Number(readFreeMiB());
      if (!Number.isFinite(freeMiB)) throw new Error('Host memory reading is invalid.');
      if (freeMiB < pauseBelowMiB) state = 'CRITICAL';
      else if (freeMiB >= resumeAboveMiB) state = 'NORMAL';
    } catch {
      state = 'CRITICAL';
    }
    const effective = forcedCritical ? 'CRITICAL' : state;
    try { publish(effective); } catch { /* Expiring Redis status makes the worker fail closed. */ }
    return effective;
  }

  return {
    refresh,
    forceCritical() { forcedCritical = true; return refresh(); },
    releaseCritical() { forcedCritical = false; return refresh(); },
    start() { refresh(); timer = setInterval(refresh, intervalMs); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); timer = undefined; }
  };
}
