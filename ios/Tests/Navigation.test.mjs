import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../ArbitrageOS/Navigation.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

for (const prefix of ['adm', 'desk']) {
  test(prefix + ' 仅同步导航，阻断弹窗跳转并响应登出', async () => {
    const { window } = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only' });
    const root = window.document.querySelector('#root');
    const messages = [];
    window.webkit = { messageHandlers: { directory: { postMessage: body => messages.push(JSON.parse(body)) } } };
    window.eval(source);
    assert.equal(messages.at(-1).empty, true);
    root.innerHTML = `<div class="app-shell">
      <aside class="sidebar"><nav class="nav-sections"><div class="nav-group">
        <button class="nav-group-label">收益</button>
        <button class="nav-item-btn" data-view="${prefix}-overview" aria-current="page">总览<span>12</span></button>
        <button class="nav-item-btn" data-view="${prefix}-live-monitor">实盘</button>
      </div></nav></aside>
      <main><button data-view="other">编辑</button><input value="example"></main>
    </div>`;
    await settle();
    const first = messages.at(-1);
    assert.equal(first.pages.length, 2);
    assert.equal(first.pages[0].title, '总览');
    assert.equal(first.current, prefix + '-overview');
    assert.equal(window.openConsolePage('other'), false);
    const next = prefix + '-live-monitor';
    const target = root.querySelector('[data-view="' + next + '"]');
    target.addEventListener('click', () => {
      root.querySelector('[aria-current]').removeAttribute('aria-current');
      target.setAttribute('aria-current', 'page');
    });
    root.insertAdjacentHTML('beforeend', '<div class="modal-backdrop"></div>');
    await settle();
    assert.equal(messages.at(-1).busy, true);
    assert.equal(window.openConsolePage(next), false);
    root.lastElementChild.remove();
    assert.equal(window.openConsolePage(next), true);
    await settle();
    assert.equal(messages.at(-1).current, next);
    const count = messages.length;
    root.querySelector('main').textContent = '行情刷新';
    await settle();
    assert.equal(messages.length, count);
    root.innerHTML = '<div class="auth-screen">登录</div>';
    await settle();
    assert.deepEqual(messages.at(-1).pages, []);
    assert.equal(window.openConsolePage(next), false);
    window.close();
  });
}
