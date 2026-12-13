import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportError, setErrorReporter, initGlobalErrorLogging } from './logger';

describe('logger', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('routes errors to custom reporter when registered', () => {
    const customReporter = vi.fn();
    setErrorReporter(customReporter);

    const testError = new Error('Test failure');
    reportError(testError, { section: 'auth' });

    expect(customReporter).toHaveBeenCalledTimes(1);
    expect(customReporter).toHaveBeenCalledWith(testError, { section: 'auth' });

    // Clean up
    setErrorReporter(() => {});
  });

  it('captures window error and unhandled rejection events', () => {
    const customReporter = vi.fn();
    setErrorReporter(customReporter);

    initGlobalErrorLogging();

    const errorEvent = new ErrorEvent('error', {
      error: new Error('Window uncaught error'),
      message: 'Uncaught Error',
    });
    window.dispatchEvent(errorEvent);

    expect(customReporter).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Window uncaught error' }),
      expect.objectContaining({ source: 'window.onerror' })
    );

    // Clean up
    setErrorReporter(() => {});
  });

  it('falls back to console.error when no custom reporter is registered', () => {
    // Reset customReporter by passing a no-op or testing null state
    const consoleSpy = vi.spyOn(console, 'error');
    // Force custom reporter to throw or be unassigned
    setErrorReporter(() => {
      throw new Error('Reporter broken');
    });

    const testError = new Error('Fallback test error');
    reportError(testError, { detail: 'fallback' });

    expect(consoleSpy).toHaveBeenCalledWith('[JobPulse]', testError, { detail: 'fallback' });
  });
});

describe('global rejection handling', () => {
  it('reports the reason and a fallback for nullish reasons once each', async () => {
    vi.resetModules();
    // Isolate listeners registered by the earlier window error test.
    const logger = await import('./logger');
    const add = vi.spyOn(window, 'addEventListener');
    const reporter = vi.fn();
    logger.setErrorReporter(reporter);
    logger.initGlobalErrorLogging();
    const listeners = add.mock.calls.filter(([type]) => type === 'error' || type === 'unhandledrejection');
    try {
      const reason = new Error('synthetic rejection');
      const rejection = new Event('unhandledrejection');
      Object.defineProperty(rejection, 'reason', { value: reason });
      window.dispatchEvent(rejection);
      const empty = new Event('unhandledrejection');
      Object.defineProperty(empty, 'reason', { value: null });
      window.dispatchEvent(empty);
      expect(reporter).toHaveBeenCalledTimes(2);
      expect(reporter).toHaveBeenNthCalledWith(1, reason, { source: 'window.onunhandledrejection' });
      expect(reporter).toHaveBeenNthCalledWith(2, expect.objectContaining({ message: 'Unhandled Promise Rejection' }), { source: 'window.onunhandledrejection' });
    } finally {
      for (const [type, listener, options] of listeners) window.removeEventListener(type, listener, options);
      add.mockRestore();
      setErrorReporter(() => {});
    }
  });
});

describe('production logger', () => {
  it('uses a generic fallback for missing and throwing reporters and stays quiet on success', async () => {
    vi.stubEnv('PROD', true);
    vi.resetModules();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const logger = await import('./logger');
      const privateError = new Error('synthetic private data');
      logger.reportError(privateError, { email: 'private@example.test' });
      expect(consoleSpy).toHaveBeenCalledExactlyOnceWith('[JobPulse] Application error');
      consoleSpy.mockClear();
      logger.setErrorReporter(() => { throw new Error('broken'); });
      logger.reportError(privateError, { email: 'private@example.test' });
      expect(consoleSpy).toHaveBeenCalledExactlyOnceWith('[JobPulse] Application error');
      consoleSpy.mockClear();
      const reporter = vi.fn();
      logger.setErrorReporter(reporter);
      logger.reportError(privateError);
      expect(reporter).toHaveBeenCalledOnce();
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
