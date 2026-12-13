import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const model = vi.hoisted(() => ({
  pipeline: vi.fn(),
  env: {
    allowLocalModels: false,
    allowRemoteModels: true,
    localModelPath: '',
    useWasmCache: true,
    backends: { onnx: { wasm: {} as { numThreads?: number; proxy?: boolean } } },
  },
}));
vi.mock('@huggingface/transformers', () => model);

async function startWorker() {
  const postMessage = vi.fn();
  const worker: { postMessage: typeof postMessage; onmessage?: (event: MessageEvent<string>) => Promise<void> } = { postMessage };
  vi.stubGlobal('self', worker);
  await import('./profile-embedding.worker');
  return {
    postMessage,
    send: (text: string) => worker.onmessage!(new MessageEvent('message', { data: text })),
  };
}

function buildVector(at: number) {
  return Float32Array.from({ length: 384 }, (_, index) => Number(index === at));
}

describe('profile embedding worker protocol', () => {
  beforeEach(() => {
    vi.resetModules();
    model.pipeline.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uses the bundled browser model, pools overlapping windows and reuses the loaded model', async () => {
    const tokens = Array.from({ length: 520 }, (_, i) => i);
    const encode = vi.fn().mockReturnValue(tokens);
    const decode = vi.fn().mockReturnValueOnce('first window').mockReturnValueOnce('second window')
      .mockReturnValueOnce('first window').mockReturnValueOnce('second window');
    const extract = Object.assign(
      vi.fn()
        .mockResolvedValueOnce({ data: buildVector(0) }).mockResolvedValueOnce({ data: buildVector(1) })
        .mockResolvedValueOnce({ data: buildVector(0) }).mockResolvedValueOnce({ data: buildVector(1) }),
      { tokenizer: { encode, decode } }
    );
    model.pipeline.mockResolvedValueOnce(extract);
    const worker = await startWorker();

    await worker.send('Synthetic profile summary');
    await worker.send('Another example summary');
    expect(model.env.allowLocalModels).toBe(true);
    expect(model.env.allowRemoteModels).toBe(false);
    expect(model.env.localModelPath).toBe('/models/');
    expect(model.pipeline).toHaveBeenCalledExactlyOnceWith(
      'feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8', device: 'wasm' }
    );
    expect(encode.mock.calls).toEqual([
      ['Synthetic profile summary', { add_special_tokens: false }],
      ['Another example summary', { add_special_tokens: false }],
    ]);
    expect(decode.mock.calls.slice(0, 2)).toEqual([
      [tokens.slice(0, 480), { skip_special_tokens: true }],
      [tokens.slice(448), { skip_special_tokens: true }],
    ]);
    expect(extract.mock.calls.slice(0, 2)).toEqual([
      ['first window', { pooling: 'mean', normalize: true }],
      ['second window', { pooling: 'mean', normalize: true }],
    ]);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    const first = worker.postMessage.mock.calls[0][0];
    expect(first).toHaveLength(384);
    expect(first[0]).toBeCloseTo(Math.SQRT1_2);
    expect(first[1]).toBeCloseTo(Math.SQRT1_2);
    expect(first.slice(2)).toEqual(Array(382).fill(0));
    expect(worker.postMessage.mock.calls[1][0]).toEqual(first);
  });

  it('returns a null result for a failed inference and serves the next request', async () => {
    const extract = Object.assign(
      vi.fn()
        .mockRejectedValueOnce(new Error('Example inference failure'))
        .mockResolvedValueOnce({ data: buildVector(7) }),
      { tokenizer: { encode: vi.fn().mockReturnValue([7]), decode: vi.fn().mockReturnValue('example') } }
    );
    model.pipeline.mockResolvedValueOnce(extract);
    const worker = await startWorker();

    await worker.send('First example');
    await worker.send('Second example');

    expect(worker.postMessage.mock.calls).toEqual([[null], [Array.from(buildVector(7))]]);
    expect(model.pipeline).toHaveBeenCalledTimes(1);
  });
});
