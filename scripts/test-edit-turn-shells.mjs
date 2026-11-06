/** Isolated native-flow regression: mocked RPC only, never a real session or DSH server. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createPanelScript } from '../lib/edit-panel.js';
import { panelEntry } from '../lib/edit-gui.js';
import { editableIndex, effectiveEditableIndex, deletionOperations, effectiveNativeEvents, renderEditableList } from '../lib/edit-durable.js';
import { createTurnDeletion, planWireRewrite } from '../lib/edit.js';

// Exercise the actual listValue projection and rewrite planner with an in-memory
// session. No SessionStore, persisted edit store, HTTP server or real history.
const hostSource = readFileSync(new URL('../lib/edit-gui.js', import.meta.url), 'utf8');
const listStart = hostSource.indexOf('function listValue(');
const listSource = hostSource.slice(listStart, hostSource.indexOf('\n/**', listStart));
const user = { id: 'raw-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Question' }] };
const assistant = { id: 'raw-call-owner', role: 'assistant', content: [
  { type: 'tool-call', id: 'call-from-raw', name: 'read', arguments: '{}' }
] };
const result = { id: 'raw-result', role: 'tool', toolCallId: 'call-from-raw', content: [{ type: 'text', text: 'Result' }] };
const log = [
  { seq: 0, type: 'user/message', data: user },
  { seq: 1, type: 'assistant/message', data: { turn: 7, step: 1, message: assistant } },
  { seq: 2, type: 'tool/result', data: { turn: 7, step: 1, message: result } }
];
const session = { surface: { nodes: [0, 1, 2] }, log, eventAt: seq => log[seq] };
const made = createTurnDeletion({ messages: [user, assistant, result], index: 0, expected: 'Question', at: 1 });
assert.equal(made.ok, true, made.reason);
const dependencies = { sessionById: () => session, editStoreFor: () => undefined, recoverStore: () => undefined,
  editorConfig: () => ({ enabled: true }), editableIndex, effectiveEditableIndex, planWireRewrite,
  deletionOperations, effectiveNativeEvents, idleRefusal: () => undefined, panelEntry, EDIT_DOCTRINE: [], renderEditableList };
const readList = (source, edits) => new Function(...Object.keys(dependencies), 'edits',
  `return (${source})({}, {}, 'in-memory', { editsFor: () => edits });`)
  (...Object.values(dependencies), edits);
const checkCallMetadata = value => {
  assert.deepEqual(value.hidden.find(entry => entry.id === assistant.id)?.toolCallIds, ['call-from-raw']);
  assert.deepEqual(value.hidden.find(entry => entry.id === result.id)?.toolCallIds, [], 'result ids are not call ownership');
};
checkCallMetadata(readList(listSource, [made.edit]));
assert.deepEqual(readList(listSource, []).hidden, [], 'Restore removes the hidden metadata');
const brokenListSource = listSource.replace(/      toolCallIds:[\s\S]*?\.map\(\(block\) => block\.id\),\n/u, '');
assert.notEqual(brokenListSource, listSource, 'the executable falsification must remove real call ownership');
assert.throws(() => checkCallMetadata(readList(brokenListSource, [made.edit])), assert.AssertionError,
  'the pre-fix metadata projection must fail the same guard');
console.log('ok - raw hidden-call metadata and Restore; pre-fix shape rejected');

const modulePath = process.env.EDITOR_PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.EDITOR_BROWSER_PATH || undefined });
const hidden = (turn = 7, extra = {}) => ({ id: 'a-first', originId: 'a-first', type: 'assistant/message',
  turn, step: 1, deletedMessage: true, ...extra });
const message = (turn = 7, step = 1) => ({ seq: 801, id: 'survivor', originId: 'survivor',
  type: 'assistant/message', turn, step, text: 'Surviving answer', editable: false, targets: [] });
const seat = (id, kind, turn, body, key = `${kind}${turn}`) => `<div id="${id}" data-chat-flow-key="${kind.length}:${key}" data-chat-node-key="${kind.length}:${key}" data-chat-flow-kind="${kind}"${turn === undefined ? '' : ` data-chat-turn="${turn}"`}><div data-slot="conversation.chat.node">${body}</div></div>`;
const answer = (id = 'answer', turn = 7, step = 1) => seat(id, 'assistant-step', turn, '<p>Original answer</p>', `assistant-step${turn}:${step}`);
const shells = (turn = 7) => seat('head', 'turn-head', turn, 'Turn heading')
  + seat('process', 'turn-process', turn, `<button data-turn-process="${turn}">Turn process</button>`)
  + seat('tail', 'turn-tail', turn, `<div data-turn-tail="${turn}"><button>Native copy</button></div>`);
const group = content => `<div id="group" data-chat-flow-key="group:7:1" data-chat-group-key="group:7:1" data-chat-turn="7" data-step-process><button>Process group</button><div data-step-process-body><div data-step-process-content data-chat-flow>${content}</div></div></div>`;
const script = createPanelScript('/turn-shell-test');
let checks = 0;
const failures = [];

async function fixture(name, { content = answer() + shells(), transcript = [], tombstones = [hidden()], events = [], generating = false, panelScript = script } = {}, run) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let snapshot = { transcript, hidden: tombstones, events };
  const requests = [];
  await page.route('https://turn-shell.invalid/**', async route => {
    if (route.request().resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body:
      `<!doctype html><meta charset="utf-8"><style>[data-chat-flow-key]{padding:4px}</style><main><div data-chat-flow><div data-slot="conversation.chat.flow">${content}</div></div></main><div id="dsh-context-kit-editor"></div>` });
    const request = route.request().postDataJSON();
    requests.push(request);
    assert.equal(request.method, 'contextKit.edit.list', 'the test must not mutate history');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ result: { ok: true, value: {
      ok: true, sessionId: request.payload.sessionId, entries: snapshot.transcript, ...snapshot,
      operations: [], counts: { total: snapshot.transcript.length, editable: 0 }, editor: { enabled: true }, doctrine: []
    } } }) });
  });
  try {
    await page.goto('https://turn-shell.invalid/');
    await page.evaluate(generating => {
      window.testSession = 'isolated';
      window.testGenerating = generating;
      window.__DSH_CONTEXT_KIT_SESSION__ = () => window.testSession;
      window.__DSH_CONTEXT_KIT_GENERATING__ = () => window.testGenerating;
    }, generating);
    await page.addScriptTag({ type: 'module', content: panelScript });
    const refresh = async next => {
      if (next) snapshot = next;
      const previous = requests.length;
      await page.evaluate(() => window.dispatchEvent(new Event('dsh-context-kit:session')));
      await page.waitForFunction(() => !!window.__DSH_CONTEXT_KIT_EDITOR_LIFECYCLE__);
      await assertEventually(async () => requests.length > previous, 'list reload');
      // Let the list response and observer settle; this is an isolated browser timer, not a job poll.
      await page.waitForTimeout(180);
    };
    await assertEventually(async () => requests.length > 0, 'initial list');
    await page.waitForTimeout(180);
    const visible = id => page.locator(`#${id}`).isVisible();
    await run({ page, refresh, visible, requests });
    assert.deepEqual(errors, [], 'no page errors');
    checks++;
    console.log(`ok ${checks} - ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`not ok - ${name}: ${error.message}`);
  } finally { await page.close(); }
}
async function assertEventually(predicate, label) {
  for (let i = 0; i < 30; i++) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(`timed out: ${label}`);
}
const expectShells = async (visible, expected) => {
  for (const id of ['head', 'process', 'tail']) assert.equal(await visible(id), expected, `${id} visibility`);
};

try {
  const brokenScript = script.replace('decorateTurnShells(ownedRows);', '');
  assert.notEqual(brokenScript, script, 'falsification must disable the actual shell projection');
  await fixture('pre-fix visible empty chrome is rejected by the same executable guard', {
    panelScript: brokenScript
  }, async ({ visible }) => {
    assert.equal(await visible('answer'), false);
    await expectShells(visible, true);
    await assert.rejects(() => expectShells(visible, false), assert.AssertionError);
  });
  await fixture('fully deleted steering envelope hides its exact row and Restore returns it', {
    content: seat('steering', 'steering', 7, 'Steering content', 'steering-messagesteer-1') + shells(),
    tombstones: [{ id: 'steer-1', originId: 'steer-1', type: 'user/message', deletedTurn: false, deletedMessage: false }]
  }, async ({ visible, refresh }) => {
    assert.equal(await visible('steering'), false);
    await expectShells(visible, false);
    await refresh({ transcript: [{ seq: 999, id: 'steer-1', originId: 'steer-1', type: 'user/message', text: 'Steering content', targets: [] }], hidden: [], events: [] });
    assert.equal(await visible('steering'), true);
    await expectShells(visible, true);
  });
  await fixture('fully deleted tool-only envelope hides its proven call and empty shells then restores', {
    content: group(seat('tool', 'tool-call', 7, 'Tool interaction', 'tool-callcall-exact')) + shells(),
    tombstones: [hidden(7, { deletedTurn: true, toolCallIds: ['call-exact'] })]
  }, async ({ visible, refresh }) => {
    assert.equal(await visible('tool'), false);
    assert.equal(await visible('group'), false);
    await expectShells(visible, false);
    await refresh({ transcript: [message()], hidden: [], events: [] });
    assert.equal(await visible('tool'), true);
    assert.equal(await visible('group'), true);
    await expectShells(visible, true);
  });
  await fixture('ambiguous deleted tool-call owners never hide a call', {
    content: seat('tool', 'tool-call', 7, 'Ambiguous tool interaction', 'tool-callreused') + shells(),
    tombstones: [hidden(7, { toolCallIds: ['reused'] }), hidden(7, { id: 'a-second', step: 2, toolCallIds: ['reused'] })]
  }, async ({ visible }) => {
    assert.equal(await visible('tool'), true);
    await expectShells(visible, true);
  });
  // The old message-only projection leaves all three native seats visible here.
  await fixture('empty native turn shells disappear and Restore makes them visible', {}, async ({ visible, refresh }) => {
    assert.equal(await visible('answer'), false);
    await expectShells(visible, false);
    await refresh({ transcript: [message()], hidden: [], events: [] });
    assert.equal(await visible('answer'), true);
    await expectShells(visible, true);
  });
  await fixture('empty nested process group disappears and returns on Restore', {
    content: group(answer()) + shells()
  }, async ({ visible, refresh }) => {
    assert.equal(await visible('group'), false);
    await expectShells(visible, false);
    await refresh({ transcript: [message()], hidden: [], events: [] });
    assert.equal(await visible('group'), true);
  });
  for (const kind of ['unknown', 'turn-error', 'model-retry', 'turn-trigger', 'tool-call']) {
    await fixture(`deletedTurn never swallows unverified ${kind} sibling`, {
      content: answer() + seat('survivor', kind, 7, 'Retained native content') + shells(),
      tombstones: [hidden(7, { deletedTurn: true })]
    }, async ({ visible }) => {
      assert.equal(await visible('survivor'), true, `${kind} must remain visible`);
      await expectShells(visible, true);
    });
  }
  await fixture('retained native event absent from the current DOM keeps turn shells', {
    events: [{ seq: 41, id: 'event:41', type: 'custom/event', turn: 7, hidden: false }]
  }, async ({ visible }) => { await expectShells(visible, true); });
  await fixture('retained transcript entry absent from DOM keeps turn shells', {
    transcript: [message(7, 2)]
  }, async ({ visible }) => { await expectShells(visible, true); });
  await fixture('native hidden-until-found is not deletion proof', {
    content: answer() + seat('survivor', 'custom', 7, '<span hidden="until-found">Retained collapsed event</span>') + shells()
  }, async ({ visible }) => { await expectShells(visible, true); });
  await fixture('active generation keeps native shells', { generating: true }, async ({ visible }) => {
    await expectShells(visible, true);
  });
  await fixture('running descendant keeps process group and shells', {
    content: group(answer() + seat('active', 'assistant-step', 7, '<div data-streaming>Live output</div>', 'assistant-step7:2')) + shells()
  }, async ({ visible }) => {
    assert.equal(await visible('group'), true);
    assert.equal(await visible('active'), true);
    await expectShells(visible, true);
  });
  await fixture('missing turn attribution never falls back to sequence/key guesses', {
    content: answer('answer', 8) + shells(7), tombstones: [hidden(8)]
  }, async ({ visible }) => { await expectShells(visible, true); });
  await fixture('a retained child blocks only its own process wrapper', {
    content: group(answer() + seat('survivor', 'unknown', 7, 'Retained child')) + shells(),
    tombstones: [hidden(7, { deletedTurn: true })]
  }, async ({ visible }) => {
    assert.equal(await visible('group'), true);
    assert.equal(await visible('survivor'), true);
    await expectShells(visible, true);
  });
  await fixture('session switch and dispose release owned shell visibility', {}, async ({ page, visible, refresh }) => {
    await expectShells(visible, false);
    await page.evaluate(() => { window.testSession = 'other'; });
    await refresh({ transcript: [], hidden: [], events: [] });
    await expectShells(visible, true);
    await page.evaluate(() => window.__DSH_CONTEXT_KIT_EDITOR_LIFECYCLE__.dispose());
    assert.equal(await page.locator('[data-ctxkit-empty-turn-shell]').count(), 0);
  });
  await fixture('restored live call id blocks stale hidden ownership', {
    content: seat('tool', 'tool-call', 7, 'Retained reused call', 'tool-callreused') + shells(),
    tombstones: [hidden(7, { toolCallIds: ['reused'] })],
    transcript: [{ ...message(7, 2), targets: [{ kind: 'tool-call', toolCallId: 'reused', at: 0 }] }]
  }, async ({ visible }) => {
    assert.equal(await visible('tool'), true);
    await expectShells(visible, true);
  });
  await fixture('unattributed process child keeps its group and turn chrome', {
    content: group(answer() + seat('unattributed', 'custom', undefined, 'Unknown turn association')) + shells()
  }, async ({ visible }) => {
    assert.equal(await visible('group'), true);
    assert.equal(await visible('unattributed'), true);
    await expectShells(visible, true);
  });
  await fixture('raw unkeyed process content keeps its group and turn chrome', {
    content: group(answer() + '<p id="unkeyed">Retained plugin content</p>') + shells()
  }, async ({ visible }) => {
    assert.equal(await visible('group'), true);
    assert.equal(await visible('unkeyed'), true);
    await expectShells(visible, true);
  });
  await fixture('unverified nested groups block their ancestors', {
    content: group(group(answer() + '<p id="unkeyed">Retained nested content</p>').replace('id="group"', 'id="nested"')) + shells()
  }, async ({ visible }) => {
    assert.equal(await visible('group'), true);
    assert.equal(await visible('nested'), true);
    assert.equal(await visible('unkeyed'), true);
    await expectShells(visible, true);
  });
  await fixture('fully proven nested process groups hide together', {
    content: group(group(answer()).replace('id="group"', 'id="nested"')) + shells()
  }, async ({ visible }) => {
    assert.equal(await visible('group'), false);
    assert.equal(await visible('nested'), false);
    await expectShells(visible, false);
  });
  await fixture('native collapsed process state survives deletion and Restore', {
    content: group(answer()).replace('data-step-process-body>', 'data-step-process-body hidden="until-found">') + shells()
  }, async ({ page, refresh }) => {
    const nativeState = () => page.locator('[data-step-process-body]').getAttribute('hidden');
    assert.equal(await nativeState(), 'until-found');
    assert.equal(await page.locator('#group').getAttribute('data-ctxkit-empty-turn-shell'), '');
    await refresh({ transcript: [message()], hidden: [], events: [] });
    assert.equal(await nativeState(), 'until-found');
    assert.equal(await page.locator('#group').getAttribute('data-ctxkit-empty-turn-shell'), null);
  });
  await fixture('generation starting after deletion releases shell visibility', {}, async ({ page, visible, refresh }) => {
    await expectShells(visible, false);
    await page.evaluate(() => { window.testGenerating = true; });
    await refresh();
    await expectShells(visible, true);
  });
  await fixture('React reusing shell seats for another turn releases owned visibility', {}, async ({ page, visible, refresh }) => {
    await expectShells(visible, false);
    await page.evaluate(() => {
      for (const id of ['head', 'process', 'tail']) document.getElementById(id).setAttribute('data-chat-turn', '8');
    });
    await refresh();
    await expectShells(visible, true);
  });
  await fixture('steady decoration does not rewrite shell attributes', {}, async ({ page, refresh }) => {
    await page.evaluate(() => {
      window.shellMutations = [];
      const observer = new MutationObserver(records => window.shellMutations.push(...records.map(record => record.attributeName)));
      observer.observe(document.querySelector('main'), { subtree: true, attributes: true,
        attributeFilter: ['data-ctxkit-empty-turn-shell', 'data-ctxkit-deleted-turn'] });
    });
    await refresh();
    assert.deepEqual(await page.evaluate(() => window.shellMutations), [], 'stable ownership must not cause an observer loop');
  });
} finally { await browser.close(); }
assert.deepEqual(failures, [], `${failures.length} turn-shell regression(s) failed`);
console.log(`${checks} isolated native turn-shell checks passed`);
