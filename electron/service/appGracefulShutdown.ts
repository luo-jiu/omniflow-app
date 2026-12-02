interface AppBeforeQuitEvent {
  preventDefault: () => void;
}

interface AppGracefulShutdownOptions {
  canQuit?: () => Promise<boolean>;
  cleanup: () => Promise<void>;
  onError: (error: unknown) => void;
  quit: () => void;
}

export function createAppGracefulShutdown(
  options: AppGracefulShutdownOptions,
) {
  let cleanupComplete = false;
  let cleanupPromise: Promise<void> | null = null;

  function handleBeforeQuit(event: AppBeforeQuitEvent): void {
    if (cleanupComplete) return;
    event.preventDefault();
    if (cleanupPromise) return;

    cleanupPromise = Promise.resolve().then(async () => {
      if (options.canQuit) {
        let ready = false;
        try { ready = await options.canQuit(); } catch (error) { options.onError(error); }
        if (!ready) { cleanupPromise = null; return; }
      }
      try {
        await options.cleanup();
      } catch (error) {
        try { options.onError(error); } catch { /* the final quit still runs */ }
      } finally {
        cleanupComplete = true;
        options.quit();
      }
    });
  }

  async function waitForCleanup(): Promise<void> {
    await cleanupPromise;
  }

  return {
    handleBeforeQuit,
    waitForCleanup,
  };
}
