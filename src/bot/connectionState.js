export function createConnectionState() {
  let current = null;
  let ready = false;
  return {
    attach(sock) { current = sock; ready = false; },
    open(sock) { if (sock === current) ready = true; },
    close(sock) { if (sock === current) ready = false; },
    isReady() { return ready; }
  };
}

export function createReadinessCheck(state, checkData) {
  return async () => {
    if (!state.isReady()) return false;
    await checkData();
    return state.isReady();
  };
}
