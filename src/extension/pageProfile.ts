interface SampleBuffer {
  frames: { resourceId?: number; line?: number; column?: number }[];
  stacks: { parentId?: number; frameId: number }[];
  samples: { timestamp: number; stackId?: number }[];
}

interface Session {
  id: string;
  startTime: number;
  stop(): Promise<SampleBuffer>;
}

/** Runs in the isolated world. Never pass resource URLs or function names to the extension. */
export async function pageProfile(id: string, action: 'start' | 'stop' | 'discard') {
  const world = globalThis as typeof globalThis & {
    Profiler?: new (options: { sampleInterval: number; maxBufferSize: number }) => { stop(): Promise<SampleBuffer> };
    arkrideProfile?: Session;
  };
  if (action === 'start') {
    if (!world.Profiler) return { error: 'This browser does not expose CPU profiling on this page. JS Self-Profiling requires a secure context and Document-Policy: js-profiling.' };
    if (world.arkrideProfile) return { error: 'A CPU profile is already running in this document.' };
    const startTime = Math.round(performance.now() * 1000);
    try {
      const profiler = new world.Profiler({ sampleInterval: 10, maxBufferSize: 10000 });
      const discard = () => void stop().catch(() => {});
      function stop() {
        removeEventListener('pagehide', discard);
        delete world.arkrideProfile;
        return profiler.stop();
      }
      world.arkrideProfile = { id, startTime, stop };
      addEventListener('pagehide', discard, { once: true });
      return { started: true };
    } catch {
      return { error: 'JS Self-Profiling is unavailable. The page must opt in with the Document-Policy: js-profiling response header.' };
    }
  }
  const session = world.arkrideProfile;
  if (session?.id !== id) return { error: 'The profiled document changed. Start another CPU profile.' };
  const endTime = Math.round(performance.now() * 1000);
  const buffer = await session.stop();
  if (action === 'discard') return { discarded: true };
  const node = (id: number, functionName: string, scriptId = '0', lineNumber = -1, columnNumber = -1) => ({
    id,
    callFrame: { functionName, scriptId, lineNumber, columnNumber, url: '' },
    hitCount: 0,
    children: [] as number[],
  });
  // CPU profiles use one-based node IDs. Each browser stack, not each frame, represents a distinct caller chain.
  const root = node(1, '(root)');
  const nodes = [root, node(2, '(idle)')];
  root.children.push(2);
  for (const { frameId } of buffer.stacks) {
    const { resourceId, line, column } = buffer.frames[frameId]!;
    nodes.push(node(nodes.length + 1, '', String((resourceId ?? -1) + 1), (line ?? 0) - 1, (column ?? 0) - 1));
  }
  for (const [index, { parentId }] of buffer.stacks.entries()) {
    const parent = parentId === undefined ? root : nodes[parentId + 2]!;
    parent.children.push(index + 3);
  }
  let previous = session.startTime;
  const samples: number[] = [];
  const timeDeltas: number[] = [];
  for (const { timestamp, stackId } of buffer.samples) {
    const sample = stackId === undefined ? 2 : stackId + 3;
    nodes[sample - 1]!.hitCount++;
    samples.push(sample);
    const time = Math.max(previous, Math.round(timestamp * 1000));
    timeDeltas.push(time - previous);
    previous = time;
  }
  return { profile: { nodes, startTime: session.startTime, endTime: Math.max(previous, endTime), samples, timeDeltas } };
}
