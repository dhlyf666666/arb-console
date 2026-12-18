import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '@arb/web-core';
import { AdminFrame } from '../src/components/AdminFrame';
import { ADMIN_MENU_GROUPS } from '../src/config/navigation';

describe('AdminFrame history_cutover banner', () => {
  const current = ADMIN_MENU_GROUPS[0].pages[0];

  it('renders History Archived banner with archived exchange 30d PnL when manifest is present', () => {
    const { unmount } = render(
      <I18nProvider>
        <AdminFrame
          current={current}
          navigate={() => {}}
          toolbar={<div />}
          state={{
            history_cutover: {
              schema_version: 2,
              history_cutover_ts_ms: 1797528952615,
              archived_executions_count: 665,
              archived_opportunities_count: 67534,
              archived_executions_net_pnl_usd: '-12.3400',
              archived_executions_fees_usd: '4.5600',
              archived_exchange_30d_net_pnl_usd: '-9.7393',
              executions_backup_table: 'cold_archive_20261218/arb_v7_legacy_archive_executions_20261218.jsonl.gz',
              executions_migrated_table: 'arb_v7_legacy_migrated_executions_20261218',
              opportunities_backup_table: 'cold_archive_20261218/arb_v7_legacy_archive_opportunities_20261218.jsonl.gz',
              executions_backup_sha256: 'sha256:abc',
              opportunities_backup_sha256: 'sha256:def',
              instance_summaries: [],
            },
          }}
        >
          <div>body</div>
        </AdminFrame>
      </I18nProvider>
    );

    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('历史已归档');
    expect(banner.textContent).toContain('665');
    expect(banner.textContent).toContain('67534');
    expect(banner.textContent).toContain('-9.7393 USD');
    unmount();
  });

  it('omits History Archived banner when manifest is absent', () => {
    const { queryByRole, unmount } = render(
      <I18nProvider>
        <AdminFrame current={current} navigate={() => {}} toolbar={<div />} state={{}}>
          <div>body</div>
        </AdminFrame>
      </I18nProvider>
    );

    expect(queryByRole('status')).toBeNull();
    unmount();
  });
});
