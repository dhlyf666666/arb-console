/**
 * TradingView Pine Script v5 同源策略脚本查看与一键复制独立弹窗组件。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';

/**
 * 格式化 K 线周期枚举标签为标准人类可读简写（`h1` -> `1h`, `h4` -> `4h`, `m15` -> `15m`）。
 */
export function fmtKlineTf(tf: string): string {
  const low = tf.toLowerCase();
  if (low === 'h1') return '1h';
  if (low === 'h4') return '4h';
  if (low === 'm15') return '15m';
  return tf;
}

export function KlinePineScriptModal({
  strategyId,
  apiConfig,
  onToast,
  onClose,
}: {
  strategyId: string | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [data, setData] = useState<{ title: string; summary: string; code: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!strategyId) return;
    let active = true;
    setLoading(true);
    setData(null);
    void (async () => {
      try {
        const res = await adminApiFetch<{
          title_zh?: string;
          param_summary_zh?: string;
          pine_script?: string;
        }>(apiConfig, `/api/admin/kline-lab/pinescript/${encodeURIComponent(strategyId)}`);
        if (!active) return;
        setData({
          title: res.title_zh ?? strategyId,
          summary: res.param_summary_zh ?? '',
          code: res.pine_script ?? '// Pine Script unavailable',
        });
      } catch (err) {
        if (active) onToast(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [apiConfig, onToast, strategyId]);

  if (!strategyId) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title mono">{strategyId}</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              {data ? `${data.title} · ${data.summary}` : t('加载中...', 'Loading...')}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>TradingView Pine Script v5</strong>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!data}
              onClick={() => {
                if (!data) return;
                void navigator.clipboard?.writeText(data.code);
                onToast(t('已复制 Pine Script 到剪贴板', 'Copied Pine Script'));
              }}
            >
              {t('复制脚本', 'Copy Script')}
            </button>
          </div>
          <pre
            className="mono"
            style={{
              background: 'var(--bg-2)',
              padding: 12,
              borderRadius: 8,
              overflow: 'auto',
              maxHeight: 360,
              fontSize: 12,
            }}
          >
            {loading
              ? t('正在生成同源 Pine Script v5...', 'Generating Pine Script v5...')
              : data?.code ?? ''}
          </pre>
        </div>
      </div>
    </div>
  );
}
