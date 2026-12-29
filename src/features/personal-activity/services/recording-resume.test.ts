import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MediaActivityRecorder } from '@/features/file-viewer/services/media-activity';
import { queryActivity } from './activity.api';
import { controlActivity, loadActivitySummary } from './activity-store';

const request = vi.hoisted(() => vi.fn());
const owner = vi.hoisted(() => ({ id: 10 }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'fixture', getUserInfo: () => ({ id: owner.id }) } }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));

beforeEach(() => {
  owner.id++;
  vi.stubGlobal('localStorage', {});
  vi.stubGlobal('window', new EventTarget());
  vi.useFakeTimers({ toFake: ['performance', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  request.mockReset();
});

it.each(['settings', 'page', 'background'])('picks up remote resume via %s without capturing paused playback', async via => {
  const target = { libraryId: 71, workId: 10, itemId: 11, kind: 'audio' as const };
  const player = Object.assign(new EventTarget(), {
    currentTime: 0, playbackRate: 1, paused: false, ended: false, seeking: false, duration: 3600,
  });
  const recorder = new MediaActivityRecorder();
  let generation = 1;
  let enabled = true;
  const checkpoints: { generation: number; coverage: number[][] }[] = [];
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const advance = async (n: number) => {
    player.currentTime += n;
    vi.advanceTimersByTime(n * 1000);
    player.dispatchEvent(new Event('timeupdate'));
    await settle();
  };
  request.mockImplementation(async (path, { body }) => {
    const event = JSON.parse(body);
    if (path.endsWith('/control')) { enabled = false; generation++; }
    if (path.endsWith('/event')) {
      checkpoints.push(event);
      return { data: { summary: { workId: 10 } } };
    }
    return { data: { enabled, generation, summaries: (event.workIds ?? []).map((workId: number) =>
      ({ workId, version: 'v' + workId, clearVersion: 0 })) } };
  });
  try {
    recorder.bind(player as unknown as HTMLMediaElement, target);
    player.dispatchEvent(new Event('playing'));
    await settle();
    await advance(16);
    await controlActivity(71, 'pause');
    // A reply that started before the local pause cannot restart recording.
    request.mockResolvedValueOnce({ data: { enabled: true, generation: 1, summaries: [] } });
    await queryActivity(71, []);
    await advance(16);
    await advance(16);
    expect(checkpoints).toHaveLength(1);
    enabled = true;
    generation++;
    if (via === 'page') await loadActivitySummary(71, 10);
    else if (via === 'settings') await queryActivity(71, []);
    else await advance(31);
    await settle();
    const confirmedAt = player.currentTime;
    await advance(16);
    expect(checkpoints).toHaveLength(2);
    expect(checkpoints[1]).toMatchObject({ generation: 3, coverage: [[confirmedAt, confirmedAt + 16]] });
  } finally { recorder.release(); }
});
