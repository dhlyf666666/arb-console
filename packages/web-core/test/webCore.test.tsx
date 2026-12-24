import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countDeduplicatedOpenPositions,
  createTelemetryStore,
  groupStrategyRecords,
  hedgeTotals,
  I18nProvider,
  isHeartbeatOnlyTelemetryFrame,
  mergeLiveStateIntoRecordsSnapshot,
  reconcileLivePositions,
  StrategyExecutionOverview,
  useScopedConsoleWebSocket,
  WS_SERVER_HEARTBEAT_INTERVAL_MS,
  WS_STALE_WATCHDOG_TIMEOUT_MS,
  type SharedTelemetryStateView,
} from '../src/index';

const WEB_CORE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(WEB_CORE_ROOT, '../..');

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('@arb/web-core Authoritative Envelope Watermark & Single-Slot Coalescing Store', () => {
  it('accepts scoped partial risk frame without books[] via snapshot_seq even when exchange_ledger.last_synced_at_ms is older', () => {
    const telemetry = createTelemetryStore<SharedTelemetryStateView>();

    // 用户先停留在盘口页：books 时间戳较新 (T=200_000)
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'epoch-prod-a',
      snapshot_seq: 100,
      generated_at_ms: 200_000,
      stats: { execution_mode: 'live', market_updates_total: 50_000 },
      risk: { circuit_breaker_active: false },
      books: [
        {
          exchange: 'binance',
          symbol: 'BTC/USDT',
          instrument: 'perp',
          best_bid: '95000',
          best_ask: '95001',
          timestamp_ms: 200_000,
        },
      ],
    });

    // 切页至风控页后收到裁剪增量帧：不含 books，且携带较旧的账本同步时间 (T=120_000 < 200_000)，但 snapshot_seq 递增为 101
    telemetry.useStore.getState().applyMergedFrame({
      _partial: true,
      _view: 'risk',
      boot_epoch_id: 'epoch-prod-a',
      snapshot_seq: 101,
      risk: {
        circuit_breaker_active: true,
        circuit_breaker_reason: 'Max daily drawdown breached',
      },
      exchange_ledger: {
        last_synced_at_ms: 120_000,
      },
    });

    const snap = telemetry.useStore.getState().snapshot;
    expect(snap?.snapshot_seq).toBe(101);
    expect(snap?.risk?.circuit_breaker_active).toBe(true);
    expect(snap?.risk?.circuit_breaker_reason).toBe('Max daily drawdown breached');
    // 既有盘口切片仍保留
    expect(snap?.books).toHaveLength(1);

    // 同纪元内严格乱序旧序号帧 (snapshot_seq: 99 < 101) 必须被单调门禁拦截
    telemetry.useStore.getState().applyMergedFrame({
      _partial: true,
      boot_epoch_id: 'epoch-prod-a',
      snapshot_seq: 99,
      risk: { circuit_breaker_active: false },
    });
    expect(telemetry.useStore.getState().snapshot?.risk?.circuit_breaker_active).toBe(true);
  });

  it('immediately resets old watermark and fires onBootEpochReset when backend restarts with a new boot_epoch_id', () => {
    const telemetry = createTelemetryStore<SharedTelemetryStateView>();
    const epochResets: string[] = [];
    telemetry.onBootEpochReset((nextEpoch) => epochResets.push(nextEpoch));

    // 重启前：高水位序号与累计行情计数
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'epoch-before-restart',
      snapshot_seq: 88_420,
      generated_at_ms: 900_000,
      stats: {
        execution_mode: 'live',
        config_version: 19,
        market_updates_total: 9_500_000,
        trades_filled: 120,
      },
    });

    // 后端进程重启：新 boot_epoch_id，snapshot_seq 从 1 重新开始，market_updates_total 归零！
    telemetry.useStore.getState().applyMergedFrame({
      _partial: true,
      boot_epoch_id: 'epoch-after-restart',
      snapshot_seq: 1,
      generated_at_ms: 905_000,
      stats: {
        execution_mode: 'live',
        config_version: 1,
        market_updates_total: 0,
        trades_filled: 0,
      },
    });

    const snap = telemetry.useStore.getState().snapshot;
    expect(snap?.boot_epoch_id).toBe('epoch-after-restart');
    expect(snap?.snapshot_seq).toBe(1);
    expect(snap?.stats?.market_updates_total).toBe(0);
    expect(snap?.stats?.trades_filled).toBe(0);
    expect(epochResets).toEqual(['epoch-after-restart']);

    // 重启后的后续帧 (snapshot_seq: 2) 继续正常递增刷新
    telemetry.useStore.getState().applyMergedFrame({
      _partial: true,
      boot_epoch_id: 'epoch-after-restart',
      snapshot_seq: 2,
      stats: { market_updates_total: 15, trades_filled: 1 },
    });
    expect(telemetry.useStore.getState().snapshot?.stats?.trades_filled).toBe(1);
  });

  it('maintains constant O(1) single-slot memory across 10,000 frames while rAF is paused and preserves zero lost fields', () => {
    vi.useFakeTimers();
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation(() => 777); // 模拟后台标签页 rAF 挂起 0 FPS（永不回调）

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

    const telemetry = createTelemetryStore<SharedTelemetryStateView>();
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'epoch-1',
      snapshot_seq: 1,
      stats: { execution_mode: 'live', trades_filled: 0 },
    });

    // 连续灌入 10,000 帧跨不同视图的局部增量切片，期间不推进任何定时器、不触发 rAF
    for (let i = 2; i <= 10_001; i++) {
      if (i === 2500) {
        telemetry.enqueueCoalescedFrame({
          _partial: true,
          boot_epoch_id: 'epoch-1',
          snapshot_seq: i,
          risk: { circuit_breaker_active: true, circuit_breaker_reason: 'Volatility spike' },
        });
      } else if (i === 6000) {
        telemetry.enqueueCoalescedFrame({
          _partial: true,
          boot_epoch_id: 'epoch-1',
          snapshot_seq: i,
          fleet: { online_workers_count: 4 },
        });
      } else if (i === 8500) {
        telemetry.enqueueCoalescedFrame({
          _partial: true,
          boot_epoch_id: 'epoch-1',
          snapshot_seq: i,
          treasury: { total_protected_nav_usd: '88123.45' },
        });
      } else {
        telemetry.enqueueCoalescedFrame({
          _partial: true,
          boot_epoch_id: 'epoch-1',
          snapshot_seq: i,
          stats: { market_updates_total: i * 10, trades_filled: i },
        });
      }

      // 任意时刻内存缓冲槽位数恒为 1，绝不随帧数线性堆积
      if (i % 1000 === 0) {
        expect(telemetry.getCoalescerDiagnostics().pendingSlotCount).toBe(1);
      }
    }

    // 后台隐藏态不排队调用 requestAnimationFrame
    expect(rafSpy).not.toHaveBeenCalled();
    expect(telemetry.getCoalescerDiagnostics()).toEqual({
      pendingSlotCount: 1,
      coalescedFramesInSlot: 10_000,
    });

    // 标签页切回前台：visibilitychange 瞬间执行 O(1) 单次原子交换提交！
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(telemetry.getCoalescerDiagnostics()).toEqual({
      pendingSlotCount: 0,
      coalescedFramesInSlot: 0,
    });

    const committed = telemetry.useStore.getState().snapshot;
    expect(committed?.snapshot_seq).toBe(10_001);
    expect(committed?.stats?.execution_mode).toBe('live');
    expect(committed?.stats?.trades_filled).toBe(10_001);
    expect(committed?.risk?.circuit_breaker_active).toBe(true);
    expect(committed?.risk?.circuit_breaker_reason).toBe('Volatility spike');
    expect(committed?.fleet?.online_workers_count).toBe(4);
    expect(committed?.treasury?.total_protected_nav_usd).toBe('88123.45');
    expect(telemetry.useStore.getState().wsSeq).toBe(10_000);
  });

  it('preserves hydrated slices on keepalive heartbeat frames while still detecting boot_epoch_id restarts', () => {
    const telemetry = createTelemetryStore<SharedTelemetryStateView>();
    const epochResets: string[] = [];
    telemetry.onBootEpochReset((ep) => epochResets.push(ep));

    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'ep-1',
      snapshot_seq: 10,
      stats: { execution_mode: 'live', trades_filled: 7 },
    });

    // 同纪元纯心跳帧：更新水位与 lastHeartbeatAtMs，但绝不清空 stats 切片，且绝不推进业务 wsSeq 或 lastWsFrameAtMs
    const wsSeqBefore = telemetry.useStore.getState().wsSeq;
    const lastWsBefore = telemetry.useStore.getState().lastWsFrameAtMs;
    telemetry.useStore.getState().applyMergedFrame({
      _heartbeat: true,
      boot_epoch_id: 'ep-1',
      snapshot_seq: 11,
      generated_at_ms: 5000,
    });
    expect(telemetry.useStore.getState().snapshot?.stats?.trades_filled).toBe(7);
    expect(telemetry.useStore.getState().snapshot?.snapshot_seq).toBe(11);
    expect(telemetry.useStore.getState().wsSeq).toBe(wsSeqBefore);
    expect(telemetry.useStore.getState().lastWsFrameAtMs).toBe(lastWsBefore);
    expect(telemetry.useStore.getState().lastHeartbeatAtMs).toBeGreaterThan(0);

    // 后端重启后的首帧心跳：触发纪元重置回调
    telemetry.useStore.getState().applyMergedFrame({
      _heartbeat: true,
      boot_epoch_id: 'ep-2',
      snapshot_seq: 1,
      generated_at_ms: 6000,
    });
    expect(epochResets).toEqual(['ep-2']);
    telemetry.dispose();
  });

  it('applies in-flight GET /api/state(seq=55) 100% after write op even when _heartbeat(seq=54) or partial WS(seq=54) arrives during flight', () => {
    const telemetry = createTelemetryStore<SharedTelemetryStateView>();
    const epochResets: string[] = [];
    telemetry.onBootEpochReset((ep) => epochResets.push(ep));

    // 初始快照 seq=53
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'ep-live',
      snapshot_seq: 53,
      generated_at_ms: 10_000,
      stats: { execution_mode: 'paper', engine_paused: false, trades_filled: 1 },
    });

    // 用户执行写操作后发起在途 GET /api/state，记录发起瞬间的业务 wsSeq 与时间戳
    const requestWsSeq = telemetry.useStore.getState().wsSeq;
    const requestStartedAtMs = Date.now() - 50;

    // 在途等待期间收到 3 秒保活纯心跳帧 (seq=54)，经单槽合并队列刷入
    telemetry.enqueueCoalescedFrame({
      _heartbeat: true,
      _partial: true,
      _view: 'adm-global',
      boot_epoch_id: 'ep-live',
      snapshot_seq: 54,
      generated_at_ms: 13_000,
    });
    telemetry.flushStagedNow();

    // 纯心跳严禁推进业务 wsSeq 与业务 lastWsFrameAtMs
    expect(telemetry.useStore.getState().wsSeq).toBe(requestWsSeq);
    expect(telemetry.useStore.getState().lastWsFrameAtMs).toBe(0);
    expect(telemetry.useStore.getState().lastHeartbeatAtMs).toBeGreaterThan(requestStartedAtMs);

    // 在途 GET /api/state 返回写操作后的最新全量快照 (seq=55)：必须 100% 全量应用，绝不静默丢弃！
    telemetry.useStore.getState().applyFullSnapshot(
      {
        boot_epoch_id: 'ep-live',
        snapshot_seq: 55,
        generated_at_ms: 13_200,
        stats: { execution_mode: 'live', engine_paused: true, trades_filled: 2 },
      },
      { requestWsSeq, requestStartedAtMs }
    );
    expect(telemetry.useStore.getState().snapshot?.snapshot_seq).toBe(55);
    expect(telemetry.useStore.getState().snapshot?.stats?.execution_mode).toBe('live');
    expect(telemetry.useStore.getState().snapshot?.stats?.engine_paused).toBe(true);

    // 进一步对抗：即便在途期间收到真实业务增量帧 (seq=56) 推进了 wsSeq，随后到达的更新全量快照 (seq=57 >= 56) 仍按权威 snapshot_seq 全量应用
    const reqSeq2 = telemetry.useStore.getState().wsSeq;
    const reqTs2 = Date.now() - 20;
    telemetry.useStore.getState().applyMergedFrame({
      _partial: true,
      boot_epoch_id: 'ep-live',
      snapshot_seq: 56,
      stats: { trades_filled: 3 },
    });
    expect(telemetry.useStore.getState().wsSeq).toBe(reqSeq2 + 1);

    telemetry.useStore.getState().applyFullSnapshot(
      {
        boot_epoch_id: 'ep-live',
        snapshot_seq: 57,
        generated_at_ms: 15_000,
        stats: { execution_mode: 'paper', engine_paused: false, trades_filled: 4 },
      },
      { requestWsSeq: reqSeq2, requestStartedAtMs: reqTs2 }
    );
    expect(telemetry.useStore.getState().snapshot?.snapshot_seq).toBe(57);
    expect(telemetry.useStore.getState().snapshot?.stats?.execution_mode).toBe('paper');
    expect(telemetry.useStore.getState().snapshot?.stats?.trades_filled).toBe(4);

    // 反之若慢速旧全量快照 (seq=55 < 57) 晚到，则仅回填缺失切片，绝不回退 seq=57 的已有新状态
    telemetry.useStore.getState().applyFullSnapshot(
      {
        boot_epoch_id: 'ep-live',
        snapshot_seq: 55,
        generated_at_ms: 13_200,
        stats: { execution_mode: 'live', engine_paused: true, trades_filled: 1 },
        strategy_labels: [{ instance_id: 'backfilled-1', name: 'Backfilled' }],
      },
      { requestWsSeq: reqSeq2, requestStartedAtMs: reqTs2 }
    );
    expect(telemetry.useStore.getState().snapshot?.snapshot_seq).toBe(57);
    expect(telemetry.useStore.getState().snapshot?.stats?.trades_filled).toBe(4);
    expect(telemetry.useStore.getState().snapshot?.strategy_labels).toHaveLength(1);

    // applyFullSnapshot 本身收到新 boot_epoch_id 全量快照时直接替换，不触发冗余 onBootEpochReset 重拉
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'ep-restarted-via-http',
      snapshot_seq: 1,
      generated_at_ms: 20_000,
      stats: { execution_mode: 'live', trades_filled: 0 },
    });
    expect(telemetry.useStore.getState().snapshot?.boot_epoch_id).toBe('ep-restarted-via-http');
    expect(epochResets).toHaveLength(0);

    telemetry.dispose();
  });

  it('never short-circuits mixed _heartbeat frames carrying risk/stats slices and cleans up listeners on dispose()', () => {
    expect(isHeartbeatOnlyTelemetryFrame(null)).toBe(false);
    expect(isHeartbeatOnlyTelemetryFrame({})).toBe(false);
    expect(
      isHeartbeatOnlyTelemetryFrame({
        _heartbeat: true,
        _partial: true,
        _view: 'adm-risk',
        boot_epoch_id: 'ep-1',
        snapshot_seq: 10,
      })
    ).toBe(true);
    expect(
      isHeartbeatOnlyTelemetryFrame({
        _heartbeat: true,
        boot_epoch_id: 'ep-1',
        snapshot_seq: 11,
        risk: { circuit_breaker_active: true },
      })
    ).toBe(false);
    expect(
      isHeartbeatOnlyTelemetryFrame({
        op: 'heartbeat',
        stats: { engine_paused: true },
      })
    ).toBe(false);

    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const telemetry = createTelemetryStore<SharedTelemetryStateView>();
    telemetry.useStore.getState().applyFullSnapshot({
      boot_epoch_id: 'ep-mix',
      snapshot_seq: 10,
      stats: { execution_mode: 'live', trades_filled: 9 },
      risk: { circuit_breaker_active: false },
    });

    // 同时携带 _heartbeat: true 与 risk 熔断告警（且未显式带 _partial: true）的混合帧绝不丢弃 risk，且保留既有 stats
    telemetry.enqueueCoalescedFrame({
      _heartbeat: true,
      boot_epoch_id: 'ep-mix',
      snapshot_seq: 11,
      risk: {
        circuit_breaker_active: true,
        circuit_breaker_reason: 'Emergency volatility trip',
      },
    } as Partial<SharedTelemetryStateView>);
    telemetry.flushStagedNow();

    const snap = telemetry.useStore.getState().snapshot;
    expect(snap?.snapshot_seq).toBe(11);
    expect(snap?.risk?.circuit_breaker_active).toBe(true);
    expect(snap?.risk?.circuit_breaker_reason).toBe('Emergency volatility trip');
    expect(snap?.stats?.trades_filled).toBe(9);
    expect(telemetry.useStore.getState().wsSeq).toBe(1);

    telemetry.dispose();
    expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });
});

describe('@arb/web-core Scoped WebSocket 10s Watchdog & Zombie WS Race Guard', () => {
  it('enforces 3s/10s heartbeat-watchdog contract and prevents delayed oldWs.onclose from killing newWs watchdog', async () => {
    expect(WS_SERVER_HEARTBEAT_INTERVAL_MS).toBe(3_000);
    expect(WS_STALE_WATCHDOG_TIMEOUT_MS).toBe(10_000);

    vi.useFakeTimers();

    class ControlledMockWebSocket {
      public static OPEN = 1;
      public static instances: ControlledMockWebSocket[] = [];
      public readyState = 1;
      public closeCalled = false;
      public sent: string[] = [];
      public onopen: (() => void) | null = null;
      public onmessage: ((ev: { data: string }) => void) | null = null;
      public onerror: (() => void) | null = null;
      public onclose: (() => void) | null = null;

      constructor(public url: string) {
        ControlledMockWebSocket.instances.push(this);
      }
      send(payload: string) {
        this.sent.push(payload);
      }
      close() {
        // 故意不立即同步调用 onclose，真实复现 TCP 半开连接延迟 onclose 竞态！
        this.closeCalled = true;
      }
    }
    vi.stubGlobal('WebSocket', ControlledMockWebSocket);

    let ticketSeq = 0;
    function Probe({ view }: { view: string }) {
      const { wsStatus } = useScopedConsoleWebSocket<SharedTelemetryStateView>({
        enabled: true,
        apiConfig: { apiOrigin: 'http://127.0.0.1:8080', token: 'tok' },
        activeView: view,
        fetchTicket: async () => `tkt-${++ticketSeq}`,
        resolveWsBaseUrl: () => 'ws://127.0.0.1:8080',
        ingestRawMessage: () => {},
      });
      return <div data-testid="ws-status">{wsStatus}</div>;
    }

    const { getByTestId } = render(<Probe view="overview" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(ControlledMockWebSocket.instances).toHaveLength(1);
    const ws1 = ControlledMockWebSocket.instances[0];

    act(() => {
      ws1.onopen?.();
    });
    expect(getByTestId('ws-status').textContent).toBe('live');

    // 7,500ms 时（旧 6s 超时原本会误断，新 10s 看门狗必须保持 live！）
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_500);
    });
    expect(ws1.closeCalled).toBe(false);
    expect(getByTestId('ws-status').textContent).toBe('live');

    // 超过 10,000ms 无心跳 -> 看门狗触发 stale 并关闭 ws1，调度重连建立 ws2
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(ws1.closeCalled).toBe(true);
    expect(getByTestId('ws-status').textContent).toBe('stale');

    // 等待退避定时器触发并完成 ws2 连接与 onopen
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(ControlledMockWebSocket.instances).toHaveLength(2);
    const ws2 = ControlledMockWebSocket.instances[1];
    act(() => {
      ws2.onopen?.();
    });
    expect(getByTestId('ws-status').textContent).toBe('live');

    // 关键对抗注入：此时 ws1 的延迟 TCP onclose 才姗姗来迟！
    act(() => {
      ws1.onclose?.();
    });

    // 1. 不得拉起第 3 条并行僵尸连接，也不得把 ws2 状态篡改为 reconnecting/stale
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(ControlledMockWebSocket.instances).toHaveLength(2);
    expect(getByTestId('ws-status').textContent).toBe('live');

    // 2. ws2 的 10s 看门狗必须依然存活（之前已推进 5s，再推进 5.1s 无消息必须正常触发 ws2 stale！）
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_100);
    });
    expect(ws2.closeCalled).toBe(true);
    expect(getByTestId('ws-status').textContent).toBe('stale');
  });
});

describe('@arb/web-core Pooled BigInt Perp Reconciliation, Deduplicated Open Count & Honest Nulls', () => {
  it('reconciles multi-lot split hedges against an aggregated exchange perp position with 100% BigInt precision', () => {
    const hedges = [
      {
        id: 'lot-1',
        status: 'open',
        symbol: 'ETH/USDT',
        exchange: 'binance' as const,
        short_exchange: 'hyperliquid' as const,
        long_instrument: 'spot' as const,
        base_qty: '0.35',
        notional_usd: '1050',
      },
      {
        id: 'lot-2',
        status: 'open',
        symbol: 'ETH/USDT',
        exchange: 'binance' as const,
        short_exchange: 'hyperliquid' as const,
        long_instrument: 'spot' as const,
        base_qty: '0.65',
        notional_usd: '1950',
      },
    ];

    const res = reconcileLivePositions(
      hedges,
      [{ exchange: 'binance', spot_balances: { ETH: '1.0000' } }],
      {
        last_synced_at_ms: 1700000000000,
        positions: [
          // Hyperliquid 将同方向两笔空单净额合并为 1 条 1.0 ETH 实仓
          {
            exchange: 'hyperliquid',
            symbol: 'ETH/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '1.0000',
            mark_price: '3000',
            notional_usd: '3000',
            margin_used_usd: '600',
          },
        ],
      }
    );

    expect(res.groups).toHaveLength(2);
    expect(res.groups[0].groupCheck[0]).toBe('positive');
    expect(res.groups[0].legs[1].actualQty).toBe('0.35');
    expect(res.groups[0].legs[1].notionalUsd).toBe(1050);
    expect(res.groups[0].legs[1].marginUsd).toBe(210);

    expect(res.groups[1].groupCheck[0]).toBe('positive');
    expect(res.groups[1].legs[1].actualQty).toBe('0.65');
    expect(res.groups[1].legs[1].notionalUsd).toBe(1950);
    expect(res.groups[1].legs[1].marginUsd).toBe(390);
    expect(res.unmatched).toHaveLength(0);
  });

  it('deduplicates hedged groups against underlying perp legs so 1 cross-perp hedge is counted as 1 instead of 3', () => {
    const crossPerpHedge = [
      {
        id: 'hedge-1',
        status: 'open',
        symbol: 'SOL/USDT',
        exchange: 'binance' as const,
        short_exchange: 'hyperliquid' as const,
        long_instrument: 'perp' as const,
        base_qty: '10',
      },
    ];
    const underlyingPerpLegs = [
      {
        exchange: 'binance' as const,
        symbol: 'SOL/USDT',
        instrument: 'perp' as const,
        direction: 'LONG',
        quantity: '10',
      },
      {
        exchange: 'hyperliquid' as const,
        symbol: 'SOL/USDT',
        instrument: 'perp' as const,
        direction: 'SHORT',
        quantity: '10',
      },
    ];

    expect(countDeduplicatedOpenPositions(crossPerpHedge, underlyingPerpLegs)).toBe(1);
    expect(
      countDeduplicatedOpenPositions(crossPerpHedge, [
        ...underlyingPerpLegs,
        {
          exchange: 'bybit',
          symbol: 'ARB/USDT',
          instrument: 'perp',
          direction: 'LONG',
          quantity: '200',
        },
      ])
    ).toBe(2);
  });

  it('marks open hedges as pending_sync instead of orphaned when authoritative ledger has not completed first sync', () => {
    const unsyncedPayload = mergeLiveStateIntoRecordsSnapshot(null, {
      timestamp_ms: 1700000099000, // 即使遥测快照有时间戳，exchange_ledger.last_synced_at_ms 未水合也不得伪造已同步！
      positions: [
        {
          id: 'h-live-1',
          status: 'open',
          symbol: 'BTC/USDT',
          exchange: 'binance',
          short_exchange: 'bybit',
          long_instrument: 'perp',
          base_qty: '0.05',
          opening_strategy_ids: ['s-1'],
        },
      ],
      exchange_ledger: {
        last_synced_at_ms: 0,
        positions: [],
      },
    });

    const grouped = groupStrategyRecords(unsyncedPayload!);
    expect(grouped.positions).toHaveLength(1);
    expect(grouped.positions[0].status).toBe('pending_sync');
    expect(grouped.positions[0].reconciliation_status).toBe('pending_sync');
    expect(grouped.positions[0].groupCheck?.[0]).toBe('cyan');
  });

  it('renders — rather than fake $0.00 in StrategyExecutionOverview when telemetry fields are unhydrated', () => {
    const { container } = render(
      <I18nProvider>
        <StrategyExecutionOverview
          item={{
            instance_id: 'unhydrated-strat',
            name: 'Pending Strategy',
            enabled: true,
          }}
        />
      </I18nProvider>
    );
    expect(container.textContent).not.toContain('$0.00');
    expect(container.textContent).not.toContain('$0.0000');
    expect(container.textContent).toContain('等待绩效指标同步');
  });

  it('reconciles cross-stablecoin hedges (Bybit BTC/USDC vs Hyperliquid BTC/USDT) with zero false orphan legs and computes exact BigInt totals.net for spot-perp & normalized OKX', () => {
    const crossStableHedges = [
      {
        id: 'hedge-usdc-usdt',
        status: 'open',
        symbol: 'BTC/USDC',
        exchange: 'bybit' as const,
        long_account_id: 'bybit-main',
        short_exchange: 'hyperliquid' as const,
        short_account_id: 'hl-main',
        long_instrument: 'perp' as const,
        base_qty: '0.125',
        notional_usd: '11875',
      },
    ];
    const venuePerpPositions = [
      {
        exchange: 'bybit' as const,
        account_id: 'bybit-main',
        symbol: 'BTC/USDC',
        instrument: 'perp' as const,
        direction: 'LONG',
        quantity: '0.1250',
        mark_price: '95000',
        notional_usd: '11875',
        margin_used_usd: '2375',
      },
      {
        // Hyperliquid 账本归一化为 BTC/USDT，仍须与顶层 BTC/USDC 空头腿精确配对核销
        exchange: 'hyperliquid' as const,
        account_id: 'hl-main',
        symbol: 'BTC/USDT',
        instrument: 'perp' as const,
        direction: 'SHORT',
        quantity: '0.1250',
        mark_price: '95000',
        notional_usd: '11875',
        margin_used_usd: '2375',
      },
    ];

    const crossRes = reconcileLivePositions(crossStableHedges, [], {
      last_synced_at_ms: 1700000000000,
      positions: venuePerpPositions,
    });
    expect(crossRes.groups).toHaveLength(1);
    expect(crossRes.groups[0].groupCheck[0]).toBe('positive');
    expect(crossRes.groups[0].legs[0].check[0]).toBe('positive');
    expect(crossRes.groups[0].legs[1].check[0]).toBe('positive');
    expect(crossRes.unmatched).toHaveLength(0);
    expect(hedgeTotals(crossRes.groups[0].legs).net).toBe('0');
    expect(countDeduplicatedOpenPositions(crossStableHedges, venuePerpPositions)).toBe(1);

    // 负向边界：非美元稳定币计价（ETH/BTC）绝不误核销线性 ETH/USDT 实仓
    const nonStableRes = reconcileLivePositions(
      [
        {
          id: 'hedge-eth-btc',
          status: 'open',
          symbol: 'ETH/BTC',
          exchange: 'binance',
          short_exchange: 'binance',
          long_instrument: 'perp',
          base_qty: '1',
        },
      ],
      [],
      {
        last_synced_at_ms: 1700000000000,
        positions: [
          {
            exchange: 'binance',
            symbol: 'ETH/USDT',
            instrument: 'perp',
            direction: 'LONG',
            quantity: '1',
          },
        ],
      }
    );
    expect(nonStableRes.groups[0].legs[0].check[0]).toBe('negative');
    expect(nonStableRes.unmatched).toHaveLength(1);

    // 期现套利 + 含 OKX（后端 arb-ledger 已乘 ctVal 归一化为基础币数量）的组合精确计算 18 位 BigInt totals.net
    const spotAndOkxRes = reconcileLivePositions(
      [
        {
          id: 'carry-spot-okx',
          status: 'open',
          symbol: 'ETH/USDT',
          exchange: 'binance',
          short_exchange: 'okx',
          long_instrument: 'spot',
          base_qty: '0.5',
          current_spot_price: '3000',
          notional_usd: '1500',
        },
        {
          id: 'perp-bybit-okx',
          status: 'open',
          symbol: 'SOL/USDT',
          exchange: 'bybit',
          short_exchange: 'okx',
          long_instrument: 'perp',
          base_qty: '10',
          notional_usd: '1500',
        },
      ],
      [{ exchange: 'binance', spot_balances: { ETH: '0.4995' } }],
      {
        last_synced_at_ms: 1700000000000,
        positions: [
          {
            exchange: 'okx',
            symbol: 'ETH/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '0.5',
            mark_price: '3000',
            notional_usd: '1500',
            margin_used_usd: '300',
          },
          {
            exchange: 'bybit',
            symbol: 'SOL/USDT',
            instrument: 'perp',
            direction: 'LONG',
            quantity: '10.000000000000000002',
            mark_price: '150',
            notional_usd: '1500',
            margin_used_usd: '300',
          },
          {
            exchange: 'okx',
            symbol: 'SOL/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '10',
            mark_price: '150',
            notional_usd: '1500',
            margin_used_usd: '300',
          },
        ],
      }
    );

    // 期现组合：现货 0.4995 ETH - OKX 永续 0.5 ETH = -0.0005 ETH
    expect(spotAndOkxRes.groups[0].groupCheck[0]).toBe('positive');
    expect(hedgeTotals(spotAndOkxRes.groups[0].legs).net).toBe('-0.0005');

    // 含 OKX 永续对冲组合：10.000000000000000002 - 10 = +0.000000000000000002
    expect(spotAndOkxRes.groups[1].groupCheck[0]).toBe('positive');
    expect(hedgeTotals(spotAndOkxRes.groups[1].legs).net).toBe('+0.000000000000000002');
  });
});

describe('Full-Repository Apple HIG CSS Class Static Gate', () => {
  function walkFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
    if (!fs.existsSync(dir)) return [];
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkFiles(fullPath, predicate));
      } else if (predicate(fullPath)) {
        results.push(fullPath);
      }
    }
    return results;
  }

  function extractDefinedCssClasses(cssFiles: readonly string[]): Set<string> {
    const classes = new Set<string>();
    for (const cssFile of cssFiles) {
      const stripped = fs
        .readFileSync(cssFile, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/g, ' ');
      for (const match of stripped.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
        classes.add(match[1]);
      }
    }
    return classes;
  }

  function extractReferencedJsxClasses(sourceFile: string): string[] {
    const src = fs.readFileSync(sourceFile, 'utf8');
    const tokens: string[] = [];

    for (const match of src.matchAll(/className\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const raw = match[1] ?? match[2] ?? '';
      for (const cls of raw.trim().split(/\s+/)) {
        if (cls) tokens.push(cls);
      }
    }

    for (const match of src.matchAll(/className\s*=\s*\{/g)) {
      let depth = 1;
      let cursor = (match.index ?? 0) + match[0].length;
      while (cursor < src.length && depth > 0) {
        if (src[cursor] === '{') depth += 1;
        else if (src[cursor] === '}') depth -= 1;
        cursor += 1;
      }
      const expr = src
        .slice((match.index ?? 0) + match[0].length, cursor - 1)
        // 剔除比较表达式字面量（如 id === 'account-key'），仅保留最终作为类名求值的字符串字面量
        .replace(/[=!]==?\s*(?:"[^"]*"|'[^']*')/g, ' ')
        .replace(/(?:"[^"]*"|'[^']*')\s*[=!]==?/g, ' ')
        .replace(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '__DYN__');

      for (const lit of expr.matchAll(/(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g)) {
        const raw = lit[1] ?? lit[2] ?? lit[3] ?? '';
        for (const cls of raw.trim().split(/\s+/)) {
          if (!cls || cls.includes('__DYN__')) continue;
          if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls)) {
            tokens.push(cls);
          }
        }
      }
    }
    return tokens;
  }

  it('defines modal-body, strategy-kpi-grid, strategy-exec-diag, strategy-title-main and guarantees ZERO orphan CSS classes across web-core, admin, and desk', () => {
    const webCoreCss = extractDefinedCssClasses(
      walkFiles(path.join(REPO_ROOT, 'packages/web-core/src'), (f) => f.endsWith('.css'))
    );
    for (const requiredClass of [
      'modal-body',
      'strategy-kpi-grid',
      'strategy-exec-diag',
      'strategy-title-main',
    ]) {
      expect(webCoreCss.has(requiredClass)).toBe(true);
    }

    const adminCss = new Set([
      ...webCoreCss,
      ...extractDefinedCssClasses(
        walkFiles(path.join(REPO_ROOT, 'apps/admin/src'), (f) => f.endsWith('.css'))
      ),
    ]);
    const deskCss = new Set([
      ...webCoreCss,
      ...extractDefinedCssClasses(
        walkFiles(path.join(REPO_ROOT, 'apps/desk/src'), (f) => f.endsWith('.css'))
      ),
    ]);

    const orphans: string[] = [];
    const scopes: Array<[string, Set<string>]> = [
      ['packages/web-core/src', webCoreCss],
      ['apps/admin/src', adminCss],
      ['apps/desk/src', deskCss],
    ];

    for (const [relDir, allowedClasses] of scopes) {
      const files = walkFiles(path.join(REPO_ROOT, relDir), (f) => /\.(ts|tsx)$/.test(f));
      for (const file of files) {
        for (const cls of extractReferencedJsxClasses(file)) {
          if (!allowedClasses.has(cls)) {
            orphans.push(`${path.relative(REPO_ROOT, file)} -> .${cls}`);
          }
        }
      }
    }

    expect(
      orphans,
      `检测到未在对应包样式表中定义的孤儿 CSS 类（请在 packages/web-core/src/styles/apple-hig.css 或所属应用样式表中按 Apple HIG 令牌补齐定义，或删除无效类名）：\n${orphans.join('\n')}`
    ).toEqual([]);
  });
});
