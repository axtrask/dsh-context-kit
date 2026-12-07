/** Backend-only regression guards for reversible history elements and Host authority. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import * as llm from '@deepseek-ai/dsh-llm';
import { Session, SessionId } from '@deepseek-ai/dsh-session';
import { createEditStore, historyFingerprint, planWireRewrite, startsNextTurn } from '../lib/edit.js';
import { editableIndex, effectiveEditableIndex, nativeEventIndex } from '../lib/edit-durable.js';
import { EDIT_METHODS, installEditGui } from '../lib/edit-gui.js';

mkdirSync('.suite-state', { recursive: true });
process.env.DSH_HOME = mkdtempSync(join('.suite-state', 'edit-deletion-'));
const text = value => ({ type: 'text', text: value });
const user = (id, value) => ({ id, role: 'user', source: { kind: 'user' }, content: [text(value)] });
const answer = (id, content) => ({ id, role: 'assistant', content });
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log(`[ok] ${label}`); }

function mounted({ agent, hostAgent, rootAgent, registryError = false, scopeError = false,
  userContent = [text('question')], assistantContent = [text('answer')], flush = async () => true } = {}) {
  const session = Session.create(SessionId(`deletion-${checks}-${Math.random().toString(36).slice(2)}`));
  const store = createEditStore({ restore: false, save() {} });
  session.append('user/message', llm.createUserMessage({ content: userContent, source: { kind: 'user' } }), { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 1, step: 1, stream: [],
    message: llm.createAssistantMessage({ content: assistantContent, source: { kind: 'model', provider: 'p', model: 'm' } }) }, { surfaceOp: 'append' });
  let route;
  const root = rootAgent ? { get: key => key === 'agents' ? { get: () => rootAgent } : undefined } : undefined;
  const ctx = {
    root,
    get(key) {
      if (key === 'sessions') return { get: id => String(id) === String(session.id) ? session : undefined, flush };
      if (key === 'agents') {
        if (scopeError) throw Error('not injected');
        if (registryError) return { get() { throw Error('registry is unavailable'); } };
        return hostAgent ? { get: () => hostAgent } : undefined;
      }
      if (key === 'connection') return { requestRejection: () => undefined };
      if (key === 'webServer') return { register: value => { route = value; return () => {}; }, tapIndex: () => () => {} };
      return undefined;
    }, effect: fn => fn()
  };
  const engine = { dcpConfig: { editor: { enabled: true, requireIdle: false } },
    ctx: { get: key => key === 'agent' ? agent : undefined } };
  installEditGui(ctx, engine, store);
  assert.ok(route, 'the Host mutation route must actually be registered');
  const call = async (method, payload = {}) => {
    const body = JSON.stringify({ type: 'client-request', rpcId: String(checks), method,
      payload: { sessionId: String(session.id), ...payload } });
    let response;
    await route.handler({ method: 'POST', url: `${route.path}/${method}`, headers: { 'content-type': 'application/json' },
      on(event, fn) { if (event === 'data') fn(Buffer.from(body)); if (event === 'end') fn(); return this; }, destroy() {} },
    { writeHead() { return this; }, end(value) { response = JSON.parse(value); } });
    assert.ok(response?.result, JSON.stringify(response));
    return response.result.value;
  };
  return { session, store, call };
}

check('truncation after assistant text retains the exact prefix of its message', () => {
  const messages = [user('u', 'question'), answer('a', [text('keep'), { type: 'image', data: 'drop' }, text('drop')]), user('v', 'later')];
  const store = createEditStore({ restore: false, save() {} });
  const deletion = store.truncateAfter('block-prefix', messages, { messageIndex: 1, blockAt: 0 });
  assert.equal(deletion.ok, true, deletion.reason);
  const plan = planWireRewrite(messages, store.editsFor('block-prefix'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages.map(msg => msg.id), ['u', 'a']);
  assert.deepEqual(plan.messages[1].content, [text('keep')]);
  assert.deepEqual(messages[1].content.map(block => block.type), ['text', 'image', 'text']);
  assert.equal(store.restore('block-prefix', deletion.edit.id, messages).ok, true);
  assert.deepEqual(planWireRewrite(messages, store.editsFor('block-prefix')).messages, messages);
});

check('truncation stops at a text-free continuation turn instead of swallowing it', () => {
  const base = [user('u', 'question'), answer('a', [text('answer')]), user('v', 'later'), answer('b', [text('later answer')])];
  const store = createEditStore({ restore: false, save() {} });
  const deletion = store.truncateAfter('continuation-cut', base, { messageIndex: 1, blockAt: 0 });
  assert.equal(deletion.ok, true, deletion.reason);
  // `/continue` arrives after the edit was recorded, as an empty retry user message.
  const continuation = { id: 'continuation', role: 'user', source: { kind: 'retry' }, content: [] };
  const messages = [...base, continuation, answer('continuation-answer', [text('continued')])];
  const plan = planWireRewrite(messages, store.editsFor('continuation-cut'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages.map(msg => msg.id), ['u', 'a', 'continuation', 'continuation-answer']);
});

check('a text-free continuation opens the next turn for an open-ended deletion', () => {
  const anchor = answer('a', [text('answer')]);
  const continuation = { id: 'continuation', role: 'user', source: { kind: 'retry' }, content: [] };
  assert.equal(startsNextTurn(continuation, anchor), true);
});

check('any opaque typed block can be retained or independently deleted with a payload guard', () => {
  const messages = [user('u', 'question'), answer('a', [text('keep'), { type: 'image', data: 'original' }, text('later')]), user('v', 'later')];
  const store = createEditStore({ restore: false, save() {} });
  assert.equal(store.truncateAfter('opaque-cut', messages, { messageIndex: 1, blockAt: 1 }).ok, true);
  const plan = planWireRewrite(messages, store.editsFor('opaque-cut'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages[1].content, messages[1].content.slice(0, 2));
  const deletion = store.deleteBlock('opaque-delete', messages, { messageIndex: 1, blockAt: 1 });
  assert.equal(deletion.ok, true, deletion.reason);
  const changed = structuredClone(messages); changed[1].content[1].data = 'reused index, different image';
  const refused = planWireRewrite(changed, store.editsFor('opaque-delete'));
  assert.equal(refused.ok, false, 'a blank display text must not authorize deleting another opaque payload');
  assert.equal(refused.changed, false);
});

check('truncation retains one selected tool call and its real paired result, not later siblings', () => {
  const call = id => ({ type: 'tool-call', id, name: 'read', arguments: '{}' });
  const result = id => ({ id: `result-${id}`, role: 'tool', toolCallId: id, content: [text(`real ${id}`)] });
  const messages = [user('u', 'question'), answer('a', [call('one'), call('two'), text('later')]), result('one'), result('two'), answer('b', [text('later answer')])];
  const store = createEditStore({ restore: false, save() {} });
  const deletion = store.truncateAfter('tool-cut', messages, { messageIndex: 1, blockAt: 0 });
  assert.equal(deletion.ok, true, deletion.reason);
  const plan = planWireRewrite(messages, store.editsFor('tool-cut'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages.map(msg => msg.id), ['u', 'a', 'result-one']);
  assert.deepEqual(plan.messages[1].content, [call('one')]);
  assert.strictEqual(plan.messages[2], messages[2], 'never fabricate a tool result');
  const missing = messages.filter(msg => msg.id !== 'result-one');
  assert.equal(planWireRewrite(missing, store.editsFor('tool-cut')).ok, false, 'live missing retained results must refuse');
  const duplicate = [...messages, { ...result('one'), id: 'duplicate' }];
  assert.equal(planWireRewrite(duplicate, store.editsFor('tool-cut')).ok, false, 'live duplicate retained results must refuse');
  assert.equal(store.restore('tool-cut', deletion.edit.id, messages).ok, true);
  assert.deepEqual(planWireRewrite(messages, store.editsFor('tool-cut')).messages, messages);
});

check('raw block indices remain stable when a later truncation follows an earlier deletion', () => {
  const messages = [user('u', 'question'), answer('a', [text('remove'), text('keep'), text('later')]), user('v', 'later')];
  const store = createEditStore({ restore: false, save() {} });
  store.deleteBlock('origin-cut', messages, { messageIndex: 1, blockAt: 0 });
  const first = planWireRewrite(messages, store.editsFor('origin-cut'));
  const deletion = store.truncateAfter('origin-cut', first.messages, { messageIndex: 1, blockAt: 0, blockOrigins: first.blockOrigins });
  assert.equal(deletion.ok, true, deletion.reason);
  assert.equal(deletion.edit.selection.block, 1);
  const plan = planWireRewrite(messages, store.editsFor('origin-cut'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages[1].content, [text('keep')]);
  assert.deepEqual(plan.blockOrigins[1], [1]);
});

{
  const { session, store, call } = mounted();
  session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'TEST', message: 'native failure' } } });
  const original = historyFingerprint(session.snapshotEvents());
  const listed = await call(EDIT_METHODS.list);
  const error = listed.events.find(event => event.type === 'turn/end');
  assert.equal(error.text, 'native failure');
  assert.equal(error.flowBody, 'turn-error1');
  assert.equal(editableIndex(session).length, 2, 'an error must not become a fabricated provider message');
  assert.equal((await call(EDIT_METHODS.deleteEvent, { seq: error.seq, id: error.id, expected: 'stale' })).ok, false);
  const deletion = await call(EDIT_METHODS.deleteEvent, { seq: error.seq, id: error.id, expected: error.text });
  assert.equal(deletion.ok, true, deletion.reason);
  assert.equal((await call(EDIT_METHODS.list)).events.find(event => event.seq === error.seq).hidden, true);
  const raw = editableIndex(session).map(entry => entry.message);
  const wire = planWireRewrite(raw, store.editsFor(String(session.id)));
  assert.equal(wire.changed, false, 'a transcript-only deletion must not re-enter provider streaming');
  assert.strictEqual(wire.messages, raw);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: deletion.report.editId })).ok, true);
  assert.equal((await call(EDIT_METHODS.list)).events.find(event => event.seq === error.seq).hidden, false);
  assert.equal(historyFingerprint(session.snapshotEvents()), original);
  checks += 1; console.log('[ok] native error deletion is guarded, reversible and provider-neutral');
}

{
  const { session, call } = mounted();
  session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'retained failure' } } });
  const anchor = nativeEventIndex(session).at(-1);
  session.append('llm/retry', { turn: 1, reason: 'later retry' });
  session.append('user/message', llm.createUserMessage({ content: [text('later question')], source: { kind: 'user' } }), { surfaceOp: 'append' });
  const original = historyFingerprint(session.snapshotEvents());
  const deletion = await call(EDIT_METHODS.truncateAfter, { seq: anchor.seq, id: anchor.id, expected: anchor.text });
  assert.equal(deletion.ok, true, deletion.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.deepEqual(listed.entries.map(entry => entry.text), ['question', 'answer']);
  assert.equal(listed.events.find(event => event.seq === anchor.seq).hidden, false);
  assert.equal(listed.events.find(event => event.type === 'llm/retry').hidden, true);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: deletion.report.editId })).ok, true);
  assert.equal((await call(EDIT_METHODS.list)).entries.length, 3);
  assert.equal(historyFingerprint(session.snapshotEvents()), original);
  checks += 1; console.log('[ok] truncation after an error retains the error and hides later messages and native events');
}

{
  const { session, call } = mounted();
  session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'failed turn' } } });
  const anchor = editableIndex(session)[0];
  const deletion = await call(EDIT_METHODS.deleteTurn, { seq: anchor.seq, id: anchor.id, expected: anchor.text });
  assert.equal(deletion.ok, true, deletion.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.equal(listed.entries.length, 0);
  assert.equal(listed.events.find(event => event.type === 'turn/end').hidden, true, 'deleting a failed turn must also hide its error');
  assert.equal((await call(EDIT_METHODS.restore, { operationId: deletion.report.editId })).ok, true);
  assert.equal((await call(EDIT_METHODS.list)).events.find(event => event.type === 'turn/end').hidden, false);
  checks += 1; console.log('[ok] whole-turn deletion hides and restores the associated native error');
}

for (const [label, options] of [
  ['running Host registry', { hostAgent: { status: 'running', phase: { kind: 'running' } } }],
  ['running root Host registry outside the scoped registry', { rootAgent: { status: 'running' }, scopeError: true }],
  ['maintenance reported as idle by the native runtime', { hostAgent: { status: 'idle', phase: { kind: 'maintenance' } } }],
  ['failed Host registry lookup', { registryError: true }],
  ['legacy scoped running agent', { agent: { status: 'running' } }]
]) {
  const { session, store, call } = mounted(options);
  const entry = editableIndex(session)[0];
  session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'failure' } } });
  const event = nativeEventIndex(session).at(-1);
  const before = historyFingerprint(session.snapshotEvents());
  for (const method of [EDIT_METHODS.commit, EDIT_METHODS.deleteTurn, EDIT_METHODS.deleteMessage,
    EDIT_METHODS.deleteBlock, EDIT_METHODS.deleteEvent, EDIT_METHODS.truncateAfter, EDIT_METHODS.restore]) {
    const result = await call(method, { seq: entry.seq, id: entry.id, block: 0, text: 'wrong', operationId: 'missing' });
    assert.equal(result.ok, false, `${label}: ${method} bypassed the Host authority`);
    assert.match(result.reason, /Generation is running|Agent state is unavailable/, `${label}: ${method}`);
  }
  assert.equal((await call(EDIT_METHODS.deleteEvent, { seq: event.seq, id: event.id })).ok, false);
  const listed = await call(EDIT_METHODS.list);
  assert.equal(typeof listed.mutationBlocked, 'string');
  assert.equal(listed.running, true);
  assert.equal(store.editsFor(String(session.id)).length, 0);
  assert.equal(historyFingerprint(session.snapshotEvents()), before);
  checks += 1; console.log(`[ok] all mutations are refused for ${label}, regardless of legacy requireIdle=false`);
}

check('truncation removes provider-only gaps and tail, preserving the next new direct human turn', () => {
  const raw = [user('u', 'keep'), answer('a', [text('old')]), user('v', 'old question'), answer('b', [text('old answer')])];
  const store = createEditStore({ restore: false, save() {} });
  assert.equal(store.truncateAfter('suffix-tail', raw, { messageIndex: 0 }).ok, true);
  const steering = id => ({ id, role: 'user', source: { kind: 'steering' }, content: [text('OLD STEERING')] });
  const wire = [raw[0], steering('gap'), ...raw.slice(1), steering('tail'), user('new', 'new human'), answer('new-a', [text('new answer')])];
  const plan = planWireRewrite(wire, store.editsFor('suffix-tail'));
  assert.equal(plan.ok, true, JSON.stringify(plan.refused));
  assert.deepEqual(plan.messages.map(message => message.id), ['u', 'new', 'new-a']);
  const orphan = { id: 'orphan', role: 'tool', toolCallId: 'missing', content: [text('orphan')] };
  assert.equal(planWireRewrite([...raw, orphan, user('new', 'new human')], store.editsFor('suffix-tail')).ok, false,
    'tail cleanup must still refuse broken tool closure');
});

{
  const { session, call } = mounted({ assistantContent: [text('same'), text('same'), text('same')] });
  const entry = editableIndex(session)[1];
  const deletion = await call(EDIT_METHODS.deleteBlock, { seq: entry.seq, id: entry.id, block: 0, expected: 'same' });
  assert.equal(deletion.ok, true, deletion.reason);
  const committed = await call(EDIT_METHODS.commit, { seq: entry.seq, id: entry.id, block: 2, expected: 'same', text: 'edited last' });
  assert.equal(committed.ok, true, committed.reason);
  assert.equal(committed.report.block, 2);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[1].targets.map(target => [target.at, target.text]), [[1, 'same'], [2, 'edited last']]);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: deletion.report.editId })).ok, true);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[1].targets.map(target => target.text), ['same', 'same', 'edited last']);
  checks += 1; console.log('[ok] wire commit maps raw blocks after deletion even when several blocks have identical text');
}

for (const kind of ['user', 'tool']) {
  const panel = mounted({ userContent: kind === 'user' ? [text('hidden'), text('A'), text('B')] : [text('question')],
    assistantContent: kind === 'tool' ? [{ type: 'tool-call', id: 'durable-call', name: 'read', arguments: '{}' }] : [text('answer')] });
  if (kind === 'tool') panel.session.append('tool/result', { turn: 1, step: 1,
    message: llm.createToolResultMessage({ callId: llm.ToolCallId('durable-call'), content: [text('hidden'), text('A'), text('B')], isError: false }) }, { surfaceOp: 'append' });
  const entry = editableIndex(panel.session)[kind === 'user' ? 0 : 2];
  const deletion = await panel.call(EDIT_METHODS.deleteBlock, { seq: entry.seq, id: entry.id, block: 0, expected: 'hidden' });
  assert.equal(deletion.ok, true, deletion.reason);
  const committed = await panel.call(EDIT_METHODS.commit, { seq: entry.seq, id: entry.id, block: 2, expected: 'B', text: 'EDITED B' });
  assert.equal(committed.ok, true, committed.reason);
  const raw = editableIndex(panel.session).find(candidate => candidate.type === entry.type);
  assert.deepEqual(raw.message.content.map(block => block.text), ['hidden', 'A', 'EDITED B'], 'durable edit permanently erased a hidden raw block');
  const listed = await panel.call(EDIT_METHODS.list);
  const effective = listed.entries.find(candidate => candidate.type === entry.type);
  assert.deepEqual(effective.targets.map(target => [target.at, target.text]), [[1, 'A'], [2, 'EDITED B']]);
  assert.equal(effective.hiddenBlocks.length, 1);
  assert.equal(listed.operations[0].applied, true, 'durable replacement invalidated the deletion tombstone');
  assert.equal((await panel.call(EDIT_METHODS.restore, { operationId: deletion.report.editId })).ok, true);
  assert.deepEqual((await panel.call(EDIT_METHODS.list)).entries.find(candidate => candidate.type === entry.type).targets.map(target => target.text), ['hidden', 'A', 'EDITED B']);
  checks += 1; console.log(`[ok] durable ${kind} commit preserves hidden raw blocks, rebases tombstones and restores the deletion`);
}

{
  const { session, call } = mounted({ userContent: [text('hidden'), text('keep'), text('later')] });
  const entry = editableIndex(session)[0];
  const first = await call(EDIT_METHODS.deleteBlock, { seq: entry.seq, id: entry.id, block: 0, expected: 'hidden' });
  const cut = await call(EDIT_METHODS.truncateAfter, { seq: entry.seq, id: entry.id, block: 1, expected: 'keep' });
  assert.equal(cut.ok, true, cut.reason);
  const committed = await call(EDIT_METHODS.commit, { seq: entry.seq, id: entry.id, block: 1, expected: 'keep', text: 'changed keep' });
  assert.equal(committed.ok, true, committed.reason);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[0].targets.map(target => target.text), ['changed keep']);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: cut.report.editId })).ok, true);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[0].targets.map(target => target.text), ['changed keep', 'later']);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: first.report.editId })).ok, true);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[0].targets.map(target => target.text), ['hidden', 'changed keep', 'later']);
  checks += 1; console.log('[ok] durable rebasing uses each operation effective prefix, not a raw snapshot with hidden blocks');
}

{
  const { session, call } = mounted();
  const firstError = session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'first failure' } } });
  session.append('user/message', llm.createUserMessage({ content: [text('second question')], source: { kind: 'user' } }), { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 2, step: 1, stream: [], message: llm.createAssistantMessage({ content: [text('second answer')], source: { kind: 'model', provider: 'p', model: 'm' } }) }, { surfaceOp: 'append' });
  const lastError = session.append('turn/end', { turn: 2, reason: { kind: 'error', error: { message: 'second failure' } } });
  const userEntry = editableIndex(session)[0];
  const edited = await call(EDIT_METHODS.commit, { seq: userEntry.seq, id: userEntry.id, block: 0, expected: userEntry.text, text: 'edited first question' });
  assert.equal(edited.ok, true, edited.reason);
  const error = nativeEventIndex(session).find(event => event.seq === firstError.seq);
  const cut = await call(EDIT_METHODS.truncateAfter, { seq: error.seq, id: error.id, expected: error.text });
  assert.equal(cut.ok, true, cut.reason);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries.map(entry => entry.text), ['edited first question', 'answer'], 'physical replacement seq made truncation remove an answer preceding the error');
  assert.equal((await call(EDIT_METHODS.restore, { operationId: cut.report.editId })).ok, true);
  const anchor = (await call(EDIT_METHODS.list)).entries[0];
  const turn = await call(EDIT_METHODS.deleteTurn, { seq: anchor.seq, id: anchor.id, expected: anchor.text });
  assert.equal(turn.ok, true, turn.reason);
  const turnList = await call(EDIT_METHODS.list);
  assert.equal(turnList.events.find(event => event.seq === firstError.seq).hidden, true);
  assert.equal(turnList.events.find(event => event.seq === lastError.seq).hidden, false);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: turn.report.editId })).ok, true);
  const userCut = await call(EDIT_METHODS.truncateAfter, { seq: anchor.seq, id: anchor.id, expected: anchor.text });
  assert.equal(userCut.ok, true, userCut.reason);
  assert.ok((await call(EDIT_METHODS.list)).events.every(event => event.hidden), 'durable append seq excluded original later errors from the truncation');
  checks += 1; console.log('[ok] native chronology follows the durable origin slot for event truncation, user truncation and whole-turn deletion');
}

{
  const { session, call } = mounted();
  session.append('turn/end', { turn: 1, reason: { kind: 'interrupted' } });
  session.append('turn/end', { turn: 2, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'deepseek-account/signed-out' } } });
  session.append('turn/end', { turn: 3, reason: { kind: 'aborted', reason: { kind: 'user' } } });
  for (const type of ['llm/retry', 'llm/retry-started', 'llm/retry']) session.append(type, { retryId: 'grouped', turn: 1 });
  session.append('llm/retry', { retryId: 'other', turn: 1 });
  const events = nativeEventIndex(session);
  assert.equal(events.find(event => event.flowBody === 'turn-error1').text, 'The DSH process exited before this turn finished.');
  assert.equal(events.find(event => event.flowBody === 'turn-error2').text, 'Stopped because you signed out of DeepSeek.');
  assert.equal(events.some(event => event.flowBody === 'turn-error3'), false);
  const group = events.filter(event => event.flowBody === 'model-retrygrouped');
  assert.equal(group.length, 3);
  const individual = await call(EDIT_METHODS.deleteEvent, { seq: group[0].seq, id: group[0].id, expected: group[0].text });
  assert.equal(individual.ok, true, individual.reason);
  assert.equal((await call(EDIT_METHODS.list)).events.filter(event => event.flowBody === group[0].flowBody && event.hidden).length, 1);
  const deleted = await call(EDIT_METHODS.deleteEvent, { seq: group[1].seq, id: group[1].id, expected: group[1].text, group: true });
  assert.equal(deleted.ok, true, deleted.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.ok(listed.events.filter(event => event.flowBody === group[0].flowBody).every(event => event.hidden));
  assert.equal(listed.events.find(event => event.flowBody === 'model-retryother').hidden, false);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: deleted.report.editId })).ok, true);
  assert.equal((await call(EDIT_METHODS.list)).events.filter(event => event.flowBody === group[0].flowBody && event.hidden).length, 1);
  checks += 1; console.log('[ok] native recovery failures match Host rows and grouped retries delete/restore atomically without hiding unrelated retries');
}

{
  const { session, call } = mounted({ assistantContent: [text('first'), text('second')] });
  const entry = editableIndex(session)[1];
  const block = await call(EDIT_METHODS.deleteBlock, { seq: entry.seq, id: entry.id, block: 0, expected: 'first' });
  const message = await call(EDIT_METHODS.deleteMessage, { seq: entry.seq, id: entry.id, expected: 'second' });
  assert.equal(message.ok, true, message.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.equal(listed.hidden[0].operationId, message.report.editId, 'hidden whole-row undo points at an earlier partial deletion');
  assert.notEqual(listed.hidden[0].operationId, block.report.editId);
  assert.equal((await call(EDIT_METHODS.restore, { operationId: listed.hidden[0].operationId })).ok, true);
  assert.deepEqual((await call(EDIT_METHODS.list)).entries[1].targets.map(target => target.text), ['second']);
  checks += 1; console.log('[ok] hidden message undo belongs to the operation that removed the row, not an earlier partial block deletion');
}

check('same-ID tool replacement recovery requires the new content, not the preexisting message ID', () => {
  let persisted, transaction;
  const messages = [answer('call-owner', [{ type: 'tool-call', id: 'c', name: 'read', arguments: '{}' }]),
    { id: 'same-tool-id', role: 'tool', toolCallId: 'c', source: { kind: 'tool', callId: 'c' }, content: [text('hidden'), text('keep')] }];
  const store = createEditStore({ restore: false, save: (_id, state) => { persisted = structuredClone(state); },
    savePrepared: (_id, value) => { transaction = structuredClone(value); }, clearPrepared: () => true });
  assert.equal(store.deleteBlock('same-id', messages, { messageIndex: 1, blockAt: 0 }).ok, true);
  const replacement = { ...messages[1], content: [text('hidden'), text('changed')] };
  const prepared = store.prepareTruncateAnchorRebase('same-id', messages[1].id, replacement, { messages });
  assert.equal(prepared.ok, true, prepared.reason);
  assert.equal(prepared.rebased, 1);
  assert.equal(typeof transaction.replacementFingerprint, 'string');
  const reload = () => createEditStore({ load: () => ({ edits: structuredClone(persisted.edits), problems: [] }),
    loadPrepared: () => ({ transaction: structuredClone(transaction), present: true }), save() {}, clearPrepared: () => true });
  const session = message => ({ id: 'same-id', snapshotEvents: () => [{ seq: 0, type: 'tool/result', data: { message } }] });
  const unappended = reload();
  assert.equal(unappended.recoverPrepared('same-id', session(messages[1])).action, 'rolled-back',
    'the old same-ID tool result was mistaken for a completed durable append');
  assert.equal(planWireRewrite(messages, unappended.editsFor('same-id')).ok, true);
  const appended = reload();
  assert.equal(appended.recoverPrepared('same-id', session(replacement)).action, 'committed');
  assert.equal(planWireRewrite([messages[0], replacement], appended.editsFor('same-id')).ok, true);
});

for (const action of ['committed', 'rolled-back']) {
  for (const journalSource of ['both', 'journal-only', 'legacy']) {
    check(`${action} rebase recovery preserves operation IDs and targeted restore (${journalSource})`, () => {
      const sessionId = `id-recovery-${action}-${journalSource}`;
      const messages = [user('u', 'question'), answer('a', [text('first'), text('second')]),
        answer('b', [text('old deletion')]), answer('c', [text('later deletion')])];
      let persisted, transaction;
      const save = (_id, value) => { persisted = structuredClone(value); };
      const store = createEditStore({ restore: false, save,
        savePrepared: (_id, value) => { transaction = structuredClone(value); }, clearPrepared: () => true });
      const first = store.deleteBlock(sessionId, messages, { messageIndex: 1, blockAt: 0 });
      const retained = store.deleteBlock(sessionId, messages, { messageIndex: 0, blockAt: 0 });
      const older = store.deleteMessage(sessionId, messages, { messageIndex: 2 });
      assert.ok(first.ok && retained.ok && older.ok);
      assert.equal(store.remove(sessionId, first.edit.id).ok, true);
      const removedHighest = store.deleteBlock(sessionId, messages, { messageIndex: 1, blockAt: 1 });
      assert.equal(removedHighest.ok, true, removedHighest.reason);
      assert.equal(store.remove(sessionId, removedHighest.edit.id).ok, true);
      assert.equal(persisted.nextId, 5, 'fixture must leave holes above and below surviving IDs');
      const replacement = user('u-replaced', 'changed question');
      // Keep the deleted block unchanged so this tests ID allocation, not content-guard refusal.
      replacement.content = messages[0].content;
      const prepared = store.prepareTruncateAnchorRebase(sessionId, messages[0].id, replacement, { messages });
      assert.equal(prepared.ok, true, prepared.reason);
      assert.equal(prepared.rebased, 1);
      if (journalSource === 'legacy') {
        delete transaction.base.nextId;
        delete transaction.candidate.nextId;
      }
      const main = journalSource === 'journal-only' ? { edits: [], problems: [] }
        : { ...structuredClone(persisted), problems: [] };
      const reload = createEditStore({ load: () => main,
        loadPrepared: () => ({ transaction: structuredClone(transaction), present: true }), save, clearPrepared: () => true });
      const live = action === 'committed' ? [replacement, ...messages.slice(1)] : messages;
      const recovery = reload.recoverPrepared(sessionId, { id: sessionId,
        snapshotEvents: () => live.map((message, seq) => ({ seq, type: 'user/message', data: message })) });
      assert.equal(recovery.action, action);
      assert.equal(persisted.nextId, 5, 'settlement must persist the high-water mark before clearing its journal');
      const newer = reload.deleteMessage(sessionId, live, { messageIndex: 1 });
      assert.equal(newer.ok, true, newer.reason);
      assert.match(newer.edit.id, /-m5$/, 'a removed or surviving operation ID was reused after recovery');
      assert.equal(new Set(reload.editsFor(sessionId).map(edit => edit.id)).size, 3);
      assert.equal(reload.restore(sessionId, older.edit.id, live).ok, true);
      assert.equal(reload.editsFor(sessionId).find(edit => edit.id === newer.edit.id).restored, undefined,
        'restoring an older deletion also restored a newer operation with a reused ID');
      assert.deepEqual(planWireRewrite(live, reload.editsFor(sessionId)).messages.map(message => message.id), ['b', 'c']);
      assert.equal(reload.restore(sessionId, newer.edit.id, live).ok, true);
      assert.deepEqual(planWireRewrite(live, reload.editsFor(sessionId)).messages.map(message => message.id), ['a', 'b', 'c']);
    });
  }
}

{
  const { session, store, call } = mounted();
  session.append('turn/end', { turn: 1 });
  session.append('turn/start', { turn: 2 });
  session.append('user/message', llm.createUserMessage({ content: [text('second question')], source: { kind: 'user' } }), { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 2, step: 1, stream: [],
    message: llm.createAssistantMessage({ content: [text('second answer')], source: { kind: 'model', provider: 'p', model: 'm' } }) }, { surfaceOp: 'append' });
  session.append('turn/end', { turn: 2, reason: { kind: 'error', error: { message: 'turn 2 error' } } });
  const [u1, , u2, a2] = editableIndex(session);

  // Hide u2 via block deletion so Turn 2's surviving head is a2 (not a directUser message).
  const hideU2 = await call(EDIT_METHODS.deleteBlock, { seq: u2.seq, id: u2.id, block: 0, expected: u2.text });
  assert.equal(hideU2.ok, true, hideU2.reason);

  // Deleting Turn 1 must stop at Turn 2's boundary and keep a2 + Turn 2's native error intact.
  const delTurn1 = await call(EDIT_METHODS.deleteTurn, { seq: u1.seq, id: u1.id, expected: u1.text });
  assert.equal(delTurn1.ok, true, delTurn1.reason);
  let listed = await call(EDIT_METHODS.list);
  assert.deepEqual(listed.entries.map(entry => entry.text), ['second answer'],
    'deleting Turn 1 after u2 was hidden must not swallow Turn 2 reply a2');
  assert.equal(listed.events.find(event => event.text === 'turn 2 error')?.hidden, false,
    'deleting Turn 1 must not hide Turn 2 native error');
  assert.deepEqual(listed.hidden.filter(entry => entry.deletedTurn).map(entry => entry.text), ['question', 'answer']);

  // Restoring u2 while Turn 1 stays deleted must restore [u2, a2] without Turn 1 swallowing u2.
  const restoredU2 = await call(EDIT_METHODS.restore, { operationId: hideU2.report.editId });
  assert.equal(restoredU2.ok, true, restoredU2.reason);
  listed = await call(EDIT_METHODS.list);
  assert.deepEqual(listed.entries.map(entry => entry.text), ['second question', 'second answer'],
    'restoring u2 while Turn 1 is deleted must leave all of Turn 2 visible');
  const wire = planWireRewrite(session.deriveMessages(), store.editsFor(String(session.id)));
  assert.equal(wire.ok, true, JSON.stringify(wire.refused));
  assert.deepEqual(wire.messages.map(msg => msg.id), [u2.id, a2.id]);
  checks += 1; console.log('[ok] deleting a turn never swallows a later turn whose user prompt was already hidden, and allows restoring that prompt');
}

{
  const { session, store, call } = mounted();
  session.append('turn/end', { turn: 1 });
  session.append('turn/start', { turn: 2 });
  session.append('user/message', llm.createUserMessage({ content: [text('second question')], source: { kind: 'user' } }), { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 2, step: 1, stream: [],
    message: llm.createAssistantMessage({ content: [text('second answer')], source: { kind: 'model', provider: 'p', model: 'm' } }) }, { surfaceOp: 'append' });
  const [u1, , u2, a2] = editableIndex(session);

  // Hide u2 and a2 separately so Turn 2 is completely hidden when Turn 1 is deleted (edit.next === null).
  const hideU2 = await call(EDIT_METHODS.deleteBlock, { seq: u2.seq, id: u2.id, block: 0, expected: u2.text });
  const hideA2 = await call(EDIT_METHODS.deleteMessage, { seq: a2.seq, id: a2.id, expected: a2.text });
  const delTurn1 = await call(EDIT_METHODS.deleteTurn, { seq: u1.seq, id: u1.id, expected: u1.text });
  assert.ok(hideU2.ok && hideA2.ok && delTurn1.ok);
  assert.equal((await call(EDIT_METHODS.list)).entries.length, 0);

  // Restoring a2 alone (while u2 and Turn 1 remain deleted) must not let Turn 1 swallow a2.
  const restoredA2 = await call(EDIT_METHODS.restore, { operationId: hideA2.report.editId });
  assert.equal(restoredA2.ok, true, restoredA2.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.deepEqual(listed.entries.map(entry => entry.text), ['second answer'],
    'restoring a2 from a previously hidden later turn must not be swallowed by Turn 1 deletion');
  const wire = planWireRewrite(session.deriveMessages(), store.editsFor(String(session.id)));
  assert.equal(wire.ok, true, JSON.stringify(wire.refused));
  assert.deepEqual(wire.messages.map(msg => msg.id), [a2.id]);
  checks += 1; console.log('[ok] restoring a later turn reply after deleting an earlier turn keeps the restored reply intact');
}

{
  const { session, store, call } = mounted();
  session.append('turn/end', { turn: 1 });
  session.append('turn/start', { turn: 2 });
  session.append('user/message', llm.createUserMessage({
    content: [text('approval policy changed')],
    source: { kind: 'user-approval' }
  }), { surfaceOp: 'append' });
  session.append('user/message', llm.createUserMessage({
    content: [text('scheduled check')],
    source: { kind: 'schedule' }
  }), { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 2, step: 1, stream: [],
    message: llm.createAssistantMessage({ content: [text('scheduled answer')], source: { kind: 'model', provider: 'p', model: 'm' } }) }, { surfaceOp: 'append' });
  session.append('turn/end', { turn: 2, reason: { kind: 'error', error: { message: 'scheduled turn error' } } });
  const [u1, , inject2, sched2, a2] = editableIndex(session);

  const delTurn1 = await call(EDIT_METHODS.deleteTurn, { seq: u1.seq, id: u1.id, expected: u1.text });
  assert.equal(delTurn1.ok, true, delTurn1.reason);
  const listed = await call(EDIT_METHODS.list);
  assert.deepEqual(listed.entries.map(entry => entry.id), [inject2.id, sched2.id, a2.id],
    'deleting Turn 1 must not delete pre-prompt user-approval or autonomous schedule messages in Turn 2');
  assert.equal(listed.events.find(event => event.text === 'scheduled turn error')?.hidden, false,
    'deleting Turn 1 must not hide an autonomous Turn 2 native error');
  const wire = planWireRewrite(session.deriveMessages(), store.editsFor(String(session.id)));
  assert.equal(wire.ok, true, JSON.stringify(wire.refused));
  assert.deepEqual(wire.messages.map(msg => msg.id), [inject2.id, sched2.id, a2.id]);
  checks += 1; console.log('[ok] deleting a turn stops at pre-prompt injected and autonomous next-turn boundaries');
}

console.log(`backend deletion: ${checks} checks passed`);
