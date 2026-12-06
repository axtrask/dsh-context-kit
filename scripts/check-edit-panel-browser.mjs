/** Optional, isolated browser regression. No DSH server, token, or model API is used. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPanelScript } from '../lib/edit-panel.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = join(root, 'lib', 'edit-client.js');
const clientScript = existsSync(clientPath) ? readFileSync(clientPath, 'utf8') : '';
const home = join(root, '.suite-state', 'edit-panel-browser');
assert.ok(statSync(dirname(home)).isDirectory());
assert.ok(statSync(tmpdir()).isDirectory());
mkdirSync(home, { recursive: true });
process.env.DSH_HOME = home;
process.env.XDG_CONFIG_HOME = join(home, 'xdg');
process.env.OPENCODE_CONFIG_DIR = join(home, 'opencode');
const modulePath = process.env.EDITOR_PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright');
const browser = await chromium.launch({ headless: process.env.EDITOR_HEADED !== '1', executablePath: process.env.EDITOR_BROWSER_PATH || undefined });
let checks = 0;
const failures = [];
const target = (at, kind, text, extra = {}) => ({ at, kind, label: kind === 'text' ? 'Answer' : 'Thinking', text,
  originalText: text, chars: text.length, editable: true, edited: false, changed: false, editStatus: 'none', ...extra });
const entry = (seq, targets, extra = {}) => {
  const text = targets.filter(t => t.kind === 'text').map(t => t.text).join('') || targets.map(t => t.text).join('');
  return { seq, originSeq: seq, id: `a${seq}`, originId: `a${seq}`, type: 'assistant/message', turn: seq, step: 1,
    branch: 'wire', editable: true, text, chars: text.length, edited: targets.some(t => t.edited),
    changed: targets.some(t => t.changed), editStatus: targets.some(t => t.edited) ? 'applied' : 'none', targets, ...extra };
};
const fixtures = () => [
  entry(8, [target(0, 'text', 'QUESTION', { label: 'Message' })], { type: 'user/message', userIndex: 0, id: 'u1', originId: 'u1', branch: 'durable' }),
  entry(15, [target(0, 'reasoning', '**THINK A**\nsecond line'), target(2, 'text', 'ANSWER')]),
  entry(16, [target(0, 'reasoning', 'ONLY THINK')]),
  entry(17, [target(0, 'reasoning', 'SIGNED', { signed: true }), target(1, 'text', 'SAFE')]),
];
const image = '<img alt="kept image" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">';
// Actual slot boundary and both installed CSS-module token formats, without matching aliases.
const userRow = (key = 'u1', kind = 'user') => `<div data-chat-flow-key="13:input-message${key}" data-chat-flow-kind="${kind}"><div data-slot="conversation.chat.node" style="display:contents"><div class="Sixlwa_userRow"><div class="Sixlwa_userStack"><div data-message-attachments>${image}</div><div class="Sixlwa_bubble extra">QUESTION</div></div><button data-native-copy>Native copy</button></div></div></div>`;
const assistantRow = (seq = 15) => `<div data-chat-flow-key="14:assistant-step${seq}:1" data-chat-flow-kind="assistant-step"><div data-slot="conversation.chat.node" style="display:contents"><div class="hWmORq_root"><div class="hWmORq_body"><div data-process-reasoning hidden="until-found"><div data-variant="think" data-state="ok"><div role="button" tabindex="0" data-fold aria-expanded="false">Think <span class="lcKema_summary"><span class="lcKema_summaryText">THINK A</span></span></div></div></div><div class="_markdown_kcgor_5 extra"><p>ANSWER</p></div><div data-images>${image}</div><section data-tool><div class="tool_body"><div class="tool_markdown">TOOL ORIGINAL</div></div><button>Tool action</button></section></div></div><button data-native-copy>Native copy</button></div></div>`;
const assistantTail = (seq = 15) => `<div data-chat-flow-key="9:turn-tail${seq}" data-chat-flow-kind="turn-tail" data-chat-turn="${seq}"><div data-slot="conversation.chat.node" style="display:contents"><div class="xzv4MW_actions TS9iAW_actions"><button data-native-tail-copy>Native assistant copy</button></div></div></div>`;
const markup = () => `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:14px system-ui}main{max-width:850px;margin:auto;padding:16px} [data-chat-flow-key]{position:relative;padding:12px;margin:8px 0;border:1px solid #ccc} .Sixlwa_userStack{display:flex;flex-direction:column}.hWmORq_body{display:flex;flex-direction:column;gap:16px}.xzv4MW_actions{display:flex;align-items:center;gap:4px}.lcKema_summaryText{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lcKema_thinkBody{padding:4px 0 4px 22px;font-size:13px;line-height:20px;white-space:pre-wrap;word-break:break-word}img{width:16px;height:16px}</style><main><button id="outside-focus">Outside control</button><div data-chat-flow><div data-slot="conversation.chat.flow">${userRow()}${assistantRow()}${assistantTail()}</div></div><div data-trajectory-scroll><div data-chat-flow><div data-slot="conversation.chat.flow">${userRow()}${assistantRow()}${assistantTail()}</div></div></div><div data-chat-flow-key="14:assistant-step15:1" data-chat-flow-kind="assistant-step" id="outside">NOT CHAT</div></main><div id="dsh-context-kit-editor"></div>`;

async function boot(page, current = 'A', mount = true, panelScript = createPanelScript('/ctxkit.edit')) {
  await page.evaluate(current => {
    let snapshot = { current };
    const listeners = new Set();
    const cleanups = [];
    let registration;
    const NativeMutationObserver = window.MutationObserver;
    const observerRecords = [];
    let nextObserverId = 1;
    window.MutationObserver = class TrackedMutationObserver {
      constructor(callback) {
        this.record = { id: nextObserverId++, calls: 0, body: false, active: false };
        observerRecords.push(this.record);
        this.native = new NativeMutationObserver((records) => {
          this.record.calls += 1;
          callback(records, this);
        });
      }
      observe(target, options) {
        this.record.body ||= target === document.body;
        this.record.active = true;
        this.native.observe(target, options);
      }
      disconnect() { this.record.active = false; this.native.disconnect(); }
      takeRecords() { return this.native.takeRecords(); }
    };
    window.ctxkitObserverRecords = () => observerRecords.map(record => ({ ...record }));
    const watchedListeners = new Map(['focus', 'dsh-context-kit:session', 'beforeunload'].map(type => [type, new Set()]));
    const nativeAdd = window.addEventListener.bind(window);
    const nativeRemove = window.removeEventListener.bind(window);
    window.addEventListener = (type, listener, options) => {
      watchedListeners.get(type)?.add(listener);
      return nativeAdd(type, listener, options);
    };
    window.removeEventListener = (type, listener, options) => {
      watchedListeners.get(type)?.delete(listener);
      return nativeRemove(type, listener, options);
    };
    window.ctxkitListenerCounts = () => Object.fromEntries([...watchedListeners].map(([type, values]) => [type, values.size]));
    window.view = {
      getSnapshot: () => snapshot,
      subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
      setCurrent: current => { snapshot = { current }; for (const listener of listeners) listener(); },
      subscribers: () => listeners.size
    };
    // Loader registration is lazy; service injection and effect teardown mirror Cordis.
    window.__ModuleLoader__ = { load: value => { registration = value; } };
    window.mountClient = () => {
      if (!registration) return;
      if (registration.id !== 'dsh-context-kit') throw Error('wrong client package id');
      const React = {
        createElement: () => null,
        useEffect: effect => { const cleanup = effect(); if (typeof cleanup === 'function') renderCleanups.push(cleanup); },
        useRef: value => ({ current: value }),
        useState: value => [value, () => {}]
      };
      const plugin = registration.factory(name => {
        if (name === 'react') return React;
        throw Error('unexpected client dependency: ' + name);
      });
      if (JSON.stringify(plugin.inject) !== '["sessions"]') throw Error('wrong service injection');
      const renderCleanups = [];
      const slots = {
        inject(name, install) {
          const cleanup = install();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
          return cleanup;
        },
        register(spec, Component) {
          if (spec.name !== 'conversation.input.right') return () => {};
          const render = () => {
            for (const cleanup of renderCleanups.splice(0).reverse()) cleanup();
            Component({ useProjection: () => undefined, useSessionStatus: () => false, ...spec.inject(window.view.getSnapshot().current) });
          };
          const unsubscribe = window.view.subscribe(render);
          render();
          return () => { unsubscribe(); for (const cleanup of renderCleanups.splice(0).reverse()) cleanup(); };
        }
      };
      plugin.apply({ sessions: { list: window.view }, inject: (deps, apply) => {
        if (deps.length === 1 && deps[0] === 'slots') apply({ slots });
      }, effect: effect => { const cleanup = effect(); cleanups.push(cleanup); return cleanup; } });
    };
    window.disposeClient = () => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); };
    localStorage.setItem('dsh.sessions.current', JSON.stringify({ sessionId: current }));
    window.nativeCopy = () => 'ANSWER';
    window.ledger = Object.freeze({ text: 'ANSWER' });
    window.originals = [...document.querySelectorAll('.Sixlwa_bubble, ._markdown_kcgor_5, [data-tool], img')];
    document.addEventListener('click', event => {
      const process = event.target.closest('[data-turn-process]');
      if (process) {
        const expanded = process.getAttribute('aria-expanded') !== 'true';
        process.setAttribute('aria-expanded', String(expanded));
        const flow = process.closest('[data-chat-flow]');
        for (const row of flow.children) {
          if (row.getAttribute('data-chat-flow-key') !== '14:assistant-step' + process.dataset.turnProcess + ':1') continue;
          const body = row.querySelector('[data-process-reasoning]');
          if (expanded) body.removeAttribute('hidden');
          else body.setAttribute('hidden', 'until-found');
        }
        return;
      }
      const button = event.target.closest('[data-fold]');
      if (!button) return;
      const think = button.parentElement;
      const expanded = !think.hasAttribute('data-expanded');
      think.toggleAttribute('data-expanded', expanded);
      button.setAttribute('aria-expanded', String(expanded));
      if (expanded) {
        button.querySelector('.lcKema_summary')?.remove();
        const body = document.createElement('div');
        body.className = 'lcKema_thinkBody'; body.textContent = '**THINK A**\nsecond line'; think.append(body);
      } else {
        think.querySelector('.lcKema_thinkBody')?.remove();
        const summary = document.createElement('span'); summary.className = 'lcKema_summary';
        const text = document.createElement('span'); text.className = 'lcKema_summaryText';
        text.textContent = 'THINK A'; summary.append(text); button.append(summary);
      }
    });
  }, current);
  if (clientScript) await page.addScriptTag({ content: clientScript });
  if (mount) await page.evaluate(() => window.mountClient());
  await page.addScriptTag({ type: 'module', content: panelScript });
}

// `panelScript` lets a case serve a deliberately broken copy of the panel, which is how a guard
// proves it can fail: the same assertions must reject the old defect.
async function fixture(run, { width = 1280, height = 900, rows = fixtures(), mount = true, hasTouch = false, panelScript } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch, permissions: ['clipboard-read', 'clipboard-write'] });
  const errors = [];
  context.on('page', page => {
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (['warning', 'error'].includes(m.type())) errors.push(m.text()); });
  });
  const page = await context.newPage();
  const state = { sessions: { A: rows, B: [entry(15, [target(2, 'text', 'SESSION B')])] },
    statuses: { A: { enabled: true }, B: { enabled: true } }, requests: [], commits: [], hold: null, listError: false };
  await context.route('https://editor.invalid/**', async route => {
    if (route.request().resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body: markup() });
    const request = route.request().postDataJSON();
    assert.equal(new URL(route.request().url()).pathname, '/ctxkit.edit/' + request.method);
    assert.equal(request.type, 'client-request');
    state.requests.push(request);
    const { payload, method } = request;
    const current = state.sessions[payload.sessionId] || [];
    let value;
    if (method.endsWith('.list')) value = { ok: true, sessionId: payload.sessionId, entries: structuredClone(current.slice(-40)),
      transcript: structuredClone(current), events: structuredClone(state.events || []), hidden: structuredClone(state.hidden || []),
      operations: structuredClone(state.operations || []), counts: { total: current.length, editable: current.length }, editor: { enabled: true }, doctrine: [] };
    else if (method.endsWith('.status')) value = state.statuses[payload.sessionId];
    else if (typeof state.mutate === 'function') {
      state.commits.push(payload);
      value = await state.mutate(method, payload);
    } else {
      state.commits.push(payload);
      const item = current.find(e => e.seq === payload.seq && e.id === payload.id);
      const block = item?.targets.find(t => t.at === payload.block);
      if (state.commitError) value = { ok: false, reason: state.commitError };
      else if (!block || payload.expected !== block.text) value = { ok: false, reason: 'stale expected text; reload' };
      else {
        const before = block.text;
        const next = payload.restore === true ? block.originalText : payload.text;
        Object.assign(block, { text: next, chars: next.length, edited: true, changed: next !== block.originalText, editStatus: 'applied' });
        Object.assign(item, { text: item.targets.filter(t => t.kind === 'text').map(t => t.text).join('') || block.text,
          edited: true, changed: item.targets.some(t => t.changed), editStatus: 'applied' });
        item.chars = item.text.length;
        if (item.branch === 'durable') { item.seq += 100; item.id = `replacement-${item.seq}`; }
        value = { ok: true, report: { branch: item.branch, seq: payload.seq, newSeq: item.seq, before, block: payload.block } };
      }
    }
    if (method.endsWith('.list') && state.listError) value = { ok: false, reason: 'list unavailable' };
    if (state.hold?.method === method && state.hold.session === payload.sessionId) {
      const held = state.hold;
      state.hold = null;
      held.seen();
      await held.wait;
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ result: { ok: true, value } }) });
  });
  await page.goto('https://editor.invalid/');
  await boot(page, 'A', mount, panelScript);
  const panel = page.locator('#dsh-context-kit-editor');
  const row = seq => panel.locator(`li[data-seq="${seq}"]`);
  const chat = page.locator('main > [data-chat-flow]');
  // Fixture state changes need a deterministic reload even while the editor panel is closed.
  // Production focus refresh remains conditional, so tests for that path use focusRefresh.
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('dsh-context-kit:session')));
  const focusRefresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const settle = () => page.waitForTimeout(380);
  const open = async seq => { await panel.locator('.launch').click(); await row(seq).locator('.edit').click(); };
  const save = async (seq, text) => { await row(seq).locator('textarea').fill(text); await row(seq).locator('.save').click();
    await page.waitForFunction(() => document.querySelector('#dsh-context-kit-editor').shadowRoot.querySelector('footer').className === 'good'); };
  const switchSession = async id => {
    await page.evaluate(({ id, html }) => {
      window.view.setCurrent(id);
      // The installed session-keyed Chat boundary remounts, rather than reusing old rows.
      const flow = document.createElement('div');
      flow.setAttribute('data-chat-flow', '');
      flow.innerHTML = html;
      document.querySelector('main > [data-chat-flow]').replaceWith(flow);
    }, { id, html: id === 'B' ? assistantRow().replace('<p>ANSWER</p>', '<p>SESSION B</p>') : userRow() + assistantRow() });
    await settle();
  };
  const hold = (method, session = 'A') => {
    let release, seen;
    const wait = new Promise(r => { release = r; });
    const started = new Promise(r => { seen = r; });
    state.hold = { method: 'contextKit.edit.' + method, session, wait, seen };
    return { release, started };
  };
  let deadline;
  try {
    await settle();
    await Promise.race([
      run({ page, context, panel, chat, row, state, refresh, focusRefresh, settle, open, save, switchSession, hold }),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('regression case exceeded 20s')), 20000); })
    ]);
    await settle();
    const count = state.requests.length;
    await page.waitForTimeout(650);
    assert.equal(state.requests.length, count, 'observer must not repeatedly fetch its own mutations');
    assert.deepEqual(errors, [], 'browser console must be clean');
  } catch (error) {
    if (errors.length > 0) error.message += '\nBrowser errors:\n' + errors.join('\n');
    throw error;
  } finally { clearTimeout(deadline); await context.close(); }
}

// One flag per group of cases that is kept green; every other case belongs to the older, wider suite.
const groups = [['--history-deletion', '^History deletion'], ['--live-visuals', '^Live visuals']];
const casePattern = process.env.EDITOR_CASE || groups.filter(([flag]) => process.argv.includes(flag)).map(([, pattern]) => pattern).join('|');
const registered = new Map();
const check = async (name, run, options) => {
  registered.set(name, { run, options });
  if (casePattern && !new RegExp(casePattern).test(name)) return;
  try { await fixture(run, options); checks++; console.log(`[ok] ${name}`); }
  catch (error) { failures.push(name); console.error(`[FAIL] ${name}: ${error.stack || error.message}`); }
};
const confirmEdit = (page, accept = true) => page.locator('#dsh-context-kit-editor .confirm ' + (accept ? '.accept' : '.keep')).click();
/**
 * Open a target through the panel's own pointer path: a plain click on the region placePencil
 * marked for it. The chip is gone, so this is how a reader opens an editor. Synthetic, so an
 * editor-behaviour check does not depend on where a block's centre happens to fall; the pointer
 * rules themselves (links, code, selection, right click) are checked for real further down.
 */
const openTarget = async (chat, key) => {
  await chat.locator(`[data-ctxkit-for="${key}"]`).evaluate((n) => {
    (n.regions?.[0] ?? n.anchor).dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
  // The panel outwaits one gesture before it opens, so the wait is part of the path.
  await new Promise((resolve) => setTimeout(resolve, 320));
};
try {
  await check('History deletion: tool result editing keeps the exact envelope across refresh, durable save and restore', async ({ page, panel, row, state, refresh, settle }) => {
    const assistant = entry(15, [target(0, 'text', 'ASSISTANT UNCHANGED')]);
    state.sessions.A = [assistant, entry(18, [target(0, 'text', 'TOOL OUTPUT', { label: 'Tool result' })],
      { type: 'tool/result', id: 'tool1', originId: 'tool1', turn: 15, step: 1, branch: 'durable' })];
    await refresh(); await settle(); await panel.locator('.launch').click();
    await panel.getByRole('combobox', { name: 'Filter history' }).selectOption('tools');
    await row(18).getByRole('button', { name: 'Edit', exact: true }).click();
    assert.equal(await row(18).locator('textarea').isVisible(), true, 'Edit tool result must never open the assistant at the same turn and step');
    await refresh(); await settle();
    const area = row(18).locator('textarea');
    assert.equal(await area.isVisible(), true, 'a clean tool-result draft must survive list refresh without retargeting');
    await area.fill('EDITED TOOL OUTPUT'); await area.press('Control+Enter'); await settle();
    assert.equal(state.commits[0].seq, 18); assert.equal(state.commits[0].id, 'tool1');
    assert.equal(assistant.targets[0].text, 'ASSISTANT UNCHANGED');
    assert.equal(state.sessions.A[1].targets[0].text, 'EDITED TOOL OUTPUT');
    await row(118).getByRole('button', { name: 'Edit', exact: true }).click();
    await row(118).getByRole('button', { name: 'Restore original', exact: true }).click(); await confirmEdit(page); await settle();
    assert.equal(state.commits[1].seq, 118); assert.equal(state.commits[1].restore, true);
    assert.equal(state.sessions.A[1].targets[0].text, 'TOOL OUTPUT');
    assert.equal(assistant.targets[0].text, 'ASSISTANT UNCHANGED');
  });

  for (const width of [1280, 390]) await check(`History deletion: panel element editing saves and protects unsaved drafts at ${width}px`, async ({ page, panel, row, state, settle }) => {
    await panel.locator('.launch').click();
    assert.notEqual(await panel.locator('.panel').evaluate(n => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)',
      'the panel must remain opaque even before native theme variables are available');
    await page.screenshot({ path: join(home, 'history-panel-' + width + '.png') });
    await row(15).locator('.elements > summary').click();
    const answer = row(15).locator('.element').filter({ hasText: 'Answer [block 2]' });
    assert.equal(await answer.locator('.element-preview').innerText(), 'ANSWER');
    await answer.getByRole('button', { name: 'Edit element', exact: true }).click();
    const area = row(15).getByRole('textbox', { name: 'Answer text for seq 15' });
    await area.fill('ANSWER FROM PANEL');
    await panel.getByRole('tab', { name: /^Deleted/ }).click();
    assert.equal(await panel.locator('.confirm h3').innerText(), 'Discard changes?');
    await confirmEdit(page, false);
    assert.equal(await area.inputValue(), 'ANSWER FROM PANEL');
    assert.equal(await panel.getByRole('tab', { name: /^History/ }).getAttribute('aria-selected'), 'true');
    await area.press('Control+Enter'); await settle();
    assert.equal(state.sessions.A[1].targets.find(t => t.at === 2).text, 'ANSWER FROM PANEL');
    assert.equal(await row(15).locator('.text').innerText(), 'ANSWER FROM PANEL');
    assert.equal(await row(15).getByRole('button', { name: 'Edit', exact: true }).isVisible(), true);
    await row(15).getByRole('button', { name: 'Edit', exact: true }).click();
    await area.fill('UNSAVED');
    await panel.getByRole('combobox', { name: 'Filter history' }).selectOption('user');
    await confirmEdit(page, false);
    assert.equal(await area.inputValue(), 'UNSAVED');
    assert.equal(await panel.getByRole('combobox', { name: 'Filter history' }).inputValue(), 'all');
    await panel.getByRole('tab', { name: /^Deleted/ }).click(); await confirmEdit(page); await settle();
    assert.equal(await panel.getByRole('tab', { name: /^Deleted/ }).getAttribute('aria-selected'), 'true');
    assert.equal(state.sessions.A[1].targets.find(t => t.at === 2).text, 'ANSWER FROM PANEL', 'discarding a draft must not change saved history');
  }, { width, hasTouch: width < 600 });

  for (const width of [1280, 390]) await check(`History deletion: right panel has searchable history, clear event actions and a separate recovery view at ${width}px`, async ({ page, panel, row, state, refresh, settle, switchSession }) => {
    state.sessions.A = [entry(1, [target(0, 'text', 'OLDER NEEDLE')]), ...Array.from({ length: 75 }, (_, i) => entry(30 + i, [target(0, 'text', 'Later message ' + i)]))];
    state.events = [{ seq: 90, id: 'event:90', type: 'turn/end', text: 'Network failed', turn: 74, hidden: false }];
    state.operations = [{ id: 'm1', kind: 'delete-message', before: 'Deleted answer', restorable: true }];
    state.mutate = () => { state.operations = []; return { ok: true }; };
    await refresh(); await settle();
    await panel.locator('.launch').click();
    assert.equal(await panel.getByRole('tab', { name: /^History/ }).getAttribute('aria-selected'), 'true');
    const search = panel.getByRole('searchbox', { name: 'Search history' });
    assert.equal(await panel.locator('li.row').count(), 60, 'large histories start with a bounded recent page');
    await panel.getByRole('button', { name: /^Show earlier elements/ }).click();
    assert.equal(await row(1).count(), 1, 'older elements remain reachable without searching');
    await search.focus(); await search.press('Shift+Tab');
    assert.equal(await panel.getByRole('tab', { name: /^History/ }).evaluate(n => n === n.getRootNode().activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await search.evaluate(n => n === n.getRootNode().activeElement), true, 'keyboard navigation must include the search field');
    await search.fill('OLDER NEEDLE');
    assert.equal(await panel.locator('li.row').count(), 1, 'search must cover the full transcript, not only its last 40 messages');
    assert.equal(await row(1).isVisible(), true);
    await search.fill('no matching message');
    assert.equal(await panel.getByText('No matching elements.').isVisible(), true);
    await panel.getByRole('button', { name: 'Clear search', exact: true }).click();
    await panel.getByRole('combobox', { name: 'Filter history' }).selectOption('events');
    assert.equal(await panel.locator('li.row').count(), 1);
    assert.equal(await panel.getByText('Unavailable:', { exact: false }).count(), 0, 'a deletable event is not an error in the editor');
    await row(90).getByText('Actions', { exact: true }).click();
    assert.equal(await row(90).getByRole('button', { name: 'Delete event', exact: true }).isVisible(), true);
    await panel.getByRole('tab', { name: /^Deleted/ }).click();
    assert.equal(await search.isVisible(), false);
    await panel.locator('.recovery').getByRole('button', { name: /Restore deleted/ }).click(); await settle();
    assert.equal(await panel.getByText('No deleted history.').isVisible(), true);
    await panel.getByRole('tab', { name: /^History/ }).click();
    await panel.getByRole('tab', { name: /^History/ }).press('ArrowLeft');
    assert.equal(await panel.getByRole('tab', { name: /^Deleted/ }).getAttribute('aria-selected'), 'true');
    const bounds = await panel.locator('.panel').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, 'the drawer must fit the viewport');
    assert.equal(await panel.locator('.panel').evaluate(n => n.scrollWidth <= n.clientWidth), true);
    await switchSession('B');
    assert.equal(await search.inputValue(), '');
    assert.equal(await panel.getByRole('combobox', { name: 'Filter history' }).inputValue(), 'all');
  }, { width, hasTouch: width < 600 });

  for (const width of [1280, 390]) await check(`History deletion: suffix controls have one owner per boundary and one icon style at ${width}px`, async ({ page, panel, chat, state, refresh, settle, switchSession }) => {
    state.sessions.A = [state.sessions.A[0], entry(15, [target(2, 'text', 'ANSWER')])];
    state.sessions.A[0].directUser = true;
    state.mutate = () => ({ ok: true });
    await refresh(); await settle();
    const visibleSuffixes = () => chat.getByRole('button', { name: /^Delete everything after/ });
    assert.equal(await visibleSuffixes().count(), 2, 'a single-block message must not repeat its suffix action in the block toolbar');
    await chat.locator('[data-chat-flow-kind="user"]').hover();
    await chat.getByRole('button', { name: 'Delete everything after this element', exact: true }).first().click();
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 8 && r.payload.block === undefined));
    state.sessions.A[1].targets.push(target(4, 'image', '', { editable: false }));
    await refresh(); await settle();
    assert.equal(await visibleSuffixes().count(), 3, 'an intermediate raw block keeps its distinct suffix boundary');
    const block = chat.locator('[data-ctxkit-for="15:2"]').getByRole('button', { name: 'Delete everything after this answer block', exact: true });
    const message = chat.locator('[data-ctxkit-delete="after:15"]').getByRole('button');
    const svg = button => button.locator('svg').evaluate(n => n.outerHTML);
    assert.equal(await svg(block), await svg(message), 'block and message actions must use identical SVG attributes');
    const style = button => button.evaluate(n => {
      const b = getComputedStyle(n), s = getComputedStyle(n.querySelector('svg'));
      return [b.width, b.height, b.padding, b.borderRadius, s.width, s.height, s.strokeWidth];
    });
    assert.deepEqual(await style(block), await style(message), 'block and message actions must have one visual size and stroke');
    await block.focus(); await block.press('Enter'); await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 15 && r.payload.block === 2));
    state.sessions.A[1].targets.pop();
    await refresh(); await settle();
    assert.equal(await visibleSuffixes().count(), 2, 'a retained pin must lose the redundant suffix after its trailing block disappears');
    await switchSession('B');
    assert.equal(await visibleSuffixes().count(), 1, 'switching sessions must not retain duplicate actions');
  }, { width, hasTouch: width < 600 });

  for (const width of [1280, 390]) await check(`History deletion: turn and errors disappear and restore at ${width}px`, async ({ page, panel, chat, state, refresh, settle }) => {
    const original = structuredClone(state.sessions.A);
    state.sessions.A[0].directUser = true;
    state.events = [{ seq: 20, id: 'event:20', type: 'turn/end', turn: 8, text: 'Model failed', flowBody: 'turn-error8', hidden: false }];
    await chat.evaluate(node => node.insertAdjacentHTML('beforeend', '<div data-chat-flow-key="20:turn-error8" data-chat-flow-kind="turn-error"><div data-slot="conversation.chat.node">Model failed</div></div>'));
    state.mutate = (method, payload) => {
      if (method.endsWith('.deleteTurn')) {
        assert.equal(payload.id, 'u1');
        state.hidden = state.sessions.A.map(e => ({ ...e, deletedTurn: true, operationId: 'delete-1' }));
        state.sessions.A = [];
        state.events[0].hidden = true;
        state.operations = [{ id: 'delete-1', kind: 'turn', turn: 8 }];
      } else {
        assert.equal(method, 'contextKit.edit.restore'); assert.equal(payload.operationId, 'delete-1');
        state.sessions.A = original; state.hidden = []; state.operations = []; state.events[0].hidden = false;
      }
      return { ok: true };
    };
    await refresh(); await settle();
    const remove = chat.getByRole('button', { name: 'Delete this user turn', exact: true });
    await chat.locator('[data-chat-flow-kind="user"]').hover();
    await remove.click(); await confirmEdit(page, false); assert.equal(state.commits.length, 0, 'cancel must not mutate');
    await chat.locator('[data-chat-flow-kind="user"]').hover();
    await remove.click(); await confirmEdit(page);
    await page.waitForFunction(() => document.querySelector('[data-chat-flow-kind="user"]').getAttribute('data-ctxkit-deleted-turn') !== null);
    await settle();
    assert.equal(await chat.locator('[data-chat-flow-kind="user"]').isVisible(), false);
    assert.equal(await chat.locator('[data-chat-flow-kind="assistant-step"]').isVisible(), false);
    assert.equal(await chat.locator('[data-chat-flow-kind="turn-error"]').isVisible(), false, 'deleted errors must disappear, not turn gray');
    assert.match(await panel.locator('.launch').getAttribute('aria-label'), /Restore deleted items/);
    await panel.locator('.launch').click();
    await panel.getByRole('tab', { name: /^Deleted/ }).click();
    assert.equal(await panel.locator('.recovery').getAttribute('open'), '');
    await panel.locator('.recovery').getByRole('button', { name: /Restore deleted/ }).click();
    await settle();
    assert.equal(await chat.locator('[data-chat-flow-kind="user"]').isVisible(), true);
    assert.equal(await chat.locator('[data-chat-flow-kind="turn-error"]').isVisible(), true);
    assert.equal(state.operations.length, 0);
  }, { width });

  await check('History deletion: consecutive native deletions keep reused controls active and preserve later turns', async ({ page, chat, state, refresh, settle }) => {
    state.hidden = []; state.operations = [];
    state.sessions.A[0].directUser = true;
    state.sessions.A.push(entry(22, [target(0, 'text', 'SECOND QUESTION', { label: 'Message' })],
      { type: 'user/message', id: 'u2', originId: 'u2', directUser: true, branch: 'durable' }));
    await chat.evaluate((node, html) => node.insertAdjacentHTML('beforeend', html), userRow('u2'));
    state.mutate = (method, payload) => {
      if (method.endsWith('.deleteMessage')) {
        const idx = state.sessions.A.findIndex(e => e.id === payload.id);
        assert.ok(idx >= 0, 'deleteMessage target must exist');
        const [removed] = state.sessions.A.splice(idx, 1);
        state.hidden.push({ ...removed, deletedTurn: false, deletedMessage: true, operationId: 'del-msg' });
        state.operations.push({ id: 'del-msg', kind: 'delete-message', messageId: removed.id });
        return { ok: true };
      }
      if (method.endsWith('.deleteTurn')) {
        assert.equal(payload.id, 'u1');
        const idx = state.sessions.A.findIndex(e => e.id === 'u1');
        assert.ok(idx >= 0, 'deleteTurn target must exist');
        const [removed] = state.sessions.A.splice(idx, 1);
        state.hidden.push({ ...removed, deletedTurn: true, operationId: 'del-turn-1' });
        state.operations.push({ id: 'del-turn-1', kind: 'delete-turn', messageId: 'u1' });
        return { ok: true };
      }
      throw Error(`unexpected method ${method}`);
    };
    await refresh(); await settle();
    await chat.locator('[data-chat-flow-kind="turn-tail"]').first().hover();
    await chat.getByRole('button', { name: 'Delete this assistant message', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.equal(state.commits.length, 1);
    const firstUser = chat.locator('[data-chat-flow-key="13:input-messageu1"]');
    await firstUser.hover();
    await firstUser.getByRole('button', { name: 'Delete this user turn', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.equal(state.commits.length, 2, 'reused native turn delete control must remain actionable across load epochs');
    assert.equal(await firstUser.isVisible(), false, 'deleted first turn user row must disappear');
    assert.equal(await chat.locator('[data-chat-flow-key="13:input-messageu2"]').isVisible(), true,
      'deleting the first turn must keep the later turn visible');
  });

  await check('History deletion: selected-session generation disables deletion and a pending confirmation', async ({ page, panel, chat, state, refresh, settle }) => {
    state.sessions.A[0].directUser = true; await refresh(); await settle();
    const remove = chat.getByRole('button', { name: 'Delete this user turn', exact: true });
    await chat.locator('[data-chat-flow-kind="user"]').hover();
    await remove.click();
    const setRunning = value => page.evaluate(value => {
      window.__DSH_CONTEXT_KIT_GENERATING__ = () => value;
      window.dispatchEvent(new Event('dsh-context-kit:generation'));
    }, value);
    await setRunning(true); await settle();
    assert.equal(await remove.isDisabled(), true);
    assert.equal(await panel.locator('.confirm .accept').isDisabled(), true);
    await panel.locator('.confirm .accept').evaluate(button => button.click());
    assert.equal(state.commits.length, 0, 'generation cannot mutate even through an already open modal');
    await confirmEdit(page, false);
    await setRunning(false); await settle();
    assert.equal(await remove.isEnabled(), true, 'controls must recover after generation');
  });

  await check('History deletion: native errors and opaque elements expose exact delete and suffix anchors', async ({ page, panel, chat, row, state, refresh, settle }) => {
    state.events = [{ seq: 20, id: 'event:20', type: 'turn/end', turn: 15, text: 'Model failed', flowBody: 'turn-error15', hidden: false }];
    state.sessions.A[1].targets.push(target(5, 'opaque', '', { editable: false, label: 'Image', kind: 'image' }));
    await chat.evaluate(node => node.insertAdjacentHTML('beforeend', '<div data-chat-flow-key="20:turn-error15" data-chat-flow-kind="turn-error"><div data-slot="conversation.chat.node">Model failed</div></div>'));
    state.mutate = (method, payload) => {
      if (method.endsWith('.deleteEvent')) {
        assert.equal(payload.seq, 20); assert.equal(payload.id, 'event:20'); assert.equal(payload.expected, 'Model failed');
        state.events[0].hidden = true; state.operations = [{ id: 'event-op', kind: 'event' }];
      }
      return { ok: true };
    };
    await refresh(); await settle();
    const errorRow = chat.locator('[data-chat-flow-kind="turn-error"]');
    await errorRow.hover();
    await errorRow.getByRole('button', { name: 'Delete this event', exact: true }).click(); await confirmEdit(page);
    await settle(); assert.equal(await errorRow.isVisible(), false);
    await panel.locator('.launch').click();
    const elements = row(15).locator('details').filter({ has: page.locator('summary', { hasText: 'Individual elements' }) });
    await elements.locator('summary').click();
    const image = elements.locator('.acts').filter({ hasText: 'Image [block 5]' });
    await image.getByRole('button', { name: 'Delete element', exact: true }).click(); await confirmEdit(page); await settle();
    assert.equal(state.requests.at(-2)?.method?.startsWith('contextKit.edit.'), true);
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.deleteBlock' && r.payload.seq === 15 && r.payload.block === 5));
    // Every ordinary assistant message can serve as a suffix anchor, not only direct user turns.
    await row(15).locator('.actions-menu > summary').click();
    await row(15).locator(':scope > .acts').getByRole('button', { name: 'Delete everything after this element', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 15 && r.payload.block === undefined));
    await panel.locator('header .x').click();
    await chat.locator('[data-chat-flow-kind="assistant-step"] ._markdown_kcgor_5').hover();
    const suffix = chat.locator('[data-ctxkit-for="15:2"]').getByRole('button', { name: 'Delete everything after this answer block', exact: true });
    await suffix.focus(); await suffix.press('Enter');
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 15 && r.payload.block === 2 && r.payload.expected === 'ANSWER'));
  });

  await check('History deletion: suffix after a native error and tool interaction retains the exact raw anchor', async ({ page, panel, chat, state, refresh, settle }) => {
    state.events = [{ seq: 20, id: 'event:20', type: 'turn/end', turn: 15, text: 'Model failed', flowBody: 'turn-error15', hidden: false }];
    state.sessions.A[1].targets.push(target(4, 'tool-call', '', { editable: false, label: 'Tool call', toolCallId: 'call-4' }),
      target(6, 'image', '', { editable: false }));
    await chat.evaluate(node => node.insertAdjacentHTML('beforeend', '<div data-chat-flow-key="20:turn-error15" data-chat-flow-kind="turn-error"><div data-slot="conversation.chat.node">Model failed</div></div><div data-chat-flow-key="18:tool-callcall-4" data-chat-flow-kind="tool-call"><div data-slot="conversation.chat.node">Tool invocation</div></div>'));
    state.mutate = () => ({ ok: true });
    await refresh(); await settle();
    await chat.locator('[data-chat-flow-kind="turn-error"]').hover();
    await chat.locator('[data-chat-flow-kind="turn-error"]').getByRole('button', { name: 'Delete everything after this element', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 20 && r.payload.id === 'event:20'));
    await chat.locator('[data-chat-flow-kind="tool-call"]').hover();
    await chat.locator('[data-chat-flow-kind="tool-call"]').getByRole('button', { name: 'Delete everything after this tool interaction', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.truncateAfter' && r.payload.seq === 15 && r.payload.block === 4));
    await chat.locator('[data-chat-flow-kind="tool-call"]').hover();
    const removeTool = chat.locator('[data-chat-flow-kind="tool-call"]').getByRole('button', { name: 'Delete tool call and result', exact: true });
    await removeTool.focus(); await removeTool.press('Enter');
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some(r => r.method === 'contextKit.edit.deleteBlock' && r.payload.seq === 15 && r.payload.block === 4));
    state.sessions.A[1].targets.pop();
    await refresh(); await settle();
    assert.equal(await chat.locator('[data-chat-flow-kind="tool-call"]').getByRole('button', { name: /^Delete everything after/ }).count(), 0,
      'a final tool call must not duplicate its message suffix');
    await chat.locator('[data-chat-flow-kind="assistant-step"]').evaluate(node => node.remove());
    await refresh(); await settle();
    assert.equal(await chat.locator('[data-chat-flow-kind="tool-call"]').getByRole('button', { name: 'Delete everything after this tool interaction', exact: true }).count(), 1,
      'a tool-only step must keep its only suffix control');
  });

  await check('History deletion: user attachment and merged text blocks delete independently and restore', async ({ page, panel, chat, row, state, refresh, settle }) => {
    page.setDefaultTimeout(6000);
    const trace = (phase) => { if (process.env.EDITOR_DEBUG) console.log('[user blocks] ' + phase); };
    trace('setup');
    const user = state.sessions.A[0];
    user.targets.push(target(1, 'text', 'SECOND', { label: 'Message' }), target(2, 'image', '', { label: 'Image', editable: false }));
    user.text = 'QUESTIONSECOND';
    const original = structuredClone(user);
    await chat.locator('[data-chat-flow-kind="user"] .Sixlwa_bubble').evaluate(node => { node.textContent = 'QUESTIONSECOND'; });
    state.mutate = (method, payload) => {
      if (method === 'contextKit.edit.restore') { state.sessions.A[0] = structuredClone(original); state.operations = []; }
      else {
        assert.equal(method, 'contextKit.edit.deleteBlock');
        const current = state.sessions.A[0];
        const hidden = current.targets.find(target => target.at === payload.block);
        current.hiddenBlocks = [hidden]; current.targets = current.targets.filter(target => target !== hidden);
        current.text = current.targets.filter(target => target.kind === 'text').map(target => target.text).join('');
        current.changed = true;
        state.operations = [{ id: 'block-op', kind: 'delete-block', block: payload.block }];
      }
      return { ok: true };
    };
    await refresh(); await settle(); await panel.locator('.launch').click();
    const remove = async (label) => {
      await panel.getByRole('tab', { name: /^History/ }).click();
      const elements = row(8).locator('details').filter({ has: page.locator('summary', { hasText: 'Individual elements' }) });
      await elements.locator('summary').click();
      await elements.locator('.acts').filter({ hasText: label }).getByRole('button', { name: 'Delete element', exact: true }).click();
      await confirmEdit(page); await settle();
    };
    const native = chat.locator('[data-chat-flow-kind="user"]');
    trace('delete image');
    await remove('Image [block 2]');
    trace('image deleted');
    assert.equal(await native.locator('img').isVisible(), false);
    assert.equal(await native.locator('.Sixlwa_bubble').isVisible(), true);
    assert.equal(await native.locator('.Sixlwa_bubble').innerText(), 'QUESTIONSECOND');
    trace('restore image');
    await panel.getByRole('tab', { name: /^Deleted/ }).click();
    await panel.locator('.recovery button').click(); trace('restore requested'); await settle();
    trace('image restored');
    assert.equal(await native.locator('img').isVisible(), true);
    trace('delete first text');
    await remove('Message [block 0]');
    trace('first text deleted');
    assert.equal(await native.locator('.Sixlwa_bubble').isVisible(), true, 'deleting one merged text must not hide its sibling');
    assert.equal(await native.locator('.Sixlwa_bubble').innerText(), 'SECOND');
    assert.equal(await native.locator('img').isVisible(), true);
    await panel.getByRole('tab', { name: /^Deleted/ }).click();
    await panel.locator('.recovery button').click(); await settle();
    assert.equal(await native.locator('.Sixlwa_bubble').innerText(), 'QUESTIONSECOND');
  });

  await check('History deletion: replacement sequence numbers do not move messages past their later errors', async ({ panel, state, refresh, settle }) => {
    state.sessions.A[0].originSeq = state.sessions.A[0].seq;
    state.sessions.A[0].seq = 50;
    state.events = [{ seq: 20, id: 'event:20', type: 'turn/end', text: 'Later failure', hidden: false }];
    await refresh(); await settle(); await panel.locator('.launch').click();
    const order = await panel.locator('li[data-seq]').evaluateAll(rows => rows.map(row => Number(row.dataset.seq)));
    assert.ok(order.indexOf(50) >= 0 && order.indexOf(50) < order.indexOf(20), 'replacement stays in its original chronological slot');
  });

  await check('History deletion: stale native error controls cannot retarget the new session', async ({ page, chat, state, refresh, settle }) => {
    state.events = [{ seq: 20, id: 'event:20', type: 'turn/end', turn: 15, text: 'Same failure', flowBody: 'turn-error15', hidden: false }];
    await chat.evaluate(node => node.insertAdjacentHTML('beforeend', '<div data-chat-flow-key="8:turn-error15" data-chat-flow-kind="turn-error">Same failure</div>'));
    await refresh(); await settle();
    await chat.getByRole('button', { name: 'Delete this event', exact: true }).evaluate(button => {
      window.view.setCurrent('B');
      // Exercise the retained closure before the scheduled re-decoration can remove it.
      button.click();
    });
    await settle();
    assert.equal(await page.locator('#dsh-context-kit-editor .confirm').evaluate(dialog => dialog.open), false);
    assert.equal(state.commits.length, 0, 'an old event control must not open confirmation or mutate session B');
  });

  await check('History deletion: individual retry attempts do not hide siblings; native deletion removes the whole group', async ({ page, panel, chat, row, state, refresh, settle }) => {
    state.events = [20, 21].map(seq => ({ seq, id: 'event:' + seq, type: 'llm/retry', text: 'Retry ' + seq,
      flowBody: 'model-retryretry-1', hidden: false }));
    await chat.evaluate(node => node.insertAdjacentHTML('beforeend', '<div data-chat-flow-key="11:model-retryretry-1" data-chat-flow-kind="model-retry">Retry attempts</div>'));
    state.mutate = (method, payload) => {
      assert.equal(method, 'contextKit.edit.deleteEvent');
      for (const event of state.events) if (payload.group || event.seq === payload.seq) event.hidden = true;
      return { ok: true };
    };
    await refresh(); await settle(); await panel.locator('.launch').click();
    await row(20).locator('.actions-menu > summary').click();
    await row(20).getByRole('button', { name: 'Delete event', exact: true }).click(); await confirmEdit(page); await settle();
    const retry = chat.locator('[data-chat-flow-kind="model-retry"]');
    assert.equal(await retry.isVisible(), true, 'a surviving sibling attempt keeps the grouped native row visible');
    assert.equal(state.commits[0].group, undefined);
    await panel.locator('header .x').click(); await retry.hover();
    await retry.getByRole('button', { name: 'Delete retry group', exact: true }).click(); await confirmEdit(page); await settle();
    assert.equal(state.commits.at(-1).group, true);
    assert.equal(state.commits.at(-1).seq, 21);
    assert.equal(await retry.isVisible(), false);
  });

  // Live visuals: defects that only appeared in a real DSH page, where the user bubble is a padded,
  // right-aligned block, attachments render beside it, and a person drives the pencil with a mouse.
  // The shared fixture leaves the bubble a bare full-width block, so these cases add the live
  // geometry first and then use the real toolbar: hover the block, press the pencil. Each assertion
  // names the broken shape it guards, so a regression reads as a defect and not as a number.
  const liveGeometry = '.Sixlwa_userRow{display:flex;justify-content:flex-end;align-items:flex-end}.Sixlwa_userStack{align-items:flex-end}'
    + '.Sixlwa_bubble{box-sizing:border-box;width:fit-content;max-width:100%;padding:10px 16px;font:15px/22px system-ui}';
  const overlaps = (a, b) => a.x < b.x + b.width - 1 && a.x + a.width > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1;
  const textRects = (region) => region.evaluate((node) => {
    const rects = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.nodeValue.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(text);
      for (const r of range.getClientRects()) rects.push({ x: r.x, y: r.y, width: r.width, height: r.height });
    }
    return rects;
  });
  const longAnswer = Array.from({ length: 120 }, (_, i) => 'word' + i).join(' ');
  const useLongAnswer = async (chat, state) => {
    const block = state.sessions.A[1].targets[1];
    Object.assign(block, { text: longAnswer, originalText: longAnswer, chars: longAnswer.length });
    state.sessions.A[1].text = longAnswer; state.sessions.A[1].chars = longAnswer.length;
    // Live answers use a 24px line for 15px text, so the glyph box starts below the top of its line.
    await chat.locator('._markdown_kcgor_5').evaluate((n, text) => { n.innerHTML = '<p style="margin:0;font:15px/24px system-ui"></p>'; n.firstChild.textContent = text; }, longAnswer);
  };

  await check('Live visuals: a user bubble edits in place, shows no second editor and cancels without residue', async ({ page, chat, refresh, settle }) => {
    await page.addStyleTag({ content: liveGeometry }); await refresh(); await settle();
    const bubble = chat.locator('.Sixlwa_bubble');
    const resting = await bubble.evaluate((n) => n.getAttribute('style') || '');
    await bubble.hover(); await chat.locator('[data-ctxkit-for="8:0"] button').first().click(); await settle();
    assert.equal(await bubble.getAttribute('contenteditable'), 'plaintext-only', 'the native bubble itself is the editor');
    assert.equal(await page.locator('textarea:visible').count(), 0, 'no second textarea editor may hang beside the original bubble');
    const editor = chat.locator('[data-ctxkit-inline]');
    const ends = await editor.locator('button:visible').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().right));
    assert.ok(ends.length >= 2, 'the compact cancel and save controls are shown');
    const frame = await bubble.boundingBox();
    assert.ok(Math.abs(frame.x + frame.width - Math.max(...ends)) <= 8,
      `the action row ends at the bubble edge, not at the left under it (${frame.x + frame.width} against ${Math.max(...ends)})`);
    await editor.locator('.cancel:visible').click(); await settle();
    assert.equal(await bubble.getAttribute('contenteditable'), null);
    assert.equal(await bubble.evaluate((n) => n.getAttribute('style') || ''), resting, 'cancel restores the bubble inline style, min-width included');
    assert.equal(await bubble.evaluate((n) => n.querySelector('[data-ctxkit-for="8:0"]') !== null), true, 'the toolbar returns into its bubble');
  });

  await check('Live visuals: a message with an attachment still edits in place beside its image', async ({ page, chat, state, refresh, settle }) => {
    await page.addStyleTag({ content: liveGeometry });
    state.sessions.A[0].targets = [target(0, 'image', '', { label: 'Image', editable: false, reason: 'a image block has no editable text', chars: 0 }),
      target(1, 'text', 'QUESTION', { label: 'Message' })];
    await refresh(); await settle();
    const bubble = chat.locator('.Sixlwa_bubble');
    await bubble.hover(); await chat.locator('[data-ctxkit-for="8:1"] button').first().click(); await settle();
    assert.equal(await bubble.getAttribute('contenteditable'), 'plaintext-only', 'attachments render beside the bubble, so the text is still edited in place');
    assert.equal(await page.locator('textarea:visible').count(), 0, 'a message with an image must not fall back to a second editor under the untouched bubble');
    // Case sensitive on purpose: the hidden target picker legitimately lists the image as "unavailable:".
    assert.equal(await chat.getByText(/Unavailable:/).count(), 0, 'an attachment is not a refusal worth a red note under the bubble');
    assert.equal(await chat.locator('[data-message-attachments] img').isVisible(), true, 'the attachment stays visible while its text is edited');
    await chat.locator('[data-ctxkit-inline] .cancel:visible').click(); await settle();
    assert.equal(await bubble.getAttribute('contenteditable'), null);
  });

  await check('Live visuals: an answer holding an image or a button is not rewritten in place, a code banner is', async ({ chat, refresh, settle }) => {
    const markdown = chat.locator('._markdown_kcgor_5');
    const open = async () => { await markdown.hover(); await chat.locator('[data-ctxkit-for="15:2"] button').first().click(); await settle(); };
    for (const [name, html, probe] of [['image', `<p>ANSWER</p>${image}`, 'img'], ['button', '<p>ANSWER</p><button id="inline-action">Run</button>', '#inline-action']]) {
      await markdown.evaluate((n, html) => { n.innerHTML = html; }, html);
      await refresh(); await settle(); await open();
      assert.equal(await markdown.getAttribute('contenteditable'), null, `an inline ${name} must not be rewritten in place`);
      assert.equal(await markdown.locator(probe).count(), 1, `the inline ${name} stays where it was`);
      assert.equal(await chat.locator('[data-ctxkit-inline] textarea:visible').count(), 1, `the ${name} answer is offered a separate editor instead`);
      await chat.locator('[data-ctxkit-inline] .cancel:visible').click(); await settle();
    }
    await markdown.evaluate((n) => {
      n.innerHTML = '<p>ANSWER</p><div class="md-code-block"><div data-code-block-banner><button class="_copyButton_rsn9u_62"><svg aria-hidden="true"></svg>Copy</button></div>'
        + '<div data-code-block-content><pre><code>code example</code></pre></div></div>';
    });
    await refresh(); await settle(); await open();
    assert.equal(await markdown.getAttribute('contenteditable'), 'plaintext-only', 'a verified code banner is decoration, so the answer is edited in place');
  });

  await check('Live visuals: the hover toolbar never covers the text of its block', async ({ page, chat, state, refresh, settle }) => {
    await page.addStyleTag({ content: liveGeometry }); await useLongAnswer(chat, state); await refresh(); await settle();
    for (const [key, region] of [['8:0', '.Sixlwa_bubble'], ['15:2', '._markdown_kcgor_5']]) {
      const block = chat.locator(region); const pin = chat.locator(`[data-ctxkit-for="${key}"]`);
      await block.hover(); await settle();
      assert.equal(await pin.evaluate((n) => getComputedStyle(n).opacity), '1', `${key}: the hovered toolbar is shown`);
      const bar = await pin.boundingBox();
      for (const rect of await textRects(block)) assert.equal(overlaps(bar, rect), false, `${key}: the toolbar covers the end of the first line`);
      assert.ok(bar.y + bar.height <= (await block.boundingBox()).y + 12, `${key}: the toolbar straddles the top edge of its block instead of sitting inside it`);
    }
  });

  await check('Live visuals: on touch the toolbar sits in the flow after the text instead of over it', async ({ page, chat, state, refresh, settle }) => {
    await page.addStyleTag({ content: liveGeometry }); await useLongAnswer(chat, state); await refresh(); await settle();
    for (const [key, region] of [['8:0', '.Sixlwa_bubble'], ['15:2', '._markdown_kcgor_5']]) {
      const block = chat.locator(region); const pin = chat.locator(`[data-ctxkit-for="${key}"]`);
      assert.equal(await pin.evaluate((n) => getComputedStyle(n).position), 'relative', `${key}: a touch toolbar is part of the flow, not an overlay`);
      assert.equal(await pin.evaluate((n) => getComputedStyle(n).opacity), '1', `${key}: there is no hover on touch, so the toolbar is always shown`);
      const bar = await pin.boundingBox();
      for (const rect of await textRects(block)) assert.equal(overlaps(bar, rect), false, `${key}: the always-visible toolbar covers text`);
    }
  }, { width: 390, hasTouch: true });

  await check('Live visuals: row-local delete controls add no resting height to the message', async ({ page, chat, refresh, settle }) => {
    await chat.locator('[data-chat-flow-kind="turn-tail"]').evaluate((n) => n.remove());
    await refresh(); await settle();
    assert.ok(await chat.locator('[data-chat-flow-kind="assistant-step"] [data-ctxkit-delete]:not([data-native-strip])').count() >= 1,
      'without a native action strip the controls fall back to the message body');
    const body = chat.locator('.hWmORq_body');
    const resting = await body.evaluate((n) => n.getBoundingClientRect().height);
    await page.addStyleTag({ content: '[data-ctxkit-delete]{display:none!important}' });
    const bare = await body.evaluate((n) => n.getBoundingClientRect().height);
    assert.ok(Math.abs(resting - bare) <= 1, `invisible delete controls left a blank gap under the message (${resting} against ${bare})`);
  });

  await check('Live visuals: an editor closed with the mouse leaves no open toolbar or ring, keyboard focus still shows both', async ({ page, chat, refresh, settle }) => {
    await page.addStyleTag({ content: liveGeometry }); await refresh(); await settle();
    const bubble = chat.locator('.Sixlwa_bubble'); const pin = chat.locator('[data-ctxkit-for="8:0"]');
    const probe = () => pin.evaluate((n) => ({ opacity: getComputedStyle(n).opacity, ring: getComputedStyle(n.closest('.Sixlwa_bubble')).outlineStyle, focused: n.matches(':focus-within'),
      hover: n.hasAttribute('data-hover'), pointerFocus: n.hasAttribute('data-ctxkit-pointer-focus'), editing: n.hasAttribute('data-editing') }));
    await bubble.hover(); await pin.locator('button').first().click(); await settle();
    await chat.locator('[data-ctxkit-inline] .cancel:visible').click(); await settle();
    await page.mouse.move(2, 2); await settle();
    const closed = await probe();
    assert.equal(closed.focused, true, 'closing the editor returns focus to the pencil');
    assert.equal(closed.opacity, '0', 'a mouse-driven close must not keep the toolbar open until the next click elsewhere ' + JSON.stringify(closed));
    assert.equal(closed.ring, 'none', 'a mouse-driven close must not leave a focus ring around the bubble ' + JSON.stringify(closed));
    await page.locator('#outside-focus').focus(); await page.keyboard.press('Tab'); await settle();
    const keyboard = await probe();
    assert.equal(keyboard.focused, true, 'Tab reaches the toolbar ' + JSON.stringify(keyboard));
    assert.equal(keyboard.opacity, '1', 'keyboard focus shows the toolbar ' + JSON.stringify(keyboard));
    assert.equal(keyboard.ring, 'solid', 'keyboard focus rings the block it will edit ' + JSON.stringify(keyboard));
  });

  await check('Live visuals: deleting a block offers Cancel, not the discard wording', async ({ page, panel, row, state, settle }) => {
    await panel.locator('.launch').click();
    const elements = row(15).locator('details').filter({ has: page.locator('summary', { hasText: 'Individual elements' }) });
    await elements.locator('summary').click();
    await elements.locator('.acts').filter({ hasText: 'Answer [block 2]' }).getByRole('button', { name: 'Delete element', exact: true }).click();
    await panel.locator('dialog.confirm').waitFor({ state: 'visible' });
    assert.equal(await panel.locator('.confirm h3').innerText(), 'Delete answer?');
    assert.equal(await panel.locator('.confirm .keep').innerText(), 'Cancel', 'a deletion is cancelled, not "kept editing"');
    await confirmEdit(page, false); await settle();
    assert.equal(state.commits.length, 0);
  });

  // A turn as the live Chat renders it: the user row, an injected context row, the answer, the
  // process shell and the tail all carry the turn number; the ghost row has no entry at all, like
  // a row of history that was compacted away.
  const contextRow = (key, turn) => `<div data-chat-flow-key="13:input-message${key}" data-chat-flow-kind="context" data-chat-turn="${turn}"><div data-slot="conversation.chat.node"><div>Context injection</div><div data-context-source>model-selection</div></div></div>`;
  const turnShell = (turn) => `<div data-chat-flow-key="12:turn-process${turn}" data-chat-flow-kind="turn-process" data-chat-turn="${turn}"><div data-slot="conversation.chat.node">Completed in 3s</div></div>`;
  const contextEntry = (seq, id, extra = {}) => entry(seq, [target(0, 'text', 'model changed', { label: 'Message' })],
    { type: 'user/message', sourceKind: 'model-selection', id, originId: id, branch: 'durable', turn: undefined, step: undefined, ...extra });
  const visibleFlowRows = (chat) => chat.locator('[data-chat-flow-key]').evaluateAll((nodes) => nodes
    .filter((node) => node.getClientRects().length > 0).map((node) => node.getAttribute('data-chat-flow-key')));

  await check('Live visuals: a deleted turn takes its context rows, process shell and tail with it', async ({ chat, state, refresh, settle }) => {
    const keep = [...state.sessions.A];
    state.sessions.A = [keep[0], contextEntry(9, 'ctx1'), keep[1]];
    state.sessions.A[0].directUser = true; state.sessions.A[0].turn = undefined; state.sessions.A[0].step = undefined;
    await chat.evaluate((flow, html) => {
      flow.querySelector('[data-chat-flow-kind="assistant-step"]').insertAdjacentHTML('beforebegin', html.context);
      flow.querySelector('[data-chat-flow-kind="turn-tail"]').insertAdjacentHTML('beforebegin', html.shell + html.ghost);
      for (const row of flow.querySelectorAll('[data-chat-flow-key]')) row.setAttribute('data-chat-turn', '15');
    }, { context: contextRow('ctx1', 15), shell: turnShell(15), ghost: contextRow('ghost', 15) });
    await refresh(); await settle();
    assert.equal((await visibleFlowRows(chat)).length, 6, 'every row of the turn is visible before the deletion');

    // A context message deleted on its own hides its own row and nothing else: the turn lives on.
    const [user, context, answer] = state.sessions.A;
    state.hidden = [{ ...context, deletedMessage: true, operationId: 'del-ctx' }];
    state.sessions.A = [user, answer];
    state.operations = [{ id: 'del-ctx', kind: 'delete-message', removedIds: ['ctx1'] }];
    await refresh(); await settle();
    const alone = await visibleFlowRows(chat);
    assert.equal(alone.includes('13:input-messagectx1'), false, 'a deleted context message left its row in the Chat');
    assert.equal(alone.includes('14:assistant-step15:1'), true, 'deleting one context message must not touch the answer');
    assert.equal(alone.includes('13:input-messageghost'), true, 'a row nobody deleted stays while its turn lives');

    // Deleting the whole turn: the context row, the unmatched row and both shells go with it.
    state.hidden = [user, context, answer].map((item) => ({ ...item, deletedTurn: true, operationId: 'del-turn' }));
    state.sessions.A = [];
    state.operations = [{ id: 'del-turn', kind: 'delete-turn', turn: 15, removedIds: ['u1', 'ctx1', 'a15'] }];
    await refresh(); await settle();
    assert.deepEqual(await visibleFlowRows(chat), [], 'a deleted turn left rows behind: ' + JSON.stringify(await visibleFlowRows(chat)));

    // Restoring brings the whole turn back, the unmatched row included.
    state.hidden = []; state.sessions.A = [user, context, answer]; state.operations = [];
    await refresh(); await settle();
    assert.equal((await visibleFlowRows(chat)).length, 6, 'restoring the turn did not bring every row back');
  });

  // Rows that carry no text of their own in Chat: an injected context row and a tool row. Both used to
  // have no edit button and, for context, no delete either, so most of a long session could only be
  // changed from the drawer.
  const toolRow = (callId, turn) => `<div data-chat-flow-key="18:tool-call${callId}" data-chat-flow-kind="tool-call" data-chat-turn="${turn}"><div data-slot="conversation.chat.node">Tool invocation</div></div>`;
  const toolResult = (seq, id) => entry(seq, [target(0, 'text', 'TOOL OUTPUT ' + id, { label: 'Tool result' })],
    { type: 'tool/result', id, originId: id, turn: 15, step: 1, branch: 'durable' });
  const callTarget = target(4, 'tool-call', '{"command":"echo"}', { label: 'Tool call', toolCallId: 'call-4' });

  await check('Live visuals: context and tool rows carry edit and delete controls in the chat', async ({ page, panel, chat, row, state, refresh, settle }) => {
    const [user, answer] = state.sessions.A;
    answer.targets.push(callTarget);
    state.sessions.A = [user, contextEntry(9, 'ctx1'), answer, toolResult(18, 'tool1')];
    state.mutate = () => ({ ok: true });
    await chat.evaluate((flow, html) => {
      flow.querySelector('[data-chat-flow-kind="assistant-step"]').insertAdjacentHTML('beforebegin', html.context);
      flow.querySelector('[data-chat-flow-kind="turn-tail"]').insertAdjacentHTML('beforebegin', html.tool);
    }, { context: contextRow('ctx1', 15), tool: toolRow('call-4', 15) });
    await refresh(); await settle();
    const context = chat.locator('[data-chat-flow-kind="context"]'); const tool = chat.locator('[data-chat-flow-kind="tool-call"]');
    const names = (locator) => locator.locator('[data-ctxkit-tool-action] button').evaluateAll((buttons) => buttons.map((button) => button.title));
    assert.deepEqual(await names(context), ['Edit message', 'Delete this user message'], 'an injected context row must offer edit and delete');
    assert.deepEqual(await names(tool), ['Edit tool call', 'Edit tool result', 'Delete tool call and result', 'Delete everything after this tool interaction'],
      'a tool row must offer edit for its call and its result next to its deletes');
    const opacity = (locator) => locator.locator('[data-ctxkit-tool-action]').evaluate((host) => getComputedStyle(host).opacity);
    await page.mouse.move(2, 2);
    assert.equal(await opacity(context), '0', 'the row toolbar must stay out of sight until the row is hovered');
    await context.hover(); await page.waitForTimeout(300);
    assert.equal(await opacity(context), '1', 'hovering the row must reveal its toolbar');
    const inside = await context.evaluate((node) => { const a = node.getBoundingClientRect(), b = node.querySelector('[data-ctxkit-tool-action]').getBoundingClientRect();
      return b.top >= a.top - 1 && b.right <= a.right + 1 && b.left >= a.left; });
    assert.equal(inside, true, 'the row toolbar must sit inside its row, not float away from it');

    // Edit opens the exact envelope in the drawer, never a neighbour at the same turn and step.
    await context.hover(); await context.getByRole('button', { name: 'Edit message', exact: true }).click(); await settle();
    assert.equal(await row(9).locator('textarea').isVisible(), true, 'Edit message opened a different row');
    await panel.locator('header .x').click(); await settle();
    await tool.hover(); await tool.getByRole('button', { name: 'Edit tool call', exact: true }).click(); await settle();
    assert.equal(await row(15).locator('textarea').isVisible(), true, 'Edit tool call must open the assistant message that made the call');
    await panel.locator('header .x').click(); await settle();
    await tool.hover(); await tool.getByRole('button', { name: 'Edit tool result', exact: true }).click(); await settle();
    assert.equal(await row(18).locator('textarea').isVisible(), true, 'Edit tool result must open the result, not the assistant at the same step');
    await panel.locator('header .x').click(); await settle();

    // Delete asks first, names the message and leaves it alone on Cancel.
    await context.hover(); await context.getByRole('button', { name: 'Delete this user message', exact: true }).click();
    await panel.locator('dialog.confirm').waitFor({ state: 'visible' });
    assert.equal(await panel.locator('.confirm h3').innerText(), 'Delete this user message?');
    await confirmEdit(page, false); await settle();
    assert.equal(state.commits.length, 0, 'cancelling the confirmation must not delete anything');
    await context.hover(); await context.getByRole('button', { name: 'Delete this user message', exact: true }).click();
    await confirmEdit(page); await settle();
    assert.ok(state.requests.some((r) => r.method === 'contextKit.edit.deleteMessage' && r.payload.seq === 9 && r.payload.id === 'ctx1'),
      'the confirmed deletion must name the exact context envelope');

    // Two results at one step cannot be told apart, so no result edit is offered at all.
    state.sessions.A = [user, contextEntry(9, 'ctx1'), answer, toolResult(18, 'tool1'), toolResult(19, 'tool2')];
    await refresh(); await settle();
    assert.equal((await names(tool)).includes('Edit tool result'), false, 'a result must never be paired by guess');
    assert.equal((await names(tool)).includes('Edit tool call'), true, 'the call itself stays editable without a result');
  });

  await check('Live visuals: on touch the context and tool row toolbars stay whole, visible and inside their rows', async ({ chat, state, refresh, settle }) => {
    const [user, answer] = state.sessions.A;
    answer.targets.push(callTarget);
    state.sessions.A = [user, contextEntry(9, 'ctx1'), answer, toolResult(18, 'tool1')];
    await chat.evaluate((flow, html) => {
      flow.querySelector('[data-chat-flow-kind="assistant-step"]').insertAdjacentHTML('beforebegin', html.context);
      flow.querySelector('[data-chat-flow-kind="turn-tail"]').insertAdjacentHTML('beforebegin', html.tool);
    }, { context: contextRow('ctx1', 15), tool: toolRow('call-4', 15) });
    await refresh(); await settle();
    for (const kind of ['context', 'tool-call']) {
      const probe = await chat.locator(`[data-chat-flow-kind="${kind}"]`).evaluate((node) => {
        const host = node.querySelector('[data-ctxkit-tool-action]'); const row = node.getBoundingClientRect(); const bar = host.getBoundingClientRect();
        return { position: getComputedStyle(host).position, opacity: getComputedStyle(host).opacity, height: Math.round(bar.height),
          inside: bar.top >= row.top - 1 && bar.bottom <= row.bottom + 1 && bar.left >= row.left - 1 && bar.right <= row.right + 1 };
      });
      assert.equal(probe.position, 'relative', `${kind}: a touch toolbar sits in the flow of its row: ${JSON.stringify(probe)}`);
      assert.equal(probe.opacity, '1', `${kind}: there is no hover on touch, so the row toolbar is always shown`);
      assert.ok(probe.height >= 44, `${kind}: a touch toolbar keeps its 44px height instead of being clipped by a 24px row: ${JSON.stringify(probe)}`);
      assert.equal(probe.inside, true, `${kind}: the touch toolbar must stay inside its row: ${JSON.stringify(probe)}`);
    }
  }, { width: 390, hasTouch: true });

  // Restore: no "as it was" next to "as it is", and no restore without seeing what comes back.
  const editAnswer = (state) => {
    Object.assign(state.sessions.A[1].targets[1], { text: 'EFFECTIVE', chars: 9, edited: true, changed: true, editStatus: 'applied' });
    Object.assign(state.sessions.A[1], { text: 'EFFECTIVE', chars: 9, edited: true, changed: true, editStatus: 'applied' });
  };
  // The restore dialog lives in the panel root. It must show the original and apply nothing until the accept button.
  // A restore that skips the dialog must read as an assertion, not as a timeout.
  const dialogAfter = async (page, state, commits, label) => {
    const dialog = page.locator('#dsh-context-kit-editor .confirm');
    const asked = await dialog.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
    assert.equal(asked, true, `${label}: the restore did not ask for confirmation (${state.commits.length - commits} commit(s) sent)`);
    return dialog;
  };
  const restoreDialog = async (page, state, trigger, original, label) => {
    const commits = state.commits.length;
    await trigger();
    const dialog = await dialogAfter(page, state, commits, label);
    assert.equal(await dialog.locator('.original').innerText(), original, `${label}: the dialog does not show the original it brings back`);
    assert.equal(await dialog.locator('.original').isVisible(), true, `${label}: the original is hidden in the dialog`);
    assert.equal(await dialog.locator('.accept').innerText(), 'Restore original');
    assert.equal(state.commits.length, commits, `${label}: the restore was sent before it was confirmed`);
    await dialog.locator('.keep').click();
    assert.equal(await dialog.isVisible(), false, `${label}: cancel leaves the dialog open`);
    assert.equal(state.commits.length, commits, `${label}: cancelling the dialog still restored the original`);
    await trigger();
    await dialogAfter(page, state, commits, label);
    await dialog.locator('.accept').click();
    return commits;
  };

  await check('Live visuals: an edit the Chat layout cannot paint shows only Restore, never the edited text beside the original', async ({ page, chat, state, refresh, settle }) => {
    const markdown = chat.locator('._markdown_kcgor_5');
    await markdown.evaluate((n) => { n.innerHTML = '<p>ANSWER</p><button id="inline-action">Run</button>'; });
    editAnswer(state);
    await refresh(); await settle();
    const projection = chat.locator('[data-ctxkit-projection="2"]');
    assert.equal(await projection.count(), 1, 'an edited answer in an unknown layout keeps a marker');
    const shown = await projection.evaluate((host) => [...host.shadowRoot.children].filter((node) => node.tagName !== 'STYLE').map((node) => node.textContent.trim()));
    assert.deepEqual(shown, ['Restore original answer'], 'the fallback must show a Restore button and nothing of the original or the edited text: ' + JSON.stringify(shown));
    assert.equal(await markdown.locator('p').innerText(), 'ANSWER', 'the host display of the original stays untouched');
    const commits = await restoreDialog(page, state, () => projection.getByRole('button', { name: 'Restore original answer', exact: true }).click(), 'ANSWER', 'chat fallback');
    await settle();
    assert.equal(state.commits.length, commits + 1, 'the confirmed restore is sent once');
    assert.equal(state.commits.at(-1).restore, true);
    assert.equal(state.commits.at(-1).block, 2);
    assert.equal(state.commits.at(-1).expected, 'EFFECTIVE');
  });

  await check('Live visuals: restoring from the toolbar or the editor shows the original and waits for confirmation', async ({ page, chat, state, refresh, settle }) => {
    const markdown = chat.locator('._markdown_kcgor_5');
    editAnswer(state);
    await refresh(); await settle();
    assert.equal(await markdown.innerText(), 'EFFECTIVE', 'an edit the layout can paint replaces the original text in place');
    assert.deepEqual(await chat.locator('[data-ctxkit-projection]').evaluateAll((hosts) => hosts.flatMap((host) => [...host.shadowRoot.children]
      .filter((node) => node.tagName !== 'STYLE').map((node) => node.textContent.trim()))), [], 'an edit painted in place needs no second copy beside it');
    const pin = chat.locator('[data-ctxkit-for="15:2"]');
    const commits = await restoreDialog(page, state, async () => { await markdown.hover(); await pin.locator('button[title="Restore original answer"]').click(); }, 'ANSWER', 'toolbar');
    await settle();
    assert.equal(state.commits.length, commits + 1, 'the confirmed toolbar restore is sent once');
    assert.equal(state.commits.at(-1).restore, true);
    assert.equal(state.commits.at(-1).expected, 'EFFECTIVE');
    // The editor Restore button asks through the same dialog, with the original in it.
    editAnswer(state);
    await refresh(); await settle();
    await markdown.hover(); await pin.locator('button').first().click(); await settle();
    const inline = chat.locator('[data-ctxkit-inline]');
    const before = state.commits.length;
    await inline.locator('.restore').click();
    const dialog = await dialogAfter(page, state, before, 'editor');
    assert.equal(await dialog.locator('.original').innerText(), 'ANSWER', 'the editor restore dialog does not show the original');
    await dialog.locator('.keep').click();
    assert.equal(state.commits.length, before, 'the editor restore was sent without confirmation');
    await inline.locator('.cancel:visible').click(); await settle();
  });

  // One assistant step as the live Chat draws it when the thinking is split from the answer: a row
  // of its own for the expanded Think and a row for the answer, sharing one node key. `box` is the
  // inline style of an optional wrapper around the Think, such as the overflow box of a folded group.
  const insertSplitStep = (chat, turn, thinking, answer, box = '') => {
    const node = `14:assistant-step${turn}:1`;
    const row = (part, key, inner) => `<div data-chat-flow-key='${key}' data-chat-node-key="${node}" data-chat-flow-kind="assistant-step" data-chat-group-part="${part}" data-chat-turn="${turn}"><div data-slot="conversation.chat.node" style="display:contents"><div class="hWmORq_root"><div class="hWmORq_body">${inner}</div></div></div></div>`;
    const think = `<div data-variant="think" data-state="ok" data-expanded><div role="button" tabindex="0" data-fold aria-expanded="true">Think</div><div class="lcKema_thinkBody">${thinking}</div></div>`;
    const html = row('reasoning', JSON.stringify([node, 'reasoning']), box ? `<div class="O_Ebla_body" style="${box}">${think}</div>` : think)
      + row('response', node, `<div class="_markdown_kcgor_5"><p>${answer}</p></div>`);
    return chat.evaluate((flow, markup) => flow.querySelector('[data-slot="conversation.chat.flow"]').insertAdjacentHTML('beforeend', markup), html);
  };

  await check('Live visuals: an edited signed thinking keeps its toolbar in the Think row, not in the answer row', async ({ page, chat, state, refresh, settle }) => {
    // The wire replays an edited signed thinking as a text block, while the Chat still draws the raw
    // log: a Think in its own reasoning row and the answer in a response row. The first toolbar
    // belongs to the Think, the second to the answer, whatever kind the wire reports.
    const edited = 'EDITED THINKING\nsecond line';
    state.sessions.A.push(entry(19, [
      target(0, 'text', edited, { nativeKind: 'reasoning', label: 'Thinking', originalText: 'ORIGINAL THINKING', signed: true, edited: true, changed: true, editStatus: 'applied' }),
      target(1, 'text', 'ANSWER 19')
    ]));
    await insertSplitStep(chat, 19, 'ORIGINAL THINKING\nsecond line', 'ANSWER 19');
    await refresh(); await settle();
    const seen = await chat.evaluate((flow) => Object.fromEntries([...flow.querySelectorAll('[data-chat-turn="19"]')].map((row) => [row.getAttribute('data-chat-group-part'),
      [...row.querySelectorAll('[data-ctxkit-for]')].map((pin) => pin.getAttribute('data-ctxkit-for'))])));
    assert.deepEqual(seen, { reasoning: ['19:0'], response: ['19:1'] },
      'the edited thinking must keep its toolbar in the row that draws the Think, and the answer its own: ' + JSON.stringify(seen));
    const think = chat.locator('[data-chat-group-part="reasoning"] [data-variant="think"]');
    const pin = chat.locator('[data-ctxkit-for="19:0"]');
    await think.locator('.lcKema_thinkBody').hover(); await settle();
    assert.equal(await pin.evaluate((n) => getComputedStyle(n).opacity), '1', 'the hovered Think shows its toolbar');
    const titles = await pin.evaluate((n) => [...n.shadowRoot.querySelectorAll('button')].map((button) => button.title));
    assert.ok(titles.some((title) => title.startsWith('Edit thinking')), 'the Think toolbar edits a thinking, not an answer: ' + JSON.stringify(titles));
    assert.ok(titles.includes('Delete thinking'), 'the Think toolbar deletes the thinking: ' + JSON.stringify(titles));
    const frame = await think.boundingBox(); const bar = await pin.boundingBox();
    assert.ok(bar.width > 0 && bar.height > 0, 'the Think toolbar has a real size, it is not a zero rectangle');
    assert.ok(bar.x >= frame.x - 1 && bar.x + bar.width <= frame.x + frame.width + 1 && bar.y >= frame.y - 30 && bar.y <= frame.y + frame.height,
      'the Think toolbar sits on its Think, not at the answer row: ' + JSON.stringify({ bar, frame }));
    for (const rect of await textRects(think.locator('.lcKema_thinkBody'))) assert.equal(overlaps(bar, rect), false, 'the Think toolbar covers the thinking text');
    assert.equal(await think.locator('.lcKema_thinkBody').innerText(), edited, 'the Think shows the text the model receives, not the original beside it');
    assert.equal(await chat.locator('[data-chat-group-part="response"] ._markdown_kcgor_5').innerText(), 'ANSWER 19', 'the answer is untouched by the thinking edit');
  });

  await check('Live visuals: the toolbar of a Think flush with a clipping group body is cut off by nothing', async ({ chat, state, refresh, settle }) => {
    // The first Think of a folded group sits at the very top of the group body, which clips its
    // overflow. A toolbar floated above the Think was cut down to a few pixels there, so the reader
    // saw no Edit and no Delete on the Think at all.
    state.sessions.A.push(entry(20, [target(0, 'reasoning', 'FIRST THOUGHT\nsecond line'), target(1, 'text', 'ANSWER 20')]));
    await insertSplitStep(chat, 20, 'FIRST THOUGHT\nsecond line', 'ANSWER 20', 'overflow:auto');
    await refresh(); await settle();
    const think = chat.locator('[data-chat-turn="20"] [data-variant="think"]');
    const box = chat.locator('[data-chat-turn="20"] .O_Ebla_body');
    const pin = chat.locator('[data-ctxkit-for="20:0"]');
    await think.locator('.lcKema_thinkBody').hover(); await settle();
    assert.equal(await pin.evaluate((n) => getComputedStyle(n).opacity), '1', 'the hovered Think shows its toolbar');
    const bar = await pin.boundingBox(); const clip = await box.boundingBox();
    assert.ok(bar.y >= clip.y - 0.5 && bar.y + bar.height <= clip.y + clip.height + 0.5 && bar.x >= clip.x - 0.5 && bar.x + bar.width <= clip.x + clip.width + 0.5,
      'the clipping group body cuts the Think toolbar: ' + JSON.stringify({ bar, clip }));
    const label = await think.locator('[data-fold]').evaluate((n) => { const range = document.createRange(); range.selectNodeContents(n.firstChild);
      const r = range.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    assert.equal(overlaps(bar, label), false, 'the Think toolbar covers the Think label');
    // Moved out of the group, the same block floats its toolbar over its top edge again.
    await box.evaluate((n) => { n.style.overflow = 'visible'; n.style.paddingTop = '40px'; });
    await chat.locator('._markdown_kcgor_5').first().hover(); await think.locator('.lcKema_thinkBody').hover(); await settle();
    const roomy = await pin.boundingBox(); const frame = await think.boundingBox();
    assert.ok(roomy.y < frame.y, 'a block with room above it still floats its toolbar over its top edge: ' + JSON.stringify({ roomy, frame }));
  });

  // Falsification: a guard that cannot fail guards nothing. Each row serves the panel with one known
  // defect put back and expects the matching case above to reject with an assertion. A timeout or a
  // crash does not count, because that would mean the case only broke, not that it saw the defect.
  const shipped = createPanelScript('/ctxkit.edit');
  const brokenShapes = [
    ['the second textarea editor is visible again', ['a user bubble edits in place', 'a message with an attachment still edits in place'],
      (script) => script.replace('.meta,.row>.acts,textarea{display:none}', '.meta,.row>.acts{display:none}')],
    ['the bubble keeps a leaked min-width', ['a user bubble edits in place'],
      (script) => script.replace("'width', 'min-width', 'max-width', 'resize'", "'width', 'max-width', 'resize'")],
    ['the action row is shrink-wrapped to the left', ['a user bubble edits in place'],
      (script) => script.replace(':host{display:block;flex:1 1 auto;width:100%;max-width:100%;min-width:0}', ':host{display:block;max-width:100%;min-width:0}')],
    ['a message with an attachment falls back to a second editor', ['a message with an attachment still edits in place'],
      (script) => script.replace('bubbleTargets.length === 1 ? containers[0] : null', 'targets.length === 1 ? containers[0] : null')],
    ['the red unavailable note returns under the bubble', ['a message with an attachment still edits in place'],
      (script) => script.replace("const refused = unavailable.filter((target) => !['image', 'file'].includes(target.kind));", 'const refused = unavailable;')
        .replaceAll("row.querySelector(':scope > .why')?.remove();", '')],
    ['an inline image or button no longer blocks in-place editing', ['an answer holding an image or a button'],
      (script) => script.replace("?.closest('.md-code-block')) return false;", "?.closest('.md-code-block') !== null) return false;")],
    ['the toolbar is not lifted above its block', ['the hover toolbar never covers the text of its block'],
      (script) => script.replace('const baseLift = 28 - Math.min(10, Math.max(2, padding));', 'const baseLift = 0;')],
    ['a clipping group body cuts the toolbar of the first Think', ['the toolbar of a Think flush with a clipping group body'],
      (script) => script.replace("pin.style.setProperty('--ctxkit-lift', room + 'px');", "pin.style.setProperty('--ctxkit-lift', baseLift + 'px');")],
    ['the touch toolbar overlays the text again', ['on touch the toolbar sits in the flow after the text'],
      (script) => script.replace(':host([data-ctxkit-pencil]:not([data-editing]))', ':host([data-ctxkit-never]:not([data-editing]))')],
    ['row-local delete controls reserve resting height', ['row-local delete controls add no resting height'],
      (script) => script.replace('margin: calc(4px - var(--ctxkit-gap, 0px)) 0 -32px !important;', 'margin: 0 !important;')],
    ['an editor closed with the mouse keeps its hover mark', ['an editor closed with the mouse'],
      (script) => script.replace("pin.removeAttribute('data-editing'); pin.removeAttribute('data-hover'); }", "pin.removeAttribute('data-editing'); }")
        .replace(/(still over it\.)\s*pin\.removeAttribute\('data-hover'\);/, '$1')],
    ['a pointer-focused pencil keeps the toolbar and ring open', ['an editor closed with the mouse'],
      (script) => script.replaceAll(":focus-within:not([' + POINTER_FOCUS_ATTR + '])", ':focus-within')],
    ['a deleted context message keeps its Chat row', ['a deleted turn takes its context rows'],
      (script) => script.replace("['user', 'steering', 'context'].includes(node.getAttribute('data-chat-flow-kind'))", "['user', 'steering'].includes(node.getAttribute('data-chat-flow-kind'))")],
    ['a row without an entry survives its deleted turn', ['a deleted turn takes its context rows'],
      (script) => script.replace('return !isShell(node) && !running(node);', 'return false;')],
    ['a context row gets no controls', ['context and tool rows carry edit and delete controls'],
      (script) => script.replace("if (kind === 'context') {", "if (kind === 'context-never') {")],
    ['a tool result is paired by guess', ['context and tool rows carry edit and delete controls'],
      (script) => script.replace('if (results.length !== 1) return undefined;', 'if (results.length < 1) return undefined;')],
    ['the result edit opens the call instead', ['context and tool rows carry edit and delete controls'],
      (script) => script.replace('openInPanel(control.result.entry.seq, control.result.at)', 'openInPanel(control.owner.seq, control.result.at)')],
    ['the context edit opens a different row', ['context and tool rows carry edit and delete controls'],
      (script) => script.replace('openInPanel(contextControl.entry.seq, part.at)', 'openInPanel(0, part.at)')],
    ['the touch row toolbar floats over a collapsed row and is clipped', ['on touch the context and tool row toolbars'],
      (script) => script.replace("+ '@media (hover: none), (pointer: coarse) { :host { position: relative; inset: auto; margin-left: auto; background: transparent; box-shadow: none; } }';", ';')],
    ['the Chat fallback paints the edited text beside the original', ['an edit the Chat layout cannot paint shows only Restore'],
      (script) => script.replace('if (item.text !== null && !inPlace && !item.fallback) {', 'if (item.text !== null && !inPlace) {')],
    ['the Chat fallback loses its Restore button', ['an edit the Chat layout cannot paint shows only Restore'],
      (script) => script.replace('      if (restorable) {', '      if (restorable && false) {')],
    ['a restore is applied at the first click', ['an edit the Chat layout cannot paint shows only Restore', 'restoring from the toolbar or the editor shows the original'],
      (script) => script.replace("askRestore(target, () => void mutateHistory('contextKit.edit.commit', payload, control, 'Original ' + labelOf(target) + ' restored.'));",
        "void mutateHistory('contextKit.edit.commit', payload, control, 'Original ' + labelOf(target) + ' restored.');")],
    ['the restore dialog does not show the original', ['an edit the Chat layout cannot paint shows only Restore', 'restoring from the toolbar or the editor shows the original'],
      (script) => script.replace("'Restore original', accept, 'Cancel', target.originalText);", "'Restore original', accept, 'Cancel');")],
    ['the block deletion dialog offers the discard wording', ['deleting a block offers Cancel'],
      (script) => script.replace(/(Block deleted\. Restore it from Deleted history\.'\);\s*\}), 'Cancel'\);/, '$1);')],
    ['an edited signed thinking is placed by its wire kind, so its toolbar lands in the answer row', ['an edited signed thinking keeps its toolbar in the Think row'],
      (script) => script.replace("const seatKind = (target) => (typeof target.nativeKind === 'string' ? target.nativeKind : target.kind);", 'const seatKind = (target) => target.kind;')]
  ];
  for (const [label, fragments, mutate] of brokenShapes) {
    const mutated = mutate(shipped);
    assert.notEqual(mutated, shipped, `the "${label}" mutation no longer matches the panel source`);
    for (const fragment of fragments) {
      const positive = [...registered].find(([key]) => key.startsWith('Live visuals:') && key.includes(fragment))?.[1];
      assert.ok(positive, `no live visuals case matches "${fragment}"`);
      await check(`Live visuals falsification: ${label} fails "${fragment}"`, async (context) => {
        let seen;
        try { await positive.run(context); } catch (error) { seen = error; }
        assert.ok(seen instanceof assert.AssertionError,
          `the case must see the defect "${label}" as an assertion, not ${seen ? 'as ' + (seen.stack || seen) : 'pass'}`);
        // EDITOR_SHOW_FALSIFIED=1 prints what each guard saw, to confirm it fails for the intended reason.
        if (process.env.EDITOR_SHOW_FALSIFIED) console.log(`    sees: ${String(seen.message).split('\n')[0]}`);
      }, { ...positive.options, panelScript: mutated });
    }
  }

  await check('Lifecycle: replacing and disposing the inline panel leaves no stale page hooks', async ({ page, panel, chat, settle, state }) => {
    await settle();
    const before = await page.evaluate(() => ({
      observers: window.ctxkitObserverRecords(), listeners: window.ctxkitListenerCounts()
    }));
    const oldPanelObserver = before.observers.filter(record => record.body && record.active).at(-1);
    assert.ok(oldPanelObserver, 'the first panel must own a body observer');
    assert.deepEqual(before.listeners, { focus: 1, 'dsh-context-kit:session': 1, beforeunload: 1 });
    const requests = state.requests.length;
    await chat.locator('[data-chat-flow-key]').first().evaluate(node => node.setAttribute('data-chat-flow-key', '13:input-messageu1-replaced'));
    await page.addScriptTag({ type: 'module', content: createPanelScript('/ctxkit.edit') });
    await settle();
    const replaced = await page.evaluate(oldId => ({
      observers: window.ctxkitObserverRecords(), listeners: window.ctxkitListenerCounts(),
      old: window.ctxkitObserverRecords().find(record => record.id === oldId),
      launches: [...document.querySelectorAll('#dsh-context-kit-editor')]
        .filter(host => host.shadowRoot?.querySelectorAll('.launch').length === 1).length
    }), oldPanelObserver.id);
    assert.equal(replaced.old.active, false, 'the first panel observer must be disconnected');
    assert.equal(replaced.observers.filter(record => record.body && record.active).length,
      before.observers.filter(record => record.body && record.active).length, 'replacement must not accumulate body observers');
    assert.deepEqual(replaced.listeners, before.listeners, 'replacement must not accumulate global listeners');
    assert.equal(replaced.launches, 1, 'replacement must leave exactly one owned host and launch button');
    assert.equal(state.requests.length, requests + 1, 'a stale scheduled refresh must not survive replacement');
    await page.evaluate(() => {
      document.body.append(document.createElement('aside')).className = 'post-replacement-probe';
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new CustomEvent('dsh-context-kit:session'));
    });
    await settle();
    const probed = await page.evaluate(oldId => window.ctxkitObserverRecords().find(record => record.id === oldId), oldPanelObserver.id);
    assert.equal(probed.active, false);
    assert.equal(probed.calls, replaced.old.calls, 'the disconnected observer must not see post-replacement shell mutations');
    await page.evaluate(() => {
      const lifecycle = window.__DSH_CONTEXT_KIT_EDITOR_LIFECYCLE__;
      lifecycle.dispose(); lifecycle.dispose();
      document.body.append(document.createElement('aside')).className = 'shell-owned';
    });
    await settle();
    const disposed = await page.evaluate(() => ({
      observers: window.ctxkitObserverRecords(), listeners: window.ctxkitListenerCounts(),
      hosts: document.querySelectorAll('#dsh-context-kit-editor').length,
      pencils: document.querySelectorAll('[data-ctxkit-pencil]').length,
      projections: document.querySelectorAll('[data-ctxkit-projection]').length,
      affordance: document.querySelectorAll('style[data-ctxkit-affordance]').length,
      shell: document.querySelectorAll('aside.shell-owned').length
    }));
    assert.equal(disposed.observers.filter(record => record.body && record.active).length, 1, 'only the client body observer may remain');
    assert.deepEqual(disposed.listeners, { focus: 0, 'dsh-context-kit:session': 0, beforeunload: 0 });
    assert.deepEqual({ hosts: disposed.hosts, pencils: disposed.pencils, projections: disposed.projections, affordance: disposed.affordance },
      { hosts: 0, pencils: 0, projections: 0, affordance: 0 });
    assert.equal(disposed.shell, 1, 'panel teardown must not remove shell-owned nodes or classes');
    assert.ok(await chat.locator('.Sixlwa_bubble.extra').count(), 'shell-owned message classes must survive teardown');
    assert.equal(await panel.count(), 0);
  });
  await check('Lifecycle: client disposer restores exact pin and projection DOM twice', async ({ page, chat, state, refresh, settle }) => {
    await page.evaluate(() => window.disposeClient());
    const answer = state.sessions.A[1].targets.find(item => item.kind === 'text');
    Object.assign(answer, { text: 'ANSWER EDITED', edited: true, changed: true, editStatus: 'applied' });
    Object.assign(state.sessions.A[1], { text: answer.text, edited: true, changed: true, editStatus: 'applied' });
    await refresh(); await settle();
    await chat.evaluate(root => {
      const settings = [
        ['15:0', '[data-variant="think"]', 'position:absolute;top:3px'],
        ['15:2', '._markdown_kcgor_5', 'margin-bottom:-12px']
      ];
      const pins = settings.map(([key, selector, style], index) => {
        const pin = root.querySelector(`[data-ctxkit-for="${key}"]`);
        const anchor = root.querySelector(selector);
        pin.shadowRoot.querySelectorAll('[data-bottom-actions]').forEach(node => node.remove());
        const cleanup = () => { pin.dataset.shellCleanup = String(index); };
        pin.cleanup = cleanup;
        pin.setAttribute('style', style);
        if (index === 0) anchor.append(pin); else anchor.before(pin);
        return { pin, parent: pin.parentNode, next: pin.nextSibling, style: pin.getAttribute('style'), cleanup };
      });
      const host = root.querySelector('[data-ctxkit-projection]');
      const shadow = host.shadowRoot;
      shadow.querySelectorAll('[data-copy-icons]').forEach(node => node.remove());
      const button = shadow.querySelector('button[aria-label^="Copy effective "]');
      button.setAttribute('class', 'shell-copy retained');
      button.setAttribute('title', 'Shell title');
      button.setAttribute('data-copy-state', 'shell');
      const text = document.createTextNode('Shell copy');
      const detail = document.createElement('em'); detail.className = 'shell-detail'; detail.textContent = ' detail';
      button.replaceChildren(text, detail);
      window.clientCleanupBaseline = {
        pins, host, button, children: [...button.childNodes],
        className: button.getAttribute('class'), title: button.getAttribute('title'), state: button.getAttribute('data-copy-state')
      };
    });
    await page.evaluate(() => window.mountClient()); await settle();
    const decorated = await page.evaluate(() => {
      const baseline = window.clientCleanupBaseline;
      return {
        moved: baseline.pins.every(({ pin }) => pin.anchor?.nextElementSibling === pin),
        pinStyles: baseline.pins.every(({ pin }) => pin.shadowRoot.querySelectorAll('[data-bottom-actions]').length === 1),
        copyStyle: baseline.host.shadowRoot.querySelectorAll('[data-copy-icons]').length,
        copyClass: baseline.button.classList.contains('ctxkit-copy')
      };
    });
    assert.deepEqual(decorated, { moved: true, pinStyles: true, copyStyle: 1, copyClass: true });
    await page.evaluate(() => { window.disposeClient(); window.disposeClient(); });
    const restored = await page.evaluate(() => {
      const baseline = window.clientCleanupBaseline;
      return {
        pins: baseline.pins.every(record => record.pin.parentNode === record.parent && record.pin.nextSibling === record.next
          && record.pin.getAttribute('style') === record.style && record.pin.cleanup === record.cleanup
          && record.pin.shadowRoot.querySelector('[data-bottom-actions]') === null),
        children: baseline.children.length === baseline.button.childNodes.length
          && baseline.children.every((node, index) => baseline.button.childNodes[index] === node),
        className: baseline.button.getAttribute('class'), title: baseline.button.getAttribute('title'),
        state: baseline.button.getAttribute('data-copy-state'),
        copyStyles: baseline.host.shadowRoot.querySelectorAll('[data-copy-icons]').length,
        shellClass: baseline.button.classList.contains('retained')
      };
    });
    assert.deepEqual(restored, { pins: true, children: true, className: 'shell-copy retained', title: 'Shell title',
      state: 'shell', copyStyles: 0, shellClass: true });
    await page.evaluate(() => window.mountClient()); await settle();
    assert.equal(await page.evaluate(() => window.clientCleanupBaseline.button.classList.contains('ctxkit-copy')), true,
      'client behavior must still work after an idempotent cleanup and remount');
  });
  await check('Lifecycle: detached client pin is released without reinsertion', async ({ page, chat, settle }) => {
    await settle();
    await chat.evaluate(root => {
      const pin = root.querySelector('[data-ctxkit-for="15:2"]');
      if (!pin?.shadowRoot.querySelector('[data-bottom-actions]')) throw new Error('client did not decorate the pin');
      window.detachedClientPin = pin;
      pin.remove();
    });
    await settle();
    assert.deepEqual(await page.evaluate(() => ({
      connected: window.detachedClientPin.isConnected,
      parent: window.detachedClientPin.parentNode,
      bottomActions: window.detachedClientPin.shadowRoot.querySelectorAll('[data-bottom-actions]').length
    })), { connected: false, parent: null, bottomActions: 0 });
    await page.evaluate(() => window.disposeClient());
    assert.deepEqual(await page.evaluate(() => ({
      connected: window.detachedClientPin.isConnected,
      parent: window.detachedClientPin.parentNode,
      bottomActions: window.detachedClientPin.shadowRoot.querySelectorAll('[data-bottom-actions]').length
    })), { connected: false, parent: null, bottomActions: 0 });
  });
  await check('Lifecycle: native pin retake survives client placement and disposal', async ({ page, chat, settle }) => {
    await settle();
    await chat.evaluate(root => {
      const pin = root.querySelector('[data-ctxkit-for="15:2"]');
      const row = pin.closest('[data-chat-flow-key]');
      const anchor = document.createElement('section');
      anchor.setAttribute('data-native-anchor', '');
      anchor.setAttribute('data-ctxkit-edit', 'native');
      const actions = document.createElement('div');
      actions.setAttribute('data-native-actions', '');
      row.append(anchor, actions);
      const cleanup = () => { pin.dataset.nativeCleanupRuns = String(Number(pin.dataset.nativeCleanupRuns || 0) + 1); };
      pin.anchor = anchor;
      pin.regions = [anchor];
      pin.cleanup = cleanup;
      pin.setAttribute('style', 'position:sticky;left:9px');
      pin.dataset.nativeOwner = 'kept';
      actions.prepend(pin);
      window.nativePinRetake = { pin, anchor, actions, cleanup, style: pin.getAttribute('style'), regions: pin.regions };
    });
    await settle();
    await chat.evaluate(root => {
      const probe = document.createElement('i');
      root.append(probe);
      probe.remove();
    });
    await settle();
    const inspect = () => page.evaluate(() => {
      const { pin, anchor, actions, cleanup, style, regions } = window.nativePinRetake;
      return {
        parent: pin.parentNode === actions,
        first: actions.firstChild === pin,
        anchor: pin.anchor === anchor,
        cleanup: pin.cleanup === cleanup,
        style: pin.getAttribute('style') === style,
        regions: pin.regions === regions && pin.regions[0] === anchor,
        regionState: anchor.getAttribute('data-ctxkit-edit'),
        owner: pin.dataset.nativeOwner,
        cleanupRuns: pin.dataset.nativeCleanupRuns || '0',
        bottomActions: pin.shadowRoot.querySelectorAll('[data-bottom-actions]').length
      };
    });
    const expected = { parent: true, first: true, anchor: true, cleanup: true, style: true,
      regions: true, regionState: 'native', owner: 'kept', cleanupRuns: '0', bottomActions: 0 };
    assert.deepEqual(await inspect(), expected, 'client placement must stop after native ownership changes');
    await page.evaluate(() => window.disposeClient());
    assert.deepEqual(await inspect(), expected, 'client disposal must preserve the native placement baseline exactly');
  });
  for (const width of [1280, 390]) await check(`Served legacy: client update moves existing controls below blocks at ${width}`, async ({ page, chat, settle, state }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await settle();
    await chat.evaluate(n => {
      for (const [key, selector, label] of [['15:0', '[data-variant="think"]', 'Thinking'], ['15:2', '._markdown_kcgor_5', 'Answer']]) {
        const pin = n.querySelector(`[data-ctxkit-for="${key}"]`), anchor = n.querySelector(selector);
        pin.shadowRoot.querySelector('button').lastChild.textContent = label;
        pin.anchor = anchor;
        if (label === 'Thinking') {
          anchor.append(pin); pin.style.position = 'absolute'; pin.style.top = '0';
          pin.cleanup = () => { pin.dataset.headerReleased = 'true'; };
        } else { anchor.before(pin); pin.style.marginBottom = '-12px'; }
      }
    });
    await settle();
    for (const [key, selector] of [['15:0', '[data-variant="think"]'], ['15:2', '._markdown_kcgor_5']]) {
      const pin = chat.locator(`[data-ctxkit-for="${key}"]`), source = chat.locator(selector);
      const backInFlow = async () => {
        const placed = await pin.evaluate((n) => {
          const relation = n.anchor.compareDocumentPosition(n);
          return { position: getComputedStyle(n).position,
            contained: n.anchor.contains(n),
            follows: (relation & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
            bottomActions: !!n.shadowRoot.querySelector('[data-bottom-actions]') };
        });
        // The legacy shapes are what this check exists for: the Thinking control lived INSIDE its
        // header, absolutely positioned, and the answer control sat BEFORE its block. Either must
        // be gone once the client has done its own update. The pin paints nothing at rest now, so
        // its geometry is no longer the contract - its place in the flow is.
        assert.equal(placed.contained, false, `${key}: the control must not be left inside its block`);
        assert.equal(placed.follows, true, `${key}: the control must follow the block it edits, not sit before it`);
        assert.equal(placed.position, 'relative', `${key}: the control must be back in normal flow`);
      };
      await backInFlow();
      await openTarget(chat, key);
      const surface = chat.locator('[contenteditable]');
      await surface.fill('LOCAL DRAFT');
      await backInFlow();
      await page.evaluate(() => { window.disposeClient(); window.mountClient(); });
      await settle();
      await openTarget(chat, key);
      const recovered = page.locator('#dsh-context-kit-editor li.open');
      assert.equal(await recovered.locator('textarea').inputValue(), 'LOCAL DRAFT', 'client refresh must retain the recoverable draft');
      await recovered.locator('.cancel').click(); await confirmEdit(page); await settle();
      await page.locator('#dsh-context-kit-editor').getByRole('button', { name: 'Close', exact: true }).click(); await settle();
    }
    assert.equal(state.commits.length, 0);
  }, { width, hasTouch: width === 390 });
  for (const width of [1280, 390]) await check(`Hidden chip, bottom-only editor: every editor action stays below its block while scrolling at ${width}`, async ({ page, chat, state, refresh, settle }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await page.locator('main').evaluate(n => { n.style.height = '240px'; n.style.overflowY = 'auto'; });
    const cases = [
      { key: '8:0', source: '.Sixlwa_bubble', label: 'message', entry: 0, block: 0 },
      { key: '15:2', source: '._markdown_kcgor_5', label: 'answer', entry: 1, block: 1 },
      { key: '15:0', source: '.lcKema_thinkBody', label: 'thinking', entry: 1, block: 0 }
    ];
    for (const item of cases) {
      const text = Array(90).fill('Long editable content').join('\n');
      Object.assign(state.sessions.A[item.entry].targets[item.block], { text, chars: text.length,
        edited: true, changed: true, editStatus: 'applied' });
      Object.assign(state.sessions.A[item.entry], { text, chars: text.length, edited: true, changed: true, editStatus: 'applied' });
      await refresh(); await settle();
      const source = chat.locator(item.source), pin = chat.locator(`[data-ctxkit-for="${item.key}"]`);
      const below = async (control, body, label) => {
        const a = await control.boundingBox(), b = await body.boundingBox();
        assert.ok(a && b && a.y >= b.y + b.height - 1, `${item.label} ${label} must be below the entire text block`);
      };
      // The closed pin is the one control that is NOT below: it is invisible now, so what is
      // asserted is that it takes no room and that its block still carries the edit mark. The old
      // row placement, and the labelled chip after it, are both exactly what the redesign removed.
      const collapsed = async (label) => {
        const resting = await pin.evaluate((n) => {
          const box = n.getBoundingClientRect();
          const region = n.regions?.[0];
          return { width: Math.round(box.width), height: Math.round(box.height),
            marked: region?.getAttribute('data-ctxkit-edit') === '',
            marker: region?.tagName.toLowerCase() + '.' + String(region?.className || '').split(' ')[0],
            plant: n.getAttribute('data-ctxkit-plant') !== null };
        });
        assert.ok(resting.width === 0 && resting.height === 0,
          `${item.label} ${label}: the resting pin must take no room (got ${resting.width}x${resting.height})`);
        assert.equal(resting.plant, false, `${item.label} ${label}: the seated chip must be gone`);
        assert.equal(resting.marked, true,
          `${item.label} ${label}: the region a reader clicks must be marked (region ${resting.marker})`);
      };
      await collapsed('before editing');
      await below(chat.getByRole('button', { name: 'Copy effective ' + item.label, exact: true }), source, 'Copy');
      await openTarget(chat, item.key);
      const surface = chat.locator('[contenteditable]');
      await surface.evaluate(n => n.scrollIntoView({ block: 'start' })); await settle();
      await below(pin, surface, 'toolbar after scroll');
      for (const control of ['.cancel', '.restore', '.save']) await below(pin.locator(control), surface, control);
      assert.ok(!['sticky', 'fixed', 'absolute'].includes(await pin.evaluate(n => getComputedStyle(n).position)));
      await pin.locator('.cancel').evaluate(n => n.click()); await settle();
      await collapsed('after cancel');
      await below(chat.getByRole('button', { name: 'Copy effective ' + item.label, exact: true }), source, 'Copy after cancel');
    }
  }, { width, hasTouch: width === 390 });
  await check('Comfort: collapsed Thinking stays collapsed through open, cancel and save', async ({ page, chat, state, settle }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    const think = chat.locator('[data-variant="think"]');
    const pin = chat.locator('[data-ctxkit-for="15:0"]');
    await openTarget(chat, '15:0');
    assert.equal(await think.getAttribute('data-expanded'), null);
    const source = chat.locator('[contenteditable="plaintext-only"]');
    assert.equal(await source.innerText(), '**THINK A**\nsecond line');
    assert.ok((await pin.boundingBox()).y >= (await source.boundingBox()).y + (await source.boundingBox()).height - 1);
    await source.press('Escape'); await settle();
    assert.equal(await think.getAttribute('data-expanded'), null);
    await openTarget(chat, '15:0');
    await chat.locator('[contenteditable]').fill('123');
    await chat.locator('[data-ctxkit-inline] .save').click(); await settle();
    assert.equal(await think.getAttribute('data-expanded'), null);
    assert.equal(state.commits.at(-1).text, '123');
    assert.equal(await chat.locator('[contenteditable]').count(), 0);
  });
  for (const width of [1280, 390]) await check(`Comfort: short content fits, grows and supports manual resizing at ${width}`, async ({ page, chat, state, refresh, settle }) => {
    const block = state.sessions.A[1].targets[1]; block.text = '123'; block.chars = 3;
    await chat.locator('._markdown_kcgor_5').evaluate(n => { n.style.minHeight = '500px'; n.textContent = '123'; });
    await refresh(); await settle();
    await openTarget(chat, '15:2');
    const source = chat.locator('[contenteditable]');
    assert.ok((await source.boundingBox()).height < 100, 'short raw text must not inherit the rendered height');
    assert.equal(await source.evaluate(n => getComputedStyle(n).resize), 'vertical');
    await source.fill(Array(90).fill('long line').join('\n')); await settle();
    assert.ok((await source.boundingBox()).height <= 421);
    await source.fill('123'); await settle();
    assert.ok((await source.boundingBox()).height < 100);
    if (width === 1280) {
      const bounds = await source.boundingBox();
      await page.mouse.move(bounds.x + bounds.width - 3, bounds.y + bounds.height - 3);
      await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width - 3, bounds.y + 197, { steps: 8 });
      await page.mouse.up();
    } else await source.evaluate(n => { n.style.height = '200px'; });
    await settle();
    await source.fill('1234'); await settle();
    assert.ok((await source.boundingBox()).height >= 199, 'typing must respect a manually resized height');
    const controls = chat.locator('[data-ctxkit-inline]');
    assert.ok((await controls.boundingBox()).y >= (await source.boundingBox()).y + 199);
    await page.screenshot({ path: join(home, `comfort-editor-${width}.png`) });
  }, { width, hasTouch: width === 390 });
  await check('Comfort: custom discard is keyboard safe and session scoped', async ({ page, panel, chat, settle, switchSession, state }) => {
    let nativeDialogs = 0; page.on('dialog', d => { nativeDialogs++; void d.dismiss(); });
    await openTarget(chat, '8:0');
    await chat.locator('[contenteditable]').fill('KEEP');
    await chat.locator('[data-ctxkit-inline] .cancel').click();
    const confirm = panel.locator('dialog.confirm'); await confirm.waitFor({ state: 'visible' });
    assert.equal(await confirm.getAttribute('role'), 'alertdialog');
    await page.keyboard.press('Escape');
    assert.equal(await chat.locator('[contenteditable]').innerText(), 'KEEP');
    await chat.locator('[data-ctxkit-inline] .cancel').click();
    await switchSession('B');
    assert.equal(await confirm.isVisible(), false);
    assert.equal(nativeDialogs, 0); assert.equal(state.commits.length, 0);
  });
  await check('Comfort: native action placement is compact and unmatched rows stay quiet', async ({ page, chat, state, refresh, settle }) => {
    await chat.locator('.Sixlwa_userRow').evaluate(n => {
      const actions = document.createElement('div'); actions.className = 'xzv4MW_actions';
      actions.append(n.querySelector('[data-native-copy]')); n.append(actions);
    }); await settle();
    const userPinLocations = await chat.locator('[data-ctxkit-for="8:0"]').evaluateAll((pins) => pins.map((pin) => pin.parentElement?.className || pin.parentElement?.tagName));
    assert.equal(await chat.locator('.xzv4MW_actions [data-ctxkit-for="8:0"]').count(), 1,
      'the user edit pin missed its native action strip: ' + JSON.stringify({ userPinLocations, requests: state.requests }));
    const nativeStripPin = chat.locator('.xzv4MW_actions [data-ctxkit-for="8:0"]');
    await nativeStripPin.locator('button').focus(); await settle();
    assert.equal(await chat.locator('.Sixlwa_bubble').evaluate((node) => getComputedStyle(node).outlineStyle), 'solid',
      'keyboard focus no longer reaches editable text after its pin moves into the native action strip');
    await page.locator('#outside-focus').focus(); await settle();

    const assistant = chat.locator('[data-chat-flow-key="14:assistant-step15:1"]');
    const tail = chat.locator('[data-chat-flow-kind="turn-tail"][data-chat-turn="15"]');
    const tailStrip = tail.locator('.TS9iAW_actions');
    const assistantDelete = tailStrip.locator('[data-ctxkit-delete="message:15"]');
    assert.equal(await assistantDelete.count(), 1, 'the assistant delete icon is not in its matching native tail');
    const geometry = await assistantDelete.evaluate((host) => {
      const hostBox = host.getBoundingClientRect();
      const buttonBox = host.shadowRoot.querySelector('button').getBoundingClientRect();
      return { parentIsStrip: host.parentElement.classList.contains('TS9iAW_actions'),
        hostWidth: Math.round(hostBox.width), buttonWidth: Math.round(buttonBox.width), buttonHeight: Math.round(buttonBox.height) };
    });
    assert.equal(geometry.parentIsStrip, true, 'the assistant action fell back into the message body');
    assert.ok(geometry.hostWidth <= 44, `the assistant delete host stretches across the row (${geometry.hostWidth}px)`);
    assert.deepEqual([geometry.buttonWidth, geometry.buttonHeight], [32, 32], 'the assistant delete icon is not compact');

    const assertOneAssistantDelete = async (message) => assert.equal(
      await chat.locator('[data-ctxkit-delete="message:15"]').count(), 1, message);
    await tail.evaluate((node) => node.removeAttribute('data-chat-turn'));
    await refresh(); await settle();
    await assertOneAssistantDelete('a tail without a verified turn duplicated the assistant action');
    assert.equal(await tailStrip.locator('[data-ctxkit-delete="message:15"]').count(), 0,
      'a tail without a verified turn captured the assistant action');
    assert.equal(await assistant.locator('[data-ctxkit-delete="message:15"]').count(), 1,
      'an unverified tail did not use the row-local fallback');
    assert.equal(await tailStrip.getAttribute('data-ctxkit-delete-strip'), null,
      'the rejected native tail kept the plugin strip marker');

    await tail.evaluate((node) => node.setAttribute('data-chat-turn', '15'));
    await refresh(); await settle();
    assert.equal(await tailStrip.locator('[data-ctxkit-delete="message:15"]').count(), 1,
      'the assistant action did not return to a newly verified native tail');
    await assistant.evaluate((node) => {
      const blocker = document.createElement('div');
      blocker.setAttribute('data-test-tail-blocker', '');
      node.after(blocker);
    });
    await settle();
    await assertOneAssistantDelete('reordering the matching tail duplicated the assistant action');
    assert.equal(await tailStrip.locator('[data-ctxkit-delete="message:15"]').count(), 0,
      'the stale assistant action survived in a no-longer-immediate tail');
    assert.equal(await assistant.locator('[data-ctxkit-delete="message:15"]').count(), 1,
      'the reordered tail did not move the action to the row-local fallback');
    assert.equal(await tailStrip.getAttribute('data-ctxkit-delete-strip'), null,
      'the old tail stayed hidden after its action moved away');
    await chat.locator('[data-test-tail-blocker]').evaluate((node) => node.remove());
    await settle();
    await assertOneAssistantDelete('restoring the matching tail duplicated the assistant action');
    assert.equal(await tailStrip.locator('[data-ctxkit-delete="message:15"]').count(), 1,
      'the assistant action did not return after the matching tail became immediate again');

    await assistant.evaluate((node) => node.after(node.cloneNode(true)));
    await refresh(); await settle();
    await assertOneAssistantDelete('two DOM rows for one assistant message received duplicate destructive actions');
    await chat.locator('[data-chat-flow-kind="assistant-step"]').last().evaluate((node) => node.remove());
    await refresh(); await settle();
    await assertOneAssistantDelete('removing a transient duplicate row lost or duplicated the assistant action');

    const nativeTailCopy = tailStrip.locator('[data-native-tail-copy]');
    await page.locator('#outside-focus').hover(); await settle();
    assert.equal(await tailStrip.evaluate((n) => getComputedStyle(n).opacity), '1',
      'Context Kit hides the native assistant action strip at rest');
    assert.equal(await nativeTailCopy.evaluate((n) => getComputedStyle(n).pointerEvents), 'auto',
      'Context Kit disables a native assistant action at rest');
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).opacity), '0',
      'the destructive icon is visible at rest');
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).pointerEvents), 'none',
      'the hidden destructive icon still captures the pointer');

    state.sessions.A.push(entry(18, [target(0, 'reasoning', '**THINK A**\nsecond line'), target(2, 'text', 'ANSWER')]));
    await chat.evaluate((flow, html) => flow.insertAdjacentHTML('beforeend', html), assistantRow(18) + assistantTail(18));
    await refresh(); await settle();
    const laterDelete = chat.locator('[data-ctxkit-delete="message:18"]');
    assert.equal(await laterDelete.count(), 1, 'the later assistant fixture has no destructive action');

    await assistant.hover(); await settle();
    const pointerPaint = await assistant.locator('._markdown_kcgor_5').evaluate((n) => {
      const style = getComputedStyle(n);
      return { outline: style.outlineStyle, shadow: style.boxShadow };
    });
    assert.equal(pointerPaint.outline, 'none', 'pointer hover still paints a plugin outline');
    assert.equal(pointerPaint.shadow, 'none', 'pointer hover still paints a plugin glow');
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).opacity), '1',
      'assistant hover does not reveal its delete icon');
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).pointerEvents), 'auto',
      'the revealed delete icon cannot receive a pointer click');
    assert.equal(await laterDelete.evaluate((n) => getComputedStyle(n).opacity), '0',
      'hovering one assistant revealed an unrelated later turn-tail action');
    state.sessions.A.pop();
    await chat.locator('[data-chat-flow-key="14:assistant-step18:1"], [data-chat-flow-kind="turn-tail"][data-chat-turn="18"]').evaluateAll((nodes) => nodes.forEach((node) => node.remove()));
    await refresh(); await settle();

    await tailStrip.hover(); await settle();
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).opacity), '1',
      'moving into the native tail hides its delete icon');
    await page.locator('#outside-focus').hover();
    await assistantDelete.locator('button').focus(); await settle();
    assert.equal(await assistantDelete.evaluate((n) => getComputedStyle(n).opacity), '1',
      'keyboard focus does not reveal the delete icon');

    state.sessions.A.splice(0, 1);
    await page.evaluate(() => window.dispatchEvent(new Event('dsh-context-kit:session'))); await settle();
    const staleUserControls = await chat.locator('[data-ctxkit-unavailable], [data-ctxkit-for="8:0"], [data-ctxkit-delete="turn:8"], [data-ctxkit-delete="after:8"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-ctxkit-for') || node.getAttribute('data-ctxkit-delete') || 'unavailable'));
    assert.deepEqual(staleUserControls, [], 'the unmatched user row still exposes an unavailable or destructive control');
    assert.equal((await chat.textContent()).includes('Unavailable:'), false, 'the unmatched row still prints an unavailable warning');
    await chat.locator('.Sixlwa_bubble').click(); await settle();
    assert.equal(await chat.locator('[contenteditable]').count(), 0, 'the unmatched row still opens the editor');
    assert.equal(state.commits.length, 0);
  });
  for (const width of [1280, 390]) for (const kind of ['user', 'answer']) await check(`Native unified: ${kind} bounded editing and exact cancel at ${width}px`, async ({ page, chat, state, refresh, settle }) => {
    const source = chat.locator(kind === 'user' ? '.Sixlwa_bubble' : '._markdown_kcgor_5');
    const key = kind === 'user' ? '8:0' : '15:2';
    const text = Array.from({ length: 60 }, (_, i) => `Line ${i}: **source** and <em>literal</em>.`).join('\n\n');
    const item = state.sessions.A[kind === 'user' ? 0 : 1];
    const block = item.targets[kind === 'user' ? 0 : 1];
    Object.assign(block, { text, originalText: text, chars: text.length });
    item.text = text; item.chars = text.length;
    await source.evaluate((n, text) => {
      n.replaceChildren();
      const child = document.createElement('p'); child.textContent = text; n.append(child);
      if (n.classList.contains('_markdown_kcgor_5')) {
        const code = document.createElement('div'); code.className = 'md-code-block';
        code.innerHTML = '<div data-code-block-banner><button class="_copyButton_rsn9u_62"><svg aria-hidden="true"></svg>Copy</button></div><div data-code-block-content><pre><code>code example</code></pre></div>';
        n.append(code);
      }
      n.style.cssText = 'white-space:pre-wrap;font:17px/26px sans-serif;padding:10px 16px;color:rgb(72,80,94)';
      window.nativeNode = n; window.nativeChildren = [...n.childNodes]; window.nativeStyle = n.getAttribute('style');
    }, text);
    await refresh(); await settle();
    await openTarget(chat, key);
    assert.equal(await source.getAttribute('contenteditable'), 'plaintext-only', 'edit the actual native container');
    assert.equal(await source.evaluate(n => n === window.nativeNode && document.activeElement === n), true);
    assert.equal(await chat.locator('[data-ctxkit-inline] textarea:visible').count(), 0);
    const geometry = await source.evaluate(n => ({ height: n.getBoundingClientRect().height, scroll: n.scrollHeight,
      overflow: getComputedStyle(n).overflowY, font: getComputedStyle(n).fontSize, width: n.getBoundingClientRect().right }));
    assert.ok(geometry.height <= Math.min(420, 900 * .45) + 1 && geometry.scroll > geometry.height);
    assert.equal(geometry.overflow, 'auto'); assert.equal(geometry.font, '17px'); assert.ok(geometry.width <= width);
    await source.fill('CANCEL ONLY'); await source.press('Escape'); await confirmEdit(page); await settle();
    assert.equal(await source.evaluate(n => window.nativeChildren.every((child, i) => n.childNodes[i] === child)), true, 'restore renderer-owned nodes, not HTML clones');
    assert.equal(await source.getAttribute('style'), await page.evaluate(() => window.nativeStyle));
    assert.equal(state.commits.length, 0);
  }, { width, hasTouch: width === 390 });
  for (const width of [1280, 390]) await check(`Native unified: labeled controls stay beside their own block at ${width}px`, async ({ page, chat, settle }) => {
    assert.equal(await chat.locator('[data-ctxkit-for="15:0"]').isVisible(), false, 'Thinking action stays in its collapsed group, not under the answer');
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden')); await settle();
    const thinking = chat.locator('[data-ctxkit-for="15:0"]');
    const answer = chat.locator('[data-ctxkit-for="15:2"]');
    const user = chat.locator('[data-ctxkit-for="8:0"]');
    assert.match(await thinking.locator('button').textContent(), /Edit thinking/);
    assert.match(await answer.locator('button').textContent(), /Edit answer/);
    assert.match(await user.locator('button').textContent(), /Edit message/);
    assert.equal(await thinking.evaluate(n => n.previousElementSibling?.matches('[data-variant="think"]')), true);
    assert.equal(await user.evaluate(n => n.previousElementSibling?.classList.contains('Sixlwa_bubble')), true);
    assert.equal(await answer.evaluate(n => n.previousElementSibling?.classList.contains('_markdown_kcgor_5')), true);
    // FALSIFICATION OF THE VISIBLE CHIP, in both the shapes it had: first a labelled row BELOW its
    // block, then a labelled chip seated on the block's corner. Neither may come back. The pin now
    // paints nothing at rest, its button is the visually-hidden keyboard path, and the thing a
    // reader clicks is the marked message text.
    assert.equal(await page.evaluate(() => document.head.querySelector('style[data-ctxkit-affordance]') !== null), true,
      'the keyboard affordance must be a document rule, because the regions are the shell\'s own nodes');
    for (const [name, pin] of [['thinking', thinking], ['answer', answer], ['user', user]]) {
      const resting = await pin.evaluate((n) => {
        const box = n.getBoundingClientRect(), button = n.shadowRoot.querySelector('button');
        const b = button.getBoundingClientRect(), style = getComputedStyle(button);
        return { pinW: Math.round(box.width), pinH: Math.round(box.height),
          buttonW: Math.round(b.width), buttonH: Math.round(b.height), clip: style.clipPath,
          regions: (n.regions || []).length,
          marked: (n.regions || []).every((region) => region.getAttribute('data-ctxkit-edit') === ''),
          own: (n.regions || []).includes(n.anchor),
          plant: n.getAttribute('data-ctxkit-plant') !== null || n.style.getPropertyValue('--ctxkit-pin-lift') !== '' };
      });
      assert.equal(resting.plant, false, `${name}: the seated-chip placement must be gone`);
      assert.equal(resting.pinW, 0, `${name}: the pin must take no room at rest (got ${resting.pinW}px)`);
      assert.equal(resting.pinH, 0, `${name}: the pin must take no height at rest (got ${resting.pinH}px)`);
      assert.ok(resting.buttonW <= 1 && resting.buttonH <= 1,
        `${name}: the chip must collapse to the visually-hidden square (got ${resting.buttonW}x${resting.buttonH})`);
      assert.match(resting.clip, /inset\(50%\)/u, `${name}: the collapsed chip must clip itself away`);
      assert.ok(resting.regions >= 1 && resting.marked, `${name}: every region it answers for must carry the edit mark`);
      assert.ok(resting.own, `${name}: the block it edits must be one of those regions`);
      assert.equal(await pin.locator('button svg').count(), 0, `${name}: the pencil glyph must be gone`);
    }
    // No chip in any state. Focus stays on the visually-hidden pin, so the reader sees the keyboard
    // outline on the marked block instead; only a coarse pointer keeps a target.
    const focused = await thinking.evaluate(async (n) => {
      const button = n.shadowRoot.querySelector('button');
      button.focus();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const box = button.getBoundingClientRect();
      const marked = n.regions?.[0] ?? n.parentElement?.querySelector('[data-ctxkit-edit]') ?? document.querySelector('[data-ctxkit-edit]');
      const style = marked === null ? null : getComputedStyle(marked);
      return { width: Math.round(box.width), height: Math.round(box.height), focused: n.matches(':focus-within'), coarse: matchMedia('(pointer: coarse)').matches,
        outlineStyle: style?.outlineStyle ?? 'none', outlineWidth: style?.outlineWidth ?? '0px', shadow: style?.boxShadow ?? 'none' };
    });
    assert.equal(focused.focused, true, 'the pin must keep keyboard focus while it is the control');
    if (focused.coarse) assert.ok(focused.width >= 44 && focused.height >= 44, `the coarse-pointer pin must keep a touch target (got ${focused.width}x${focused.height})`);
    else assert.ok(focused.width <= 1 && focused.height <= 1, `the pin must never paint a chip for a fine pointer (got ${focused.width}x${focused.height})`);
    assert.equal(focused.outlineStyle, 'solid', 'the marked block lost its keyboard focus outline');
    assert.equal(focused.outlineWidth, '2px', 'the keyboard focus outline is not clearly visible');
    assert.equal(focused.shadow, 'none', 'keyboard focus unexpectedly restored the removed glow');
    await page.screenshot({ path: join(home, `native-actions-${width}.png`) });
  }, { width, hasTouch: width === 390 });
  for (const width of [1280, 390]) await check(`Thinking in-place: same body, typography and scroll at ${width}px`, async ({ page, chat, state, refresh, settle }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    const body = chat.locator('.lcKema_thinkBody');
    const longText = Array.from({ length: 40 }, (_, i) => `Line ${i}: native Thinking wraps without a nested scroll box.`).join('\n\n');
    state.sessions.A[1].targets[0] = target(0, 'reasoning', longText);
    await body.evaluate((n, text) => { n.textContent = text; }, longText);
    await refresh(); await settle();
    await body.evaluate(n => {
      n.style.cssText = 'padding:4px 0 4px 22px;color:rgb(173,178,184);font:18px/30px sans-serif;white-space:pre-wrap;word-break:break-word';
      n.closest('main').style.cssText = 'height:480px;overflow:auto';
      window.thinkSource = n;
      n.closest('main').scrollTop = 80;
    });
    // Keep native typography and focus position while bounding only the editing height.
    await page.evaluate(() => {
      window.thinkGeometry = () => {
        const n = window.thinkSource, r = n.getBoundingClientRect(), s = getComputedStyle(n);
        return { top: r.top, height: r.height, width: r.width, font: s.font, padding: s.padding,
          color: s.color, scroll: n.closest('main').scrollTop, page: scrollY };
      };
    });
    await settle();
    const before = await page.evaluate(() => window.thinkGeometry());
    await openTarget(chat, '15:0');
    await settle();
    assert.equal(await body.getAttribute('contenteditable'), 'plaintext-only', 'edit the original thinkBody, not a sibling card');
    assert.equal(await body.evaluate(n => n === window.thinkSource && document.activeElement === n), true);
    const during = await page.evaluate(() => window.thinkGeometry());
    assert.ok(during.height <= Math.min(420, 900 * .45) + 1);
    assert.deepEqual({ ...during, height: before.height }, before);
    assert.equal(await body.evaluate(n => n.scrollHeight > n.clientHeight && getComputedStyle(n).overflowY === 'auto'), true);
    assert.equal(await chat.locator('[data-ctxkit-inline] textarea:visible').count(), 0);
    const firstLine = await body.evaluate(n => {
      const range = document.createRange(); range.selectNodeContents(n);
      return range.getClientRects()[0].top;
    });
    for (const button of await chat.locator('[data-ctxkit-inline] button:visible').all()) {
      const bounds = await button.boundingBox();
      assert.ok(bounds.y >= firstLine + 30, 'Thinking toolbar is below text, never over its first line');
    }
    await page.screenshot({ path: join(home, `thinking-in-place-${width}.png`) });
    await body.fill('UNSAVED');
    await body.press('Escape'); await confirmEdit(page); await settle();
    assert.equal(await body.getAttribute('contenteditable'), null);
    const after = await page.evaluate(() => window.thinkGeometry());
    assert.deepEqual({ ...after, top: before.top, scroll: before.scroll }, before);
    assert.ok(await chat.locator('[data-ctxkit-for="15:0"]').evaluate(n => {
      const r = n.getBoundingClientRect(), parent = n.closest('main').getBoundingClientRect();
      return r.top >= parent.top && r.bottom <= parent.bottom;
    }), 'Cancel keeps the bottom action in view rather than jumping back to the top of a long body');
  }, { width, hasTouch: width === 390, rows: [fixtures()[0], entry(15, [target(0, 'reasoning', '**THINK A**\nsecond line'), target(2, 'text', 'ANSWER')])] });
  await check('Thinking in-place: literal multiline save, reopen and restore keep the native body', async ({ page, chat, state, settle }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await openTarget(chat, '15:0');
    const body = chat.locator('.lcKema_thinkBody');
    assert.equal(await body.getAttribute('contenteditable'), 'plaintext-only');
    await body.fill('LINE ONE'); await body.press('End'); await body.press('Enter');
    await page.keyboard.insertText('<em>literal</em>');
    await body.press('Control+Enter'); await settle();
    assert.equal(state.commits.at(-1).text, 'LINE ONE\n<em>literal</em>');
    assert.equal(state.commits.at(-1).block, 0);
    assert.equal(state.commits.at(-1).expected, '**THINK A**\nsecond line');
    assert.equal(await body.innerText(), 'LINE ONE\n<em>literal</em>');
    assert.equal(await body.locator('em').count(), 0);
    assert.equal(await body.evaluate(n => getComputedStyle(n).display !== 'none'), true);
    assert.equal(await body.getAttribute('contenteditable'), null);
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'ANSWER');
    await openTarget(chat, '15:0');
    assert.equal(await body.innerText(), 'LINE ONE\n<em>literal</em>');
    await chat.locator('[data-ctxkit-inline] .restore').click(); await confirmEdit(page); await settle();
    assert.equal(state.commits.at(-1).restore, true);
    assert.equal(await body.innerText(), '**THINK A**\nsecond line');
    assert.equal(state.sessions.A[1].targets[1].text, 'ANSWER');
  });
  await check('Thinking in-place: busy, refusal, composition and retry preserve the draft', async ({ page, chat, state, settle, hold }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await openTarget(chat, '15:0');
    const body = chat.locator('.lcKema_thinkBody');
    assert.equal(await body.getAttribute('contenteditable'), 'plaintext-only');
    await body.fill('RETRY THINK');
    await body.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
    await body.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
    assert.equal(state.commits.length, 0);
    state.commitError = 'stale expected text; reload';
    const pending = hold('commit');
    try {
      await body.press('Control+Enter'); await pending.started;
      assert.equal(await body.getAttribute('contenteditable'), 'false');
      assert.equal(await chat.locator('[data-ctxkit-inline] .cancel').isDisabled(), true);
    } finally { pending.release(); }
    await settle();
    assert.equal(await body.getAttribute('contenteditable'), 'plaintext-only');
    assert.equal(await body.innerText(), 'RETRY THINK');
    assert.match(await chat.locator('[data-ctxkit-inline] .why').innerText(), /stale expected/);
    state.commitError = null;
    await body.press('Meta+Enter'); await settle();
    assert.equal(await body.innerText(), 'RETRY THINK');
    assert.equal(state.commits.length, 2);
  });
  for (const change of ['replace', 'rewrite', 'collapse']) await check(`Thinking in-place: ${change} recovers the last typed draft`, async ({ page, chat, panel, row, state, settle }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await openTarget(chat, '15:0');
    const body = chat.locator('.lcKema_thinkBody');
    assert.equal(await body.getAttribute('contenteditable'), 'plaintext-only');
    await body.fill('KEEP THINK DRAFT');
    if (change === 'collapse') await chat.locator('[data-fold]').click();
    else await body.evaluate((n, change) => {
      if (change === 'replace') { const replacement = n.cloneNode(false); replacement.textContent = 'HOST RERENDER'; n.replaceWith(replacement); }
      else n.textContent = 'HOST RERENDER';
    }, change);
    await settle();
    assert.equal(await panel.locator('dialog.wrap').isVisible(), true);
    assert.equal(await row(15).locator('textarea').inputValue(), 'KEEP THINK DRAFT');
    if (change === 'rewrite') assert.equal(await body.textContent(), 'HOST RERENDER', 'cleanup must not overwrite a host update');
    assert.equal(state.commits.length, 0);
  });
  await check('Thinking in-place: rich paste stays plain and session switches retain the draft', async ({ page, chat, row, state, settle, switchSession }) => {
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await chat.locator('[data-fold]').click();
    await openTarget(chat, '15:0');
    const body = chat.locator('.lcKema_thinkBody');
    const source = await body.elementHandle();
    await body.fill('');
    await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob(['<b>RICH</b><br>PASTE'], { type: 'text/html' }),
      'text/plain': new Blob(['RICH\nPASTE'], { type: 'text/plain' })
    })]));
    await body.press('Control+V'); await settle();
    assert.equal(await body.innerText(), 'RICH\nPASTE');
    assert.equal(await body.locator('b').count(), 0);
    await switchSession('B');
    assert.equal(await source.evaluate(n => n.getAttribute('contenteditable')), null);
    assert.equal(await source.textContent(), '**THINK A**\nsecond line');
    await switchSession('A');
    await openTarget(chat, '15:0');
    await row(15).locator('textarea').waitFor();
    assert.equal(await row(15).locator('textarea').inputValue(), 'RICH\nPASTE');
    assert.equal(state.commits.length, 0);
  });
  await check('UX: inline refusal keeps the reason and draft, then allows retry', async ({ page, panel, chat, state, settle }) => {
    await openTarget(chat, '15:2');
    const inline = chat.locator('[data-ctxkit-inline]');
    await chat.locator('[contenteditable]').fill('KEEP THIS DRAFT');
    state.sessions.A[1].targets[1].text = 'EXTERNAL CHANGE';
    await inline.locator('.save').click(); await settle();
    assert.match(await inline.locator('.why').innerText(), /stale expected text; reload/);
    assert.equal(await chat.locator('[contenteditable]').innerText(), 'KEEP THIS DRAFT');
    assert.equal(await inline.locator('.save').isEnabled(), true);
    assert.equal(await inline.locator('.why').evaluate(n => getComputedStyle(n).color), 'rgb(255, 154, 154)');
    assert.match(await chat.locator('[contenteditable]').getAttribute('aria-description'), /stale expected/);
    assert.equal(await panel.locator('.notice').isVisible(), false, 'inline errors should not also cover the composer');
    state.sessions.A[1].targets[1].text = 'ANSWER';
    await inline.locator('.save').click(); await inline.waitFor({ state: 'detached' });
    assert.equal(state.sessions.A[1].text, 'KEEP THIS DRAFT');
  });
  await check('UX: long refusal stays inside narrow inline editor', async ({ chat, state, settle }) => {
    await openTarget(chat, '15:2');
    const inline = chat.locator('[data-ctxkit-inline]');
    state.commitError = 'Unavailable: ' + 'long-server-diagnostic-'.repeat(40);
    await chat.locator('[contenteditable]').fill('RETRY ME'); await inline.locator('.save').click(); await settle();
    assert.ok((await inline.locator('.why').innerText()).includes(state.commitError));
    assert.equal(await inline.evaluate(n => n.scrollWidth <= n.clientWidth), true);
  }, { width: 320, hasTouch: true });
  for (const mode of ['inline', 'panel']) await check(`UX: ${mode} save has explicit busy state and blocks conflicting actions`, async ({ page, panel, chat, row, open, hold, settle }) => {
    if (mode === 'inline') await openTarget(chat, '15:2');
    else await open(15);
    const editor = mode === 'inline' ? chat.locator('[data-ctxkit-inline]') : row(15);
    const surface = mode === 'inline' ? chat.locator('[contenteditable]') : editor.locator('textarea');
    await surface.fill('BUSY DRAFT');
    const pending = hold('commit');
    try {
      await editor.locator('.save').click(); await pending.started;
      assert.equal(await editor.locator('.save').innerText(), 'Saving...');
      if (mode === 'inline') assert.equal(await surface.getAttribute('contenteditable'), 'false');
      else assert.equal(await surface.getAttribute('readonly'), '');
      assert.equal(await editor.locator('.cancel').isDisabled(), true);
      assert.equal(await editor.locator('select').isDisabled(), true);
      assert.equal(await editor.locator('.restore').isDisabled(), true);
      if (mode === 'inline') assert.equal(await editor.locator('li.row').getAttribute('aria-busy'), 'true');
      else assert.equal(await editor.getAttribute('aria-busy'), 'true');
    } finally { pending.release(); }
    await settle();
    assert.equal(await panel.locator('footer').getAttribute('class'), 'good');
  });
  await check('UX: panel Ctrl+Enter and Cmd+Enter save the selected target', async ({ page, panel, row, state, open, settle }) => {
    await open(15);
    for (const key of ['Control+Enter', 'Meta+Enter']) {
      await row(15).locator('textarea').fill(key);
      await row(15).locator('textarea').press(key); await settle();
      assert.equal(state.commits.at(-1)?.text, key);
      assert.equal(state.commits.at(-1)?.block, 2);
      assert.equal(await row(15).locator('textarea').isVisible(), false);
      await row(15).locator('.edit').click();
    }
    assert.equal(await row(15).locator('.save').getAttribute('aria-keyshortcuts'), 'Control+Enter Meta+Enter');
  });
  await check('UX: composing text does not trigger save or Escape cancellation', async ({ page, chat, state, settle }) => {
    await openTarget(chat, '15:2');
    const inline = chat.locator('[data-ctxkit-inline]');
    const area = chat.locator('[contenteditable]');
    await area.fill('UNFINISHED COMPOSITION');
    let dialogs = 0;
    page.on('dialog', async d => { dialogs++; await d.dismiss(); });
    await area.evaluate(n => {
      n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, isComposing: true }));
      n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, composed: true, isComposing: true }));
    });
    await settle();
    assert.equal(dialogs, 0, 'IME Escape must not ask to discard the draft');
    assert.equal(state.commits.length, 0, 'IME Enter must not submit a half-composed draft');
    assert.equal(await area.innerText(), 'UNFINISHED COMPOSITION');
  });
  await check('UX: clicking the active text focuses its draft without asking to discard it', async ({ page, chat, state, settle }) => {
    const answer = chat.locator('._markdown_kcgor_5');
    const control = chat.locator('[data-ctxkit-for="15:2"] button').first();
    await answer.click(); await settle();
    const area = chat.locator('[contenteditable]');
    await area.fill('SAME DRAFT'); await settle();
    const requests = state.requests.length;
    let dialogs = 0;
    page.on('dialog', async d => { dialogs++; await d.dismiss(); });
    // Re-activating the target while its editor is open must focus that draft, not ask to throw it
    // away. The surface itself refuses the click (it is the editor), so this goes through the
    // control's own action - the same one the collapsed chip's keyboard activation runs.
    await control.dispatchEvent('click'); await settle();
    assert.equal(dialogs, 0);
    assert.equal(await area.innerText(), 'SAME DRAFT');
    assert.equal(await area.evaluate(n => n === n.getRootNode().activeElement), true);
    assert.equal(state.requests.length, requests, 'the active editor needs no additional fetch');
  });
  await check('the words are the button: a user bubble is the target and its click opens the editor', async ({ page, chat, settle }) => {
    const bubble = chat.locator('[data-ctxkit-edit][class*="bubble"]').first();
    assert.ok(await bubble.count() > 0, 'the user bubble itself must carry the edit mark');
    assert.equal(await chat.locator('[data-ctxkit-edit][class*="actions"]').count(), 0, 'the empty strip below a message must not be a target');
    // A message that carries an image beside its words is editable exactly like a plain one,
    // and the image is never the thing that gets hidden to make room for the editor.
    const attached = chat.locator('[data-message-attachments] img').first();
    assert.equal(await attached.isVisible(), true, 'the fixture must show an image beside the words');
    await bubble.click(); await settle();
    assert.ok(await chat.locator('[data-ctxkit-inline]').count() >= 1, 'clicking the words of a user message must open its editor');
    assert.equal(await attached.isVisible(), true, 'the open editor must leave the image beside the words visible');
    assert.equal(await attached.evaluate(n => n.isConnected), true, 'the image must not be replaced by the editor');
    await chat.locator('[data-ctxkit-inline] .cancel').click(); await settle();
  });
  for (const mode of ['inline', 'panel']) await check(`UX: ${mode} touch controls fit a narrow viewport`, async ({ page, panel, chat, row, open }) => {
    if (mode === 'inline') await openTarget(chat, '15:2');
    else await open(15);
    const editor = mode === 'inline' ? chat.locator('[data-ctxkit-inline]') : row(15);
    if (mode === 'panel') assert.ok(await editor.locator('textarea').evaluate(n => parseFloat(getComputedStyle(n).fontSize) >= 16), 'panel input must not use tiny desktop type');
    else assert.equal(await chat.locator('[contenteditable]').evaluate(n => getComputedStyle(n).fontSize), '14px', 'native editing inherits Chat typography');
    const visible = mode === 'panel' ? await panel.locator('ul.list').boundingBox() : { y: 0, height: 640 };
    for (const selector of mode === 'panel' ? ['.save', '.cancel', '.restore', 'select'] : ['.save', '.cancel']) {
      const box = await editor.locator(selector).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `${selector} must have a usable touch target`);
      assert.ok(box.x >= 0 && box.x + box.width <= 320, `${selector} must fit the viewport`);
      assert.ok(box.y >= visible.y && box.y + box.height <= visible.y + visible.height,
        `${selector} must be visible when the editor opens, not clipped below the panel: ${JSON.stringify({ box, visible })}`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: join(home, `ux-${mode}-touch.png`) });
  }, { width: 320, height: 640, hasTouch: true });
  for (const width of [1280, 390]) await check(`Copy icons: native artwork, tooltip and compact controls at ${width}`, async ({ page, chat, state, refresh, settle }) => {
    await chat.locator('[data-native-copy]').first().evaluate(button => {
      button.className = 'xzv4MW_action'; button.setAttribute('aria-label', 'Copy');
      button.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path data-native-art="copy" d="M5 5h8v8H5zM3 10H2V2h8v1" stroke="currentColor"/></svg>';
      window.copyOriginal = button; window.copyOriginalHTML = button.outerHTML;
    });
    await chat.locator('._markdown_kcgor_5').evaluate(source => {
      const block = document.createElement('div'); block.className = 'md-code-block';
      block.innerHTML = '<div data-code-block-banner><button class="_copyButton_rsn9u_62" type="button">Copy</button></div><div data-code-block-content><pre><code>NATIVE CODE</code></pre></div>';
      source.after(block);
      const button = block.querySelector('button'); window.codeCopyText = button.firstChild;
      button.onclick = async () => {
        await navigator.clipboard.writeText('NATIVE CODE'); button.firstChild.nodeValue = 'Copied';
        setTimeout(() => { button.firstChild.nodeValue = 'Copy'; }, 1000);
      };
    });
    for (const entry of state.sessions.A.slice(0, 2)) {
      for (const target of entry.targets) Object.assign(target, { text: target.text + ' EDITED', edited: true, changed: true, editStatus: 'applied' });
      Object.assign(entry, { text: entry.targets.filter(t => t.kind === 'text').map(t => t.text).join(''), edited: true, changed: true, editStatus: 'applied' });
    }
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden'));
    await refresh(); await settle();
    for (const label of ['message', 'answer', 'thinking']) {
      const copy = chat.getByRole('button', { name: 'Copy effective ' + label, exact: true });
      assert.equal(await copy.locator(':scope > svg [data-native-art="copy"]').count(), 1, 'reuse the native icon');
      assert.equal(await copy.evaluate(n => [...n.childNodes].some(c => c.nodeType === Node.TEXT_NODE && c.textContent.trim())), false, 'no visible Copy text');
      assert.equal(await copy.getAttribute('title'), 'Copy effective ' + label);
      const size = width === 390 ? 44 : 28;
      const box = await copy.boundingBox();
      assert.ok(Math.abs(box.width - size) < 0.01); assert.ok(Math.abs(box.height - size) < 0.01);
      await copy.hover();
      await copy.focus();
      assert.equal(await copy.evaluate(n => n === n.getRootNode().activeElement), true);
    }
    assert.equal(await page.evaluate(() => window.copyOriginal.isConnected && window.copyOriginal.outerHTML === window.copyOriginalHTML), true, 'native Copy stays untouched');
    const codeCopy = chat.locator('[data-code-block-banner] button');
    assert.equal(await codeCopy.getAttribute('title'), 'Copy');
    assert.equal(await codeCopy.evaluate(n => getComputedStyle(n).fontSize), '0px');
    assert.match(await codeCopy.evaluate(n => getComputedStyle(n, '::before').maskImage), /data:image\/svg\+xml/, 'native code Copy must show an icon');
    assert.equal(await codeCopy.evaluate(n => n.firstChild === window.codeCopyText), true, 'do not replace React-owned text nodes');
    await codeCopy.click();
    await page.waitForFunction(() => document.querySelector('[data-code-block-banner] button').title === 'Copied');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'NATIVE CODE');
    await page.waitForFunction(() => document.querySelector('[data-code-block-banner] button').title === 'Copy');
    assert.equal(await codeCopy.evaluate(n => n.firstChild === window.codeCopyText), true);
    await page.screenshot({ path: join(home, `copy-icons-${width}.png`) });
  }, { width, hasTouch: width === 390 });
  await check('UX: effective copy confirms success and recovers after clipboard refusal', async ({ page, panel, chat, open, save }) => {
    await open(15); await save(15, 'COPY THIS'); await panel.locator('header .x').click();
    const copy = chat.locator('[data-ctxkit-projection]').getByRole('button', { name: 'Copy effective answer', exact: true });
    await copy.click();
    await copy.filter({ hasText: /^Copied$/ }).waitFor();
    assert.equal(await copy.innerText(), 'Copied');
    assert.equal(await copy.getAttribute('title'), 'Copied');
    assert.equal(await copy.locator('svg').count(), 1, 'success must remain icon-only');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'COPY THIS');
    await page.evaluate(() => {
      window.originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async () => { throw new Error('clipboard unavailable'); };
    });
    await copy.click();
    await copy.filter({ hasText: /Copy failed/ }).waitFor();
    assert.match(await copy.innerText(), /Copy failed/);
    assert.match(await copy.getAttribute('title'), /Copy failed/);
    assert.equal(await copy.locator('svg').count(), 1, 'failure must remain icon-only');
    await page.evaluate(() => { navigator.clipboard.writeText = window.originalWriteText; });
    await copy.click();
    await copy.filter({ hasText: /^Copied$/ }).waitFor();
    assert.equal(await copy.innerText(), 'Copied');
    assert.equal(await copy.isEnabled(), true);
  });
  for (const width of [1280, 390]) await check(`inline user and answer edit/restore at ${width}px`, async ({ page, panel, chat, state, settle }) => {
    const original = await chat.locator('.Sixlwa_bubble').innerHTML();
    for (const [key, initial, changed] of [['8:0', 'QUESTION', 'USER INLINE'], ['15:2', 'ANSWER', 'ANSWER INLINE']]) {
      await openTarget(chat, key);
      const inline = chat.locator('[data-ctxkit-inline]');
      const surface = chat.locator('[contenteditable]');
      await surface.waitFor();
      assert.equal(await panel.locator('dialog.wrap').isVisible(), false);
      assert.equal(await surface.innerText(), initial);
      assert.equal(await inline.locator('.restore').isDisabled(), true);
      assert.equal(await inline.evaluate(n => n.getBoundingClientRect().right <= innerWidth && n.scrollWidth <= n.clientWidth), true);
      await surface.fill(changed);
      await inline.locator('.save').click(); await inline.waitFor({ state: 'detached' }); await settle();
      const current = key.startsWith('8:') ? '108:0' : key;
      await openTarget(chat, current);
      await surface.waitFor();
      assert.equal(await surface.innerText(), changed);
      await inline.locator('.restore').click(); await confirmEdit(page, false);
      assert.equal(await surface.innerText(), changed);
      await inline.locator('.restore').click(); await confirmEdit(page);
      await inline.waitFor({ state: 'detached' }); await settle();
      assert.equal(state.commits.at(-1).restore, true);
      assert.equal(state.commits.at(-1).expected, changed);
    }
    assert.equal(state.sessions.A[0].text, 'QUESTION');
    assert.equal(state.sessions.A[1].text, 'ANSWER');
    assert.equal(await chat.locator('.Sixlwa_bubble').innerHTML(), original);
    await openTarget(chat, '208:0');
    await page.screenshot({ path: join(home, `inline-${width}.png`) });
  }, { width });
  await check('inline Thinking preserves disclosures and Answer and cancels dirty drafts safely', async ({ page, panel, chat, state, settle }) => {
    await chat.locator('[data-chat-flow-kind="assistant-step"]').evaluate(node => {
      const process = document.createElement('div');
      process.dataset.chatFlowKey = '12:turn-process15'; process.dataset.chatFlowKind = 'turn-process';
      process.innerHTML = '<button data-turn-process="15" aria-expanded="false">Thought for a while</button>';
      node.before(process);
    });
    await chat.locator('[data-turn-process]').click();
    await openTarget(chat, '15:0');
    const inline = chat.locator('[data-ctxkit-inline]');
    const body = chat.locator('[data-ctxkit-surface][contenteditable="plaintext-only"]');
    await body.waitFor();
    assert.equal(await inline.evaluate(n => n.checkVisibility()), true);
    assert.equal(await chat.locator('[data-turn-process]').getAttribute('aria-expanded'), 'true');
    assert.equal(await panel.locator('dialog.wrap').isVisible(), false);
    assert.equal(await chat.locator('[data-fold]').getAttribute('aria-expanded'), 'false');
    await body.fill('THINK INLINE');
    await body.press('Escape'); await confirmEdit(page, false);
    assert.equal(await body.innerText(), 'THINK INLINE');
    await openTarget(chat, '8:0');
    await confirmEdit(page, false);
    assert.equal(await chat.locator('[data-ctxkit-inline]').count(), 1);
    assert.equal(await body.innerText(), 'THINK INLINE');
    await body.press('Control+Enter');
    await inline.waitFor({ state: 'detached' }); await settle();
    assert.equal(state.sessions.A[1].targets[0].text, 'THINK INLINE');
    assert.equal(state.sessions.A[1].targets[1].text, 'ANSWER');
  });
  await check('inline session draft survives leaving and returning through a pencil', async ({ panel, chat, row, state, switchSession }) => {
    await openTarget(chat, '15:2');
    await chat.locator('[contenteditable]').fill('UNSAVED INLINE SESSION A');
    await switchSession('B');
    assert.equal(await chat.locator('[data-ctxkit-inline]').count(), 0);
    await switchSession('A');
    await openTarget(chat, '15:2');
    await row(15).locator('textarea').waitFor();
    assert.equal(await row(15).locator('textarea').inputValue(), 'UNSAVED INLINE SESSION A');
    assert.equal(await panel.locator('.row.open').count(), 1);
    assert.equal(state.commits.length, 0);
  });
  await check('inline removal recovers draft in panel; unknown layout uses panel without hiding text', async ({ page, panel, chat, row, settle }) => {
    await openTarget(chat, '15:2');
    const inline = chat.locator('[data-ctxkit-inline]');
    await chat.locator('[contenteditable]').fill('KEEP REMOVED DRAFT');
    await chat.locator('._markdown_kcgor_5').evaluate(n => n.remove()); await settle();
    await panel.locator('dialog.wrap').waitFor({ state: 'visible' });
    assert.equal(await panel.locator('dialog.wrap').isVisible(), true);
    assert.equal(await row(15).locator('textarea').inputValue(), 'KEEP REMOVED DRAFT');
    await panel.locator('header .x').click(); await confirmEdit(page);
    await openTarget(chat, '15:2');
    await panel.locator('dialog.wrap').waitFor({ state: 'visible' });
    assert.equal(await panel.locator('dialog.wrap').isVisible(), true);
    assert.equal(await chat.locator('[data-ctxkit-inline]').count(), 0);
  });
  for (const [key, name] of [
    ['8:0', 'Edit message (seq 8, block 0)'],
    ['15:2', 'Edit answer (seq 15, block 2)'],
    ['15:0', 'Edit thinking (seq 15, block 0)']
  ]) await check(`pencil accessible name: ${name}`, async ({ chat }) => {
    const pin = chat.locator(`[data-ctxkit-for="${key}"]`);
    assert.equal(await pin.locator('button').getAttribute('title'), name);
    assert.equal(await pin.getByRole('button', { name, exact: true, includeHidden: true }).count(), 1,
      'the accessible name must include the target and position, not just the pencil glyph');
  });
  await check('multi-target chooser accessible name includes choose-a-block instruction', async ({ page, chat, row, state, refresh, settle }) => {
    state.sessions.A[1].targets.push(target(6, 'text', 'SECOND ANSWER'));
    await refresh(); await settle();
    const pin = chat.locator('[data-ctxkit-for="15"]');
    const name = 'Edit message (choose a block)';
    assert.equal(await pin.locator('button').getAttribute('title'), name);
    assert.equal(await pin.getByRole('button', { name, exact: true }).count(), 1,
      'the chooser accessible name must match its final title');
    // And the text of that message opens the block chooser rather than guessing a block: a
    // chooser names no block of its own, so it answers for every text region of its message.
    await chat.locator('._markdown_kcgor_5').click(); await settle();
    const chooserState = await chat.locator('[data-ctxkit-for="15"]').evaluate((n) => ({
      regions: (n.regions || []).map((region) => region.tagName.toLowerCase() + '.' + String(region.className || '').split(' ')[0]
        + '[mark=' + (region.hasAttribute('data-ctxkit-edit') ? 'yes' : 'no') + ']'),
      anchor: n.anchor.tagName.toLowerCase() + '.' + String(n.anchor.className || '').split(' ')[0],
      action: typeof n.open, buttonHidden: n.shadowRoot.querySelector('button').hidden,
    }));
    const surfaceState = {
      inline: await chat.locator('[data-ctxkit-inline]').count(),
      editable: await chat.locator('[contenteditable]').count(),
      modal: await page.locator('#dsh-context-kit-editor dialog.wrap').isVisible(),
    };
    // A message with more than two targets has no single block to open, so the panel answers with
    // its chooser surface (the named panel, not an inline editor). What matters is that the text
    // opened an editor and that every block is on offer, rather than one of them being guessed.
    assert.ok(surfaceState.modal || surfaceState.inline === 1,
      `clicking the text of a message with more than two targets must open its editor (${JSON.stringify(chooserState)} ${JSON.stringify(surfaceState)})`);
    const offers = await row(15).locator('select.target option').count();
    assert.equal(offers, 3, 'the chooser must offer every block instead of opening one of them');
    await page.locator('#dsh-context-kit-editor').getByRole('button', { name: 'Close', exact: true }).click(); await settle();
  });
  await check('pointer hover stays native while keyboard focus marks the text', async ({ page, panel, chat, settle }) => {
    assert.equal(await page.evaluate(() => matchMedia('(hover: hover)').matches), true);
    const pin = chat.locator('[data-ctxkit-for="8:0"]');
    const button = pin.locator('button');
    const region = chat.locator('.Sixlwa_bubble');
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1');
    // Pointer hover belongs to the shell. A real pointer over the marked region must not add a
    // second ring or halo; keyboard focus remains the explicit plugin affordance.
    const paint = () => region.evaluate(n => {
      const style = getComputedStyle(n);
      return { outline: style.outlineStyle + ' ' + style.outlineWidth, shadow: style.boxShadow };
    });
    await page.mouse.move(0, 0); await settle();
    assert.deepEqual(await paint(), { outline: 'none 0px', shadow: 'none' }, 'resting text has plugin paint');
    await region.hover(); await settle();
    assert.deepEqual(await paint(), { outline: 'none 0px', shadow: 'none' },
      'pointer hover adds a second outline or glow to the shell');
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1');
    await panel.locator('.launch').hover(); await settle();
    assert.deepEqual(await paint(), { outline: 'none 0px', shadow: 'none' }, 'moving the pointer changed plugin paint');
    assert.equal(await pin.evaluate(n => n.style.opacity), '1');
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1');
    // The collapsed chip is not dead: focusing it keeps the reader's affordance on the text itself,
    // because no chip is painted in any state.
    await button.focus(); await settle();
    assert.equal(await button.evaluate(n => n === n.getRootNode().activeElement), true);
    assert.equal(await pin.evaluate(n => n.matches(':focus-within')), true);
    const shown = await button.boundingBox();
    assert.ok(shown.width <= 1 && shown.height <= 1, `the focused pin must stay collapsed (got ${shown.width}x${shown.height})`);
    const focused = await paint();
    assert.match(focused.outline, /solid 2px/u, `keyboard focus must ring the marked text, got: ${JSON.stringify(focused)}`);
    assert.equal(focused.shadow, 'none', `keyboard focus must not restore the removed halo: ${JSON.stringify(focused)}`);
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1',
      'keyboard focus must override the opacity left by mouseleave');
    await page.keyboard.press('Tab'); await settle();
    assert.equal(await pin.evaluate(n => n.matches(':focus-within')), false);
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1');
  });
  await check('the message text is the button: one click in, and the shell keeps every other click', async ({ page, chat, settle }) => {
    const answer = '._markdown_kcgor_5';
    const inline = () => chat.locator('[data-ctxkit-inline]').count();
    // The collapsed chip's keyboard activation comes first, while the row is untouched: the
    // pointer path must not have cost the keyboard one.
    await chat.locator('[data-ctxkit-for="15:2"] button').first().press('Enter'); await settle();
    assert.equal(await inline(), 1, 'Enter on the collapsed chip must open the editor');
    await chat.locator('[data-ctxkit-inline] .cancel').click(); await settle();
    assert.equal(await inline(), 0);
    // A plain click on the text opens the editor on exactly that block.
    await chat.locator(answer).click(); await settle();
    assert.equal(await inline(), 1, 'clicking the answer text must open its editor');
    assert.equal(await chat.locator('[contenteditable]').getAttribute('contenteditable'), 'plaintext-only');
    await chat.locator('[data-ctxkit-inline] .cancel').click(); await settle();
    assert.equal(await inline(), 0, 'the inline editor must close on Cancel');
    // A right click is the reader's own menu.
    await chat.locator(answer).click({ button: 'right' }); await settle();
    assert.equal(await inline(), 0, 'a right click must not open the editor');
    // A link, a piece of code and a control inside the text keep their own meaning.
    await chat.locator(answer).evaluate((n) => {
      const link = document.createElement('a');
      link.href = '#probe'; link.textContent = 'a link';
      link.addEventListener('click', (event) => event.preventDefault());
      const code = document.createElement('pre');
      code.innerHTML = '<code>probe()</code>';
      const control = document.createElement('button');
      control.type = 'button'; control.textContent = 'a control';
      n.append(link, code, control);
    });
    for (const selector of ['a', 'code', 'button']) {
      await chat.locator(`${answer} ${selector}`).click(); await settle();
      assert.equal(await inline(), 0, `a click on ${selector} inside the text must not open the editor`);
    }
    // A click made while text is selected belongs to the selection.
    await chat.locator(answer).evaluate((n) => {
      const range = document.createRange(); range.selectNodeContents(n);
      const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      window.probeSelected = selection.toString().length;
    });
    assert.ok(await page.evaluate(() => window.probeSelected) > 0, 'the probe must have selected text');
    await chat.locator(answer).click(); await settle();
    assert.equal(await inline(), 0, 'a click made while text is selected must not open the editor');
    await page.evaluate(() => document.getSelection().removeAllRanges());
    // And a drag that selects is left alone rather than opening underneath the selection.
    await page.mouse.move(0, 0);
    const box = await chat.locator(answer).boundingBox();
    await page.mouse.move(box.x + 4, box.y + 4); await page.mouse.down();
    await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4, { steps: 6 }); await page.mouse.up();
    await settle();
    assert.equal(await inline(), 0, 'selecting text with the mouse must not open the editor');
    assert.ok(await page.evaluate(() => document.getSelection().toString().length) > 0, 'the drag must still select text');
    await page.evaluate(() => document.getSelection().removeAllRanges());
    // The user message answers for its own bubble, not for the row around it.
    await chat.locator('.Sixlwa_bubble').click(); await settle();
    assert.equal(await inline(), 1, 'clicking the user bubble must open its editor');
    assert.equal(await chat.locator('[data-ctxkit-inline]').evaluate(n => n.getAttribute('data-ctxkit-inline')), '8:0');
    await chat.locator('[data-ctxkit-inline] .cancel').evaluate(n => n.click()); await settle();
    assert.equal(await inline(), 0);
  });
  await check('touch/coarse: the collapsed chip stays visible to assistive tech without a hover state', async ({ page, panel, chat, settle }) => {
    assert.equal(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches), true);
    const pin = chat.locator('[data-ctxkit-for="8:0"]');
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1');
    // A finger has no hover, and the chip has no room: the touch target is the message text, so
    // what must survive here is the chip's focusable presence, not any pointer state.
    await chat.locator('[data-ctxkit-for="8:0"]').evaluate((n) => n.closest('[data-chat-flow-key]').dispatchEvent(new Event('mouseenter')));
    await settle();
    assert.equal(await pin.evaluate(n => n.style.opacity), '1');
    assert.equal(await pin.evaluate(n => n.matches(':focus-within')), false);
    assert.equal(await pin.evaluate(n => getComputedStyle(n).opacity), '1',
      'hover-none visibility must override the opacity left by mouseleave without focus');
    const resting = await pin.evaluate((n) => {
      const box = n.getBoundingClientRect();
      return { width: box.width, height: box.height, focusable: !!n.shadowRoot.querySelector('button'),
        mark: (n.regions || []).some((region) => region.getAttribute('data-ctxkit-edit') === '') };
    });
    assert.equal(resting.width, 0, 'the touch pin must take no room either');
    assert.equal(resting.focusable, true, 'the touch pin must keep its focusable button');
    assert.equal(resting.mark, true, 'the touch pin must leave its text marked');
  }, { width: 390, hasTouch: true });
  await check('page-local controller: two tabs share storage, not selection or pending responses', async ({ page, context, panel, chat, row, state, open, hold, refresh, settle, save }) => {
    const pending = hold('list'); await refresh(); await pending.started;
    const other = await context.newPage();
    await other.goto('https://editor.invalid/'); await boot(other, 'B');
    pending.release(); await settle();
    assert.equal(await page.evaluate(() => window.view.getSnapshot().current), 'A');
    assert.match(await page.evaluate(() => localStorage.getItem('dsh.sessions.current')), /B/);
    await page.bringToFront();
    await open(15);
    assert.equal(await row(15).locator('textarea').inputValue(), 'ANSWER');
    await save(15, 'ONLY TAB A');
    assert.equal(state.commits.at(-1).sessionId, 'A');
    assert.equal(state.sessions.B[0].text, 'SESSION B');
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'ONLY TAB A');
    await panel.locator('header .x').click();
    await other.bringToFront();
    await other.locator('#dsh-context-kit-editor .launch').click();
    assert.equal(await other.locator('#dsh-context-kit-editor li[data-seq="15"] .text').innerText(), 'SESSION B');
    await other.close();
  });
  for (const width of [1280, 390]) await check(`startup selection: quiet waiting, automatic recovery and real errors at ${width}`, async ({ page, panel, chat, row, state, settle }) => {
    assert.equal(state.requests.length, 0, 'no session may be guessed before the bridge mounts');
    assert.equal(await panel.locator('.notice').isVisible(), false, 'normal startup must not show an error toast');
    assert.equal(await panel.locator('footer').getAttribute('class'), '');
    assert.match(await panel.locator('footer').textContent(), /Waiting for a conversation/);
    await page.evaluate(() => { window.view.setCurrent(undefined); window.mountClient(); });
    await settle();
    await panel.locator('.launch').click();
    assert.equal(state.requests.length, 0, 'a mounted bridge without selection must still fail closed');
    assert.equal(await panel.locator('footer').getAttribute('class'), '');
    assert.match(await panel.locator('footer').innerText(), /Waiting for a conversation/);
    await page.evaluate(() => window.view.setCurrent('A')); await settle();
    assert.equal(await row(15).locator('.text').innerText(), 'ANSWER');
    assert.equal(await chat.locator('[data-ctxkit-pencil]').count(), 3);
    await panel.locator('header .x').click();
    const requests = state.requests.length;
    await page.evaluate(() => window.view.setCurrent(undefined));
    assert.equal(await panel.locator('.notice').isVisible(), false, 'temporary selection gaps must not show an error toast');
    assert.equal(await chat.locator('[data-ctxkit-pencil]').count(), 0);
    await settle();
    assert.equal(state.requests.length, requests, 'no requests may use the departing session');
    assert.equal(await panel.locator('footer').getAttribute('class'), '');
    await page.evaluate(() => window.view.setCurrent('A')); await settle();
    assert.equal(await chat.locator('[data-ctxkit-pencil]').count(), 3, 'editing must recover automatically');
    assert.equal(await panel.locator('.notice').isVisible(), false);
    state.listError = true;
    await panel.locator('.launch').click(); await settle();
    assert.equal(await panel.locator('footer').getAttribute('class'), 'err', 'real list failures must remain visible');
    assert.match(await panel.locator('footer').innerText(), /list unavailable/);
    assert.equal(await chat.locator('[data-ctxkit-pencil]').count(), 0);
    assert.equal(state.commits.length, 0);
  }, { width, hasTouch: width === 390, mount: false });
  await check('controller bridge: late init, synchronous empty selection and disposal fail closed', async ({ page, panel, chat, row, state, open, save, settle }) => {
    assert.equal(state.requests.length, 0, 'storage is not authority before the client bridge mounts');
    await panel.locator('.launch').click();
    assert.match(await panel.locator('footer').innerText(), /Waiting for a conversation/);
    await page.evaluate(() => window.mountClient()); await settle();
    await row(15).locator('.edit').click(); await save(15, 'VISIBLE EFFECTIVE');
    await row(15).locator('.edit').click(); await row(15).locator('textarea').fill('UNSAVED');
    const commits = state.commits.length;
    const cleared = await page.evaluate(() => {
      window.view.setCurrent(undefined);
      return { rows: document.querySelector('#dsh-context-kit-editor').shadowRoot.querySelectorAll('li').length,
        projections: document.querySelectorAll('[data-ctxkit-projection], [data-ctxkit-pencil]').length };
    });
    assert.deepEqual(cleared, { rows: 0, projections: 0 }, 'cleanup must happen within the controller notification');
    assert.equal(await panel.locator('header .x').evaluate(n => n === n.getRootNode().activeElement), true);
    await settle(); assert.equal(state.commits.length, commits);
    await page.evaluate(() => window.view.setCurrent('A')); await settle();
    assert.equal(await row(15).locator('textarea').inputValue(), 'UNSAVED');
    await page.evaluate(() => window.disposeClient());
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0);
    assert.equal(await chat.locator('._markdown_kcgor_5').evaluate(n => n.style.display), '');
    assert.equal(await page.evaluate(() => window.view.subscribers()), 0);
    assert.match(await panel.locator('footer').innerText(), /Waiting for a conversation/);
  }, { mount: false });
  await check('fast provider dispose/remount reloads the same session and retained rows', async ({ page, panel, chat, row, state, settle }) => {
    await panel.locator('.launch').click(); await row(15).locator('.text').waitFor(); await settle();
    const source = await chat.locator('._markdown_kcgor_5').elementHandle();
    const lists = state.requests.filter(request => request.method.endsWith('.list')).length;
    state.sessions.A[1] = entry(15, [target(0, 'reasoning', '**THINK A**\nsecond line'),
      target(2, 'text', 'AFTER FAST RETURN', { edited: true, changed: true, editStatus: 'applied' })]);
    const cleared = await page.evaluate(() => {
      window.disposeClient();
      const rows = document.querySelector('#dsh-context-kit-editor').shadowRoot.querySelectorAll('li').length;
      window.mountClient();
      return rows;
    });
    assert.equal(cleared, 0);
    await settle();
    assert.equal(state.requests.filter(request => request.method.endsWith('.list')).length, lists + 1,
      'A -> unavailable -> A in one task must still fetch a fresh list');
    assert.equal(await row(15).locator('.text').innerText(), 'AFTER FAST RETURN');
    assert.equal(await chat.locator('[data-ctxkit-pencil]').count(), 3);
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'AFTER FAST RETURN');
    assert.equal(await source.evaluate(node => node.isConnected && node.checkVisibility()), true,
      'same-session provider recovery must keep the existing Chat rows usable');
  });
  await check('session transition refuses retained old Chat rows until the keyed boundary remounts', async ({ page, panel, chat, row, state, open, save, refresh, settle, hold, switchSession }) => {
    await open(15); await save(15, 'EDIT A');
    const oldSource = await chat.locator('._markdown_kcgor_5').elementHandle();
    state.sessions.B = [entry(15, [target(2, 'text', 'EDIT B', { edited: true, changed: true, editStatus: 'applied' })]),
      entry(99, [target(2, 'text', 'B LATE ROW', { edited: true, changed: true, editStatus: 'applied' })])];
    const pending = hold('list', 'B');
    await page.evaluate(html => {
      // This extra A row has no entry and has not reached the mutation-observer pass yet.
      document.querySelector('main > [data-chat-flow]').insertAdjacentHTML('beforeend', html);
      window.view.setCurrent('B');
    }, assistantRow(99));
    await pending.started;
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0);
    assert.equal(await oldSource.evaluate(node => node.style.display), '');
    pending.release(); await settle();
    assert.equal(await row(15).locator('.text').innerText(), 'EDIT B', 'the panel may load B before Chat finishes switching');
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0,
      'neither matched nor previously unowned A rows may receive B controls or projections');
    assert.deepEqual(await chat.locator('._markdown_kcgor_5').allTextContents(), ['ANSWER', 'ANSWER']);
    await refresh(); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0,
      'another fetch must not adopt recycled cross-session nodes');
    await switchSession('B');
    assert.equal(await oldSource.evaluate(node => node.isConnected), false);
    assert.equal(await chat.locator('[data-ctxkit-for="15:2"]').count(), 1);
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'EDIT B');
    assert.equal(await chat.locator('._markdown_kcgor_5').isVisible(), true);
  });
  await check('B2/B3/B5: answer default, selected chars, exclusive draft and target guard', async ({ page, row, open }) => {
    await open(15);
    assert.equal(await row(15).locator('textarea').inputValue(), 'ANSWER');
    assert.match(await row(15).locator('.meta').innerText(), /6 chars/);
    await row(15).locator('textarea').fill('UNSAVED');
    await row(8).locator('.edit').click();
    await confirmEdit(page, false);
    assert.equal(await row(15).locator('textarea').inputValue(), 'UNSAVED');
    assert.equal(await row(8).getAttribute('class'), 'row');
    await row(15).locator('select').selectOption('0');
    await confirmEdit(page, false);
    assert.equal(await row(15).locator('select').inputValue(), '2');
    assert.equal(await row(15).locator('textarea').inputValue(), 'UNSAVED');
    await row(8).locator('.edit').click();
    await confirmEdit(page);
    assert.equal(await page.locator('#dsh-context-kit-editor .row.open').count(), 1);
    assert.match(await page.locator('#dsh-context-kit-editor footer').innerText(), /message/i);
    await row(8).locator('.cancel').click();
    await row(16).locator('.edit').click();
    assert.equal(await row(16).locator('textarea').inputValue(), 'ONLY THINK');
  });
  await check('B2/B3: picker saves thinking explicitly; legacy user fallback says message', async ({ page, panel, row, state, open, save }) => {
    await open(15);
    await row(15).locator('select').selectOption('0');
    assert.equal(await row(15).locator('textarea').inputValue(), '**THINK A**\nsecond line');
    assert.match(await row(15).locator('.meta').innerText(), /23 chars/);
    await save(15, 'THINKING VIA PICKER');
    assert.equal(state.commits[0].block, 0);
    assert.equal(state.commits[0].expected, '**THINK A**\nsecond line');
    assert.match(await panel.locator('footer').innerText(), /thinking.*next model request/i);
    const user = state.sessions.A[0];
    delete user.targets;
    await panel.locator('header .x').click();
    await open(8);
    assert.match(await panel.locator('footer').innerText(), /message/i);
    assert.equal(await row(8).locator('textarea').inputValue(), 'QUESTION');
    assert.equal(await page.locator('main > [data-chat-flow] [data-ctxkit-for="8"] button').getAttribute('title'), 'Edit message (seq 8)');
  });
  await check('B1/B2/B4/B6: save effective answer, second expected, safe shadow projection and thinking fold', async ({ page, panel, chat, row, state, open, save, settle }) => {
    const trajectory = await page.locator('[data-trajectory-scroll]').innerHTML();
    await open(15);
    await save(15, 'ANSWER B <img onerror=alert(1)>');
    assert.equal(state.commits[0].block, 2);
    assert.equal(state.commits[0].expected, 'ANSWER');
    assert.match(await panel.locator('footer').innerText(), /answer.*next model request/i);
    assert.doesNotMatch(await row(15).locator('.meta').innerText(), /\bwire\b/);
    assert.match(await row(15).locator('.meta').innerText(), /edited/i);
    const effective = chat.locator('._markdown_kcgor_5');
    assert.equal(await effective.first().innerText(), 'ANSWER B <img onerror=alert(1)>');
    assert.equal(await effective.isVisible(), true, 'effective text stays in the native Markdown container');
    assert.equal(await effective.locator('img').count(), 0, 'edited HTML remains literal text');
    await panel.locator('header .x').click();
    await chat.locator('[data-ctxkit-projection]').getByRole('button', { name: 'Copy effective answer', exact: true }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'ANSWER B <img onerror=alert(1)>');
    assert.equal(await page.evaluate(() => window.nativeCopy()), 'ANSWER');
    await open(15);
    assert.equal(await row(15).locator('textarea').inputValue(), state.sessions.A[1].text);
    await save(15, 'ANSWER C');
    assert.equal(state.commits[1].expected, 'ANSWER B <img onerror=alert(1)>');
    await panel.locator('header .x').click();
    await open(15); await row(15).locator('select').selectOption('0');
    assert.equal(await row(15).locator('textarea').inputValue(), '**THINK A**\nsecond line');
    await save(15, '**THINK B**\nprivate second line');
    assert.equal(state.commits[2].expected, '**THINK A**\nsecond line');
    assert.match(await panel.locator('footer').innerText(), /thinking.*next model request/i);
    await panel.locator('header .x').click();
    const think = chat.locator('[data-variant="think"]');
    assert.equal(await chat.locator('[data-process-reasoning]').getAttribute('hidden'), 'until-found');
    await chat.locator('[data-process-reasoning]').evaluate(n => n.removeAttribute('hidden')); await settle();
    assert.equal(await think.locator('.effective-text').innerText(), 'THINK B');
    assert.equal(await think.locator('.lcKema_summaryText').evaluate(n => n.style.display), 'none');
    await think.evaluate(n => {
      const hidden = document.createElement('div'); hidden.className = 'lcKema_thinkBody'; hidden.hidden = true;
      hidden.textContent = 'HIDDEN ORIGINAL'; n.append(hidden);
    });
    await settle();
    assert.equal(await think.locator('.effective-text').count(), 1, 'a mounted but collapsed body must not reveal full thinking');
    await think.locator('.lcKema_thinkBody').evaluate(n => n.remove());
    await think.locator('[data-fold]').click(); await settle();
    assert.equal(await think.locator('.lcKema_thinkBody').innerText(), '**THINK B**\nprivate second line');
    assert.equal(await think.locator('.lcKema_thinkBody').evaluate(n => n.style.display), '');
    await think.locator('[data-fold]').click(); await settle();
    assert.equal(await think.locator('.effective-text').innerText(), 'THINK B');
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'ANSWER C');
    assert.equal(await chat.locator('[data-tool]').innerText(), 'TOOL ORIGINAL\nTool action');
    assert.equal(await chat.locator('img').count(), 2);
    assert.equal(await page.locator('[data-trajectory-scroll]').innerHTML(), trajectory);
    assert.equal(await page.locator('#outside [data-ctxkit-pencil]').count(), 0);
    assert.equal(await page.evaluate(() => window.originals.every(n => n.isConnected) && window.ledger.text === 'ANSWER'), true);
  });
  await check('B1/B4: durable provenance, repeated new seq, reload and transcript beyond 40', async ({ page, panel, chat, row, state, open, save, settle, refresh }) => {
    await open(8); await save(8, 'MESSAGE B');
    assert.equal(await chat.locator('.Sixlwa_bubble').innerText(), 'MESSAGE B', 'effective text stays in the native user bubble');
    await row(108).locator('.edit').click(); await save(108, 'MESSAGE C');
    assert.equal(state.commits[1].expected, 'MESSAGE B');
    assert.equal(state.commits[1].id, 'replacement-108');
    assert.match(await panel.locator('footer').innerText(), /message.*unchanged/i);
    for (let n = 1000; n < 1045; n++) state.sessions.A.push(entry(n, [target(0, 'text', 'TAIL')]));
    await panel.locator('header .x').click();
    await page.reload();
    await boot(page);
    await settle();
    assert.equal(await chat.locator('[data-ctxkit-for="208:0"]').count(), 1);
    assert.equal(await chat.locator('.Sixlwa_bubble').innerText(), 'MESSAGE C');
    await openTarget(chat, '208:0');
    assert.equal(await chat.locator('[contenteditable]').innerText(), 'MESSAGE C');
    state.sessions.A[0].originId = 'unrelated';
    await refresh(); await settle();
    assert.equal(await chat.locator('[data-ctxkit-for="208:0"]').count(), 0);
    assert.equal(await chat.locator('.Sixlwa_bubble').isVisible(), true);
  });
  await check('B4: re-render, streaming, failed mapping, removal and refusal restore originals', async ({ page, chat, state, refresh, settle }) => {
    Object.assign(state.sessions.A[1].targets[1], { text: 'EFFECTIVE', chars: 9, edited: true, changed: true, editStatus: 'applied' });
    await refresh(); await settle();
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'EFFECTIVE');
    await chat.locator('._markdown_kcgor_5').evaluate(n => { window.detachedSource = n; const next = n.cloneNode(true); next.style.removeProperty('display'); n.replaceWith(next); });
    await settle();
    assert.equal(await page.evaluate(() => window.detachedSource.style.display), '');
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 1);
    await chat.locator('[data-ctxkit-projection]').evaluate(n => n.remove()); await settle();
    assert.equal(await chat.locator('._markdown_kcgor_5').innerText(), 'EFFECTIVE');
    await chat.locator('.hWmORq_root').evaluate(n => n.setAttribute('data-streaming', 'true')); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 0);
    assert.equal(await chat.locator('._markdown_kcgor_5').isVisible(), true);
    await chat.locator('.hWmORq_root').evaluate(n => n.removeAttribute('data-streaming')); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 1);
    state.listError = true; await refresh(); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0);
    assert.equal(await chat.locator('._markdown_kcgor_5').isVisible(), true);
    state.listError = false; await refresh(); await settle();
    await chat.locator('._markdown_kcgor_5').evaluate(n => n.className = 'fixture_markdown_unknown'); await settle();
    assert.equal(await chat.locator('.fixture_markdown_unknown').isVisible(), true);
    // A layout the Chat cannot paint keeps the original block and offers only Restore: no second copy
    // of the edited text and no note about the layout.
    assert.equal(await chat.locator('[data-ctxkit-projection] .effective-text').count(), 0);
    assert.equal(await chat.locator('[data-ctxkit-projection] .badge').count(), 0);
    assert.match(await chat.locator('[data-ctxkit-projection] button').innerText(), /^Restore original answer$/i);
    Object.assign(state.sessions.A[1].targets[1], { changed: false, editStatus: 'refused' });
    await refresh(); await settle();
    assert.match(await chat.locator('[data-ctxkit-projection] .badge').innerText(), /refused/i);
    assert.equal(await chat.locator('[data-ctxkit-projection] .effective-text').count(), 0);
    state.sessions.A = []; await refresh(); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection], [data-ctxkit-pencil]').count(), 0);
  });
  await check('B4: sparse multi-text blocks, signed disclosure, media fallback and recycled rows', async ({ page, chat, state, refresh, settle }) => {
    state.sessions.A[1].targets.push(target(6, 'text', 'SECOND EFFECTIVE', { edited: true, changed: true, editStatus: 'applied' }));
    Object.assign(state.sessions.A[1].targets[1], { text: 'FIRST EFFECTIVE', chars: 15, edited: true, changed: true, editStatus: 'applied' });
    await chat.locator('.hWmORq_body').evaluate(body => {
      const text = document.createElement('div'); text.className = 'other_markdown'; text.textContent = 'SECOND ORIGINAL'; body.append(text);
    });
    await chat.evaluate((flow, html) => flow.insertAdjacentHTML('beforeend', html), assistantRow(17));
    await refresh(); await settle();
    assert.deepEqual(await chat.locator('._markdown_kcgor_5, .other_markdown').allTextContents(), ['FIRST EFFECTIVE', 'SECOND EFFECTIVE', 'ANSWER']);
    assert.equal(await chat.locator('[data-ctxkit-for="17:0"]').count(), 1);
    assert.equal(await chat.locator('[data-ctxkit-for="17:1"]').count(), 1);
    const signed = chat.locator('[data-chat-flow-key="14:assistant-step17:1"] [data-variant="think"]');
    assert.equal(await signed.locator('[data-ctxkit-projection]').count(), 0);
    assert.equal(await signed.locator('.lcKema_summaryText').evaluate(n => n.style.display), '');
    const assistant = chat.locator('[data-chat-flow-key="14:assistant-step15:1"]');
    await assistant.locator('._markdown_kcgor_5').evaluate(n => { const img = document.querySelector('img').cloneNode(); n.append(img); });
    await settle();
    assert.equal(await assistant.locator('._markdown_kcgor_5').isVisible(), true, 'media in Markdown must remain visible');
    assert.equal(await assistant.locator('[data-ctxkit-projection="2"] .badge').count(), 0);
    assert.equal(await assistant.locator('[data-ctxkit-projection="2"] .effective-text').count(), 0);
    assert.match(await assistant.locator('[data-ctxkit-projection="2"] button').innerText(), /^Restore original answer$/i);
    await assistant.evaluate(n => n.setAttribute('data-chat-flow-key', '14:assistant-step999:1')); await settle();
    assert.equal(await assistant.locator('[data-ctxkit-projection]').count(), 0);
    const recycled = chat.locator('[data-chat-flow-key="14:assistant-step999:1"]');
    assert.equal(await recycled.locator('.other_markdown').isVisible(), true);
    await recycled.evaluate(n => n.setAttribute('data-chat-flow-key', '14:assistant-step15:1')); await settle();
    await assistant.evaluate(n => { window.removedRow = n; n.remove(); }); await settle();
    assert.equal(await page.evaluate(() => window.removedRow.querySelector('.other_markdown').style.display), '');
    assert.equal(await page.evaluate(() => window.removedRow.querySelectorAll('[data-ctxkit-projection], [data-ctxkit-pencil]').length), 0);
  });
  await check('B1/B5: same-shape focus refresh, session drafts and list/save races', async ({ page, panel, row, chat, open, state, refresh, focusRefresh, settle, switchSession, hold }) => {
    await open(15); await row(15).locator('textarea').fill('PRESERVED DRAFT');
    const oldList = hold('list'); await focusRefresh(); await oldList.started;
    await switchSession('B'); oldList.release(); await settle();
    assert.equal(await panel.locator('textarea:visible').count(), 0);
    assert.match(await row(15).locator('.text').innerText(), /SESSION B/);
    assert.equal(await chat.locator('[data-ctxkit-for="8:0"]').count(), 0);
    await switchSession('A');
    assert.equal(await row(15).locator('textarea').inputValue(), 'PRESERVED DRAFT');
    await row(15).locator('textarea').fill('ANSWER'); await row(15).locator('.cancel').click();
    state.sessions.A[1].targets[1].text = 'EXTERNAL'; state.sessions.A[1].targets[1].chars = 8;
    state.sessions.A[1].text = 'EXTERNAL'; state.sessions.A[1].chars = 8;
    await refresh(); await settle(); await row(15).locator('.edit').click();
    assert.equal(await row(15).locator('textarea').inputValue(), 'EXTERNAL');
    const oldSave = hold('commit'); await row(15).locator('textarea').fill('SAVED A'); await row(15).locator('.save').click(); await oldSave.started;
    await switchSession('B'); oldSave.release(); await settle();
    assert.doesNotMatch(await panel.locator('footer').innerText(), /Saved|answer.*next request/i);
    assert.equal(await row(15).locator('.text').innerText(), 'SESSION B');
    state.sessions.B[0].targets[0].text = 'LATE B'; state.sessions.B[0].text = 'LATE B';
    const oldForeground = hold('list', 'B'); await panel.locator('header .x').click(); await panel.locator('.launch').click(); await oldForeground.started;
    await switchSession('A'); oldForeground.release(); await settle();
    assert.doesNotMatch(await row(15).locator('.text').innerText(), /LATE B/);
  });
  await check('stale refusal retains draft; unedited targets have no edited badge', async ({ page, panel, row, chat, state, open }) => {
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 0);
    await open(15);
    assert.doesNotMatch(await row(15).locator('.meta').innerText(), /edited/i);
    state.sessions.A[1].targets[1].text = 'CHANGED ELSEWHERE';
    await row(15).locator('textarea').fill('STALE DRAFT'); await row(15).locator('.save').click();
    await page.waitForFunction(() => document.querySelector('#dsh-context-kit-editor').shadowRoot.querySelector('footer').className === 'err');
    assert.equal(await row(15).locator('textarea').inputValue(), 'STALE DRAFT');
    assert.match(await panel.locator('footer').innerText(), /Not saved/);
    assert.equal(await row(17).locator('option').count(), 2);
  });
  await check('B5: delayed post-save reload cannot leave two rows open or erase the next draft', async ({ panel, row, open, hold, settle }) => {
    await open(15);
    const reload = hold('list');
    await row(15).locator('textarea').fill('SAVED ANSWER'); await row(15).locator('.save').click(); await reload.started;
    await row(8).locator('.edit').click(); await row(8).locator('textarea').fill('NEXT DRAFT');
    assert.equal(await panel.locator('.row.open').count(), 1);
    reload.release(); await settle();
    assert.equal(await panel.locator('.row.open').count(), 1);
    assert.equal(await row(8).locator('textarea').inputValue(), 'NEXT DRAFT');
  });
  await check('multi-text user: edit A then B, one aggregate Chat bubble and per-block picker', async ({ page, panel, chat, row, state, open, save, refresh, settle }) => {
    assert.equal(state.sessions.A[0].text, 'AB');
    await panel.locator('.launch').click();
    assert.equal(await row(8).locator('.text').innerText(), 'AB');
    await row(8).locator('.edit').click();
    assert.equal(await row(8).locator('textarea').inputValue(), 'A');
    await save(8, 'X');
    assert.deepEqual(state.sessions.A[0].targets.map(t => t.text), ['X', 'B']);
    assert.equal(await chat.locator('.Sixlwa_bubble').isVisible(), true);
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 1);
    assert.equal(await chat.locator('.Sixlwa_bubble').innerText(), 'XB');
    await row(108).locator('.edit').click(); await row(108).locator('select').selectOption('1');
    assert.equal(await row(108).locator('textarea').inputValue(), 'B');
    await save(108, 'Y');
    assert.deepEqual(state.commits.map(c => [c.block, c.expected]), [[0, 'A'], [1, 'B']]);
    assert.deepEqual(state.sessions.A[0].targets.map(t => t.text), ['X', 'Y']);
    assert.equal(await chat.locator('.Sixlwa_bubble').innerText(), 'XY');
    assert.equal(await row(208).locator('.text').innerText(), 'XY');
    await chat.locator('.Sixlwa_bubble').evaluate(n => {
      const duplicate = n.cloneNode(true); duplicate.style.removeProperty('display'); n.after(duplicate);
    });
    await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 0, 'ambiguous user layout cannot be projected');
    assert.deepEqual(await chat.locator('.Sixlwa_bubble').evaluateAll(nodes => nodes.map(n => n.style.display)), ['', '']);
    await chat.locator('.Sixlwa_bubble').last().evaluate(n => n.remove());
    state.sessions.A[0].editable = false; state.sessions.A[0].reason = 'this message carries no text block, and a durable edit rewrites the text of a message';
    await refresh(); await settle();
    assert.equal(await chat.locator('[data-ctxkit-projection]').count(), 0, 'mixed user content stays untouched');
    assert.equal(await chat.locator('.Sixlwa_bubble').evaluate(n => n.style.display), '');
  }, { rows: [entry(8, [target(0, 'text', 'A', { label: 'Message' }), target(1, 'text', 'B', { label: 'Message' })],
    { type: 'user/message', id: 'u1', originId: 'u1', userIndex: 0, branch: 'durable' })] });
  await check('modal keyboard: named controls, focus trap/return, dirty Escape refusal and refresh focus', async ({ page, panel, row, refresh, settle }) => {
    await panel.locator('.launch').focus(); await page.keyboard.press('Enter');
    const dialog = panel.getByRole('dialog', { name: 'Edit history', exact: true });
    assert.equal(await dialog.getAttribute('aria-modal'), 'true');
    assert.equal(await panel.locator('header .x').evaluate(n => n === n.getRootNode().activeElement), true);
    await page.locator('#outside-focus').evaluate(n => n.focus());
    assert.equal(await page.locator('#outside-focus').evaluate(n => n === document.activeElement), false);
    await row(15).locator('.edit').focus(); await page.keyboard.press('Enter');
    const area = row(15).getByRole('textbox', { name: /answer/i });
    assert.equal(await area.inputValue(), 'ANSWER');
    assert.equal(await row(15).getByRole('combobox', { name: /target/i }).count(), 1);
    await area.fill('KEEP ME'); await page.keyboard.press('Escape'); await confirmEdit(page, false);
    assert.equal(await dialog.isVisible(), true); assert.equal(await area.inputValue(), 'KEEP ME');
    assert.equal(await area.evaluate(n => n === n.getRootNode().activeElement), true);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await dialog.evaluate(n => n.contains(n.getRootNode().activeElement)), true);
    }
    await area.fill('ANSWER'); await refresh(); await settle();
    assert.equal(await row(15).locator('textarea').evaluate(n => n === n.getRootNode().activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await panel.locator('.launch').evaluate(n => n === n.getRootNode().activeElement), true);
  });
  await check('16 targets at 390px: compact keyboard chooser, no overlapping or off-screen controls', async ({ page, panel, chat, row }) => {
    const pins = chat.locator('[data-ctxkit-pencil]');
    assert.equal(await pins.count(), 1, 'many targets must use one compact chooser');
    const button = pins.getByRole('button', { name: /edit message/i });
    const bounds = await button.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await button.focus(); await page.keyboard.press('Enter');
    const editor = row(8);
    const picker = editor.getByRole('combobox', { name: /target/i });
    await picker.waitFor({ state: 'visible' });
    assert.equal(await picker.locator('option').count(), 16);
    await picker.focus(); await page.keyboard.press('End'); await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelector('#dsh-context-kit-editor').shadowRoot.querySelector('textarea')?.value === 'BLOCK 15');
    assert.equal(await editor.locator('textarea').inputValue(), 'BLOCK 15');
    const box = await picker.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
    assert.equal(await editor.evaluate(n => n.scrollWidth <= n.clientWidth), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.keyboard.press('Escape');
    assert.equal(await button.evaluate(n => n === n.getRootNode().activeElement), true, 'closing returns keyboard focus to the chooser');
  }, { width: 390, rows: [entry(8, Array.from({ length: 16 }, (_, at) => target(at, 'text', `BLOCK ${at}`, { label: 'Message' })),
    { type: 'user/message', id: 'u1', originId: 'u1', userIndex: 0, branch: 'durable' })] });
  for (const width of [1280, 390]) await check(`desktop/mobile fit ${width}`, async ({ page, panel, open }) => {
    await open(15);
    const box = await panel.locator('.panel').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width);
    assert.equal(await panel.locator('.panel').evaluate(n => n.scrollWidth <= n.clientWidth), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: join(home, `panel-${width}.png`) });
  }, { width });
} finally { await browser.close(); }
console.log(`edit panel browser: ${checks} passed, ${failures.length} failed; screenshots: ${home}`);
assert.deepEqual(failures, [], 'browser regressions failed');
