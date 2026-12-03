import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openRemoteSocket } from './remoteSocket.js';

function setup(t) {
  const sockets = [];
  const statuses = [];
  let token = 'first';
  class TestSocket {
    sent = [];
    constructor() { sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    receive(data) { this.onmessage({ data: JSON.stringify(data) }); }
    close() {}
  }
  t.mock.method(globalThis, 'WebSocket', function () { return new TestSocket(); });
  const remote = openRemoteSocket({
    base: 'https://gateway.example',
    getToken: () => token,
    sessionId: 's1',
    getSeq: () => 0,
    onEvent() {},
    onStatus: (status) => statuses.push(status),
  });
  t.after(() => remote.close());
  return { sockets, statuses, remote, replaceToken(value) { token = value; } };
}

test('espera que el gateway confirme la sesión y bloquea acciones privadas durante el handshake', async (t) => {
  const { sockets: [socket], statuses, remote } = setup(t);
  const pending = remote.send({ type: 'orch', action: 'core_snapshot' });
  socket.onopen();
  assert.deepEqual(socket.sent, [{ op: 'auth', token: 'first' }]);
  assert.deepEqual(statuses, ['connecting']);
  assert.equal((await remote.send({ action: 'mobile_controls' }, { replay: false })).ok, false);
  socket.receive({ type: 'pong' });
  assert.equal(socket.sent.length, 1);

  socket.receive({ type: 'channel_status', host_connected: true });
  assert.deepEqual(statuses, ['connecting', 'open']);
  assert.equal(socket.sent[1].command.action, 'core_snapshot');
  socket.receive({ type: 'ack', rid: socket.sent[1].rid, ok: true });
  assert.deepEqual(await pending, { ok: true });
});

test('al rechazar una credencial descarta las solicitudes y espera a que el token cambie', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { sockets, statuses, remote, replaceToken } = setup(t);
  const pending = remote.send({ type: 'orch', action: 'core_snapshot' });
  sockets[0].onopen();
  sockets[0].onclose({ code: 4401 });
  assert.equal(statuses.at(-1), 'unauthorized');
  assert.equal((await pending).status, 401);
  t.mock.timers.tick(1000);
  assert.equal(sockets.length, 1);

  replaceToken('renewed');
  t.mock.timers.tick(2000);
  assert.equal(sockets.length, 2);
  sockets[1].onopen();
  sockets[1].receive({ type: 'channel_status', host_connected: true });
  assert.deepEqual(sockets[1].sent, [{ op: 'auth', token: 'renewed' }]);
  assert.equal(statuses.at(-1), 'open');
});
