import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { reportError, setErrorReporter, initGlobalErrorLogging } from './logger';

function withGlobalErrorLogging(run: () => void): void {
  const addEventListener = vi.spyOn(window, 'addEventListener');
  try {
    initGlobalErrorLogging();
    run();
  } finally {
    for (const [type, listener, options] of addEventListener.mock.calls) {
      if (type === 'error' || type === 'unhandledrejection') {
        window.removeEventListener(type, listener, options);
      }
    }
    addEventListener.mockRestore();
  }
}

afterEach(() => {
  setErrorReporter(() => {});
});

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
  });

  it('reports a window error once and removes the listener', () => {
    const customReporter = vi.fn();
    setErrorReporter(customReporter);

    const errorEvent = new ErrorEvent('error', {
      error: new Error('Window uncaught error'),
      message: 'Uncaught Error',
    });
    withGlobalErrorLogging(() => {
      window.dispatchEvent(errorEvent);
      expect(customReporter).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ message: 'Window uncaught error' }),
        expect.objectContaining({ source: 'window.onerror' })
      );
    });

    window.dispatchEvent(new ErrorEvent('error', { message: 'Cleanup probe' }));
    expect(customReporter).toHaveBeenCalledOnce();
  });

  it('falls back to console.error when the custom reporter throws', () => {
    const consoleSpy = vi.spyOn(console, 'error');
    setErrorReporter(() => {
      throw new Error('Reporter broken');
    });

    const testError = new Error('Fallback test error');
    reportError(testError, { detail: 'fallback' });

    expect(consoleSpy).toHaveBeenCalledWith('[JobPulse]', testError, { detail: 'fallback' });
  });
});

describe('global rejection handling', () => {
  it('reports each rejection once and removes the listener', () => {
    const reporter = vi.fn();
    setErrorReporter(reporter);
    const reason = new Error('synthetic rejection');
    const rejection = new Event('unhandledrejection');
    Object.defineProperty(rejection, 'reason', { value: reason });
    const empty = new Event('unhandledrejection');
    Object.defineProperty(empty, 'reason', { value: null });

    withGlobalErrorLogging(() => {
      window.dispatchEvent(rejection);
      expect(reporter).toHaveBeenCalledExactlyOnceWith(reason, { source: 'window.onunhandledrejection' });

      window.dispatchEvent(empty);
      expect(reporter).toHaveBeenCalledTimes(2);
      expect(reporter).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ message: 'Unhandled Promise Rejection' }),
        { source: 'window.onunhandledrejection' }
      );
    });

    window.dispatchEvent(rejection);
    expect(reporter).toHaveBeenCalledTimes(2);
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
