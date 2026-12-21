// 在独立的 WKContentWorld 中同步侧栏目录，只传菜单文本，不读取业务区域和会话数据。
(() => {
  const channel = window.webkit.messageHandlers.directory;
  const root = document.getElementById('root');
  if (!root) return;
  const menu = '.app-shell > .sidebar .nav-sections';
  const item = '.nav-group button.nav-item-btn[data-view]';
  const blocked = 'dialog[open], [aria-modal="true"], .modal-backdrop';
  const text = element => Array.from(element.childNodes)
    .filter(node => node.nodeType === Node.TEXT_NODE)
    .map(node => node.textContent).join('').trim();

  // 只允许后台当前菜单中的导航操作，确认框和编辑界面期间不切页。
  globalThis.openConsolePage = id => {
    if (document.querySelector(blocked)) return false;
    const buttons = document.querySelector(menu)?.querySelectorAll(item);
    const target = Array.from(buttons ?? []).find(button => button.dataset.view === id);
    if (!target || target.disabled) return false;
    target.click();
    return true;
  };

  // 原生栏接管后释放 Web 底部预留区域，未识别到目录时继续使用原有导航。
  const accounts = '#view-adm-accounts table:has(th:nth-child(6):last-child)';
  const style = document.createElement('style');
  style.textContent = `
    html[data-app-dock] .app-shell > .mobile-nav { display:none }
    html[data-app-dock] .workspace { padding-bottom:16px }
    html[data-app-dock] .toast-stack { bottom:12px }
    @media(max-width:899px) {
      .table-wrap { overscroll-behavior-x:contain }
      .field :is(input,select,textarea), input.nav-search-input { font-size:16px }
    }
    /* iPhone 账户列表完整显示核验时间和操作，保留原表头供读屏使用。 */
    @media(max-width:650px) {
      ${accounts} { display:block }
      ${accounts} thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
      ${accounts} tbody { display:block }
      ${accounts} tbody tr { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
                      padding:14px var(--inset); gap:9px 6px; border-bottom:1px solid var(--separator) }
      ${accounts} tbody tr:last-child { border:0 }
      ${accounts} tbody td { min-width:0; overflow-wrap:anywhere; padding:0; border:0 }
      ${accounts} tbody td:nth-child(2) { text-align:right }
      ${accounts} tbody td:nth-child(3) { grid-column:1/-1 }
      ${accounts} tbody td:nth-child(4), ${accounts} tbody td:nth-child(5) { color:var(--label-2); font-size:var(--text-caption-1) }
      ${accounts} tbody td:nth-child(5) { text-align:right }
      ${accounts} tbody td:last-child { grid-column:1/-1 }
      ${accounts} tbody td:last-child button { flex:1 }
    }`;
  document.head.appendChild(style);
  globalThis.setConsoleDock = visible => document.documentElement.toggleAttribute('data-app-dock', visible);

  let last;
  function publish() {
    const nav = document.querySelector(menu);
    const buttons = nav?.querySelectorAll(item) ?? [];
    const pages = Array.from(buttons, button => ({
      id: button.dataset.view,
      title: text(button),
      group: text(button.closest('.nav-group').querySelector('.nav-group-label'))
    }));
    const current = nav?.querySelector('[aria-current="page"][data-view]')?.dataset.view ?? '';
    const state = JSON.stringify({
      pages, current, busy: !!document.querySelector(blocked),
      empty: !root.firstElementChild
    });
    if (state === last) return;
    last = state;
    channel.postMessage(state);
  }

  // 只监视应用边界和菜单变化，行情表格高频更新不会遍历目录。
  const navigation = new MutationObserver(changes => {
    if (changes.some(change => change.target.classList?.contains('app-shell'))) attach();
    else publish();
  });
  function attach() {
    navigation.disconnect();
    const shell = root.querySelector('.app-shell');
    if (shell) navigation.observe(shell, {childList:true});
    const nav = document.querySelector(menu);
    if (nav) navigation.observe(nav, {
      subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['aria-current']
    });
    publish();
  }
  const boundary = new MutationObserver(attach);
  boundary.observe(root, {childList:true});
  const shellChanges = new MutationObserver(publish);
  shellChanges.observe(root, {subtree:true, attributes:true, attributeFilter:['open']});
  attach();
})();
