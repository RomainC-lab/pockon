// Between Orca (https://github.com/stablyai/orca) and the plugin on the gadget: Pockon enters as one more paired phone,
// by the code that Orca shows, and speaks the same encrypted channel as its phone app. Nothing changes in Orca.
const { crypto: c, bytes, text, base64, unbase64 } = pockon;
const RELAY = "https://relay.onorca.dev";
const CAN = ["agent-session.commands-on-request.v1", "agent-session.coherent-model-catalog.v1", "agent-session.structured.v1", "agent-session.current-requests.v1",
  "agent-session.pending-send-result.v1", "agent-session.structured.hold.v1", "agent-session.structured.claude.v1", "agent-session.structured.registered-agents.v1",
  "agent-session.structured.pi-dialogs.v1", "agent-session.options.optional-model.v1", "agentSession.create.message.v1", "agent.launch.v2", "agent-session.turn-item.v1", "transport.compressed-frames.v1"];

// ------------------------------------------------------------------ bytes

const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) all.set(p, at), (at += p.length);
  return all;
};
const u32 = (n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const base64url = (b) => base64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** HSalsa20 with a nonce of zeros: how NaCl's box turns X25519's point into a key (https://cr.yp.to/highspeed/naclcrypto-20090310.pdf). */
function boxKey(point) {
  const word = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24), k = [0, 4, 8, 12, 16, 20, 24, 28].map((i) => word(point, i));
  const x = [0x61707865, k[0], k[1], k[2], k[3], 0x3320646e, 0, 0, 0, 0, 0x79622d32, k[4], k[5], k[6], k[7], 0x6b206574];
  const mix = (a, b, d, e) => {
    const turn = (to, p, q, n) => { const s = (x[p] + x[q]) | 0; x[to] ^= (s << n) | (s >>> (32 - n)); };
    turn(b, a, e, 7), turn(d, b, a, 9), turn(e, d, b, 13), turn(a, e, d, 18);
  };
  for (let i = 0; i < 10; i++) {
    mix(0, 4, 8, 12), mix(5, 9, 13, 1), mix(10, 14, 2, 6), mix(15, 3, 7, 11);
    mix(0, 1, 2, 3), mix(5, 6, 7, 4), mix(10, 11, 8, 9), mix(15, 12, 13, 14);
  }
  return join(...[0, 5, 10, 15, 6, 7, 8, 9].map((i) => new Uint8Array([x[i], x[i] >>> 8, x[i] >>> 16, x[i] >>> 24])));
}

/** The same words in the same order, whoever writes them: what Orca's fingerprints are made of. */
const canonical = (v) =>
  Array.isArray(v) ? `[${v.map((x) => canonical(x === undefined ? null : x)).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
  : JSON.stringify(v);
const fingerprint = (method, sessionId, fields) => hex(c.sha256(bytes(canonical({ method, sessionId, fields }))));
const operation = () => `${Date.now()}-${hex(c.random(16))}`;

// ------------------------------------------------------------------ the code

/** What Orca's pairing code has inside. */
function offer(code) {
  let o;
  try {
    o = JSON.parse(text(unbase64(/[?&]code=([^&\s]+)/.exec(code)?.[1] ?? code.trim())));
  } catch {}
  if (o?.v !== 2 || !o.deviceToken || unbase64(o.publicKeyB64 ?? "").length !== 32) throw new Error("not an Orca pairing code");
  if (o.scope && o.scope !== "mobile") throw new Error("this code is for another computer, not for a phone");
  return o;
}

// ------------------------------------------------------------------ one connection

const TEXT = 0, BINARY = 1;

/** The encrypted channel of one socket. `on` hears "ready", "text" and "closed". */
function channel({ at, headers, first, secret, relayHostId, on }) {
  const mine = c.secret(), nonce = c.random(32), key = unbase64(secret.key), context = { protocol: "orca-mobile-e2ee", initiator: "mobile", responder: "desktop", transport: relayHostId ? "relay" : "direct", ...(relayHostId ? { relayHostId } : {}) };
  const hello = { type: "e2ee_hello", v: 2, clientPublicKeyB64: base64(c.public(mine)), clientNonceB64: base64(nonce), capabilities: { framing: [2], payloadKinds: ["text", "binary"], ciphers: ["aes-256-gcm"] }, context };
  let keys = null, out = 0, into = 0, state = first ? "relay" : "hello", over = false;
  const end = (why) => {
    if (over) return;
    (over = true), socket.close(), on("closed", why);
  };
  const head = (dir, kind, n) => join(keys.session, new Uint8Array([dir, kind]), u32(Math.floor(n / 2 ** 32)), u32(n >>> 0));
  const iv = (dir, kind, n) => join(keys.session.slice(0, 2), new Uint8Array([2, (dir << 1) | kind]), u32(Math.floor(n / 2 ** 32)), u32(n >>> 0));
  // Orca's frame is iv, tag, words; ours is words, tag.
  const seal = (words) => {
    const n = out++, i = iv(0, TEXT, n), box = c.seal(keys.out, i, bytes(words), head(0, TEXT, n));
    return base64(join(i, box.slice(-16), box.slice(0, -16)));
  };
  const open = (frame, kind) => {
    const n = into, i = iv(1, kind, n);
    if (frame.length < 28 || !same(frame.slice(0, 12), i)) return null;
    const plain = c.open(keys.into, i, join(frame.slice(28), frame.slice(12, 28)), head(1, kind, n));
    if (plain) into++;
    return plain;
  };
  function agree(r) {
    if (r?.type !== "e2ee_ready" || r.v !== 2 || r.clientNonceB64 !== hello.clientNonceB64 || r.selection?.cipher !== "aes-256-gcm" || canonical(r.context) !== canonical(context)) throw new Error("Orca answered something else");
    if (!same(unbase64(r.desktopPublicKeyB64), key)) throw new Error("another computer answered");
    const list = (l) => join(u32(l.length), ...l.map((s) => join(u32(bytes(s).length), bytes(s)))), field = (name, v) => join(u32(bytes(name).length), bytes(name), u32(v.length), v);
    const of = (side) => ["protocol", "initiator", "responder", "transport", "relayHostId"].map((k) => field(`${side}.context.${k === "relayHostId" ? "relay-host-id" : k}`, bytes(context[k] ?? "")));
    const M = "mobile-to-desktop", D = "desktop-to-mobile", theirs = unbase64(r.desktopNonceB64);
    const transcript = join(
      field("domain", bytes("orca-mobile-e2ee/v2/transcript")), field(`${M}.type`, bytes("e2ee_hello")), field(`${M}.version`, u32(2)), field(`${M}.client-public-key`, unbase64(hello.clientPublicKeyB64)), field(`${M}.client-nonce`, nonce),
      field(`${M}.capabilities.framing`, join(u32(1), u32(2))), field(`${M}.capabilities.payload-kinds`, list(["text", "binary"])), field(`${M}.capabilities.ciphers`, list(["aes-256-gcm"])), ...of(M),
      field(`${D}.type`, bytes("e2ee_ready")), field(`${D}.version`, u32(2)), field(`${D}.desktop-public-key`, key), field(`${D}.client-nonce-echo`, nonce), field(`${D}.desktop-nonce`, theirs),
      field(`${D}.selection.framing`, u32(2)), field(`${D}.selection.payload-kinds`, list(["text", "binary"])), field(`${D}.selection.cipher`, bytes("aes-256-gcm")), ...of(D),
    );
    const hash = c.sha256(transcript), all = c.hkdf(boxKey(c.shared(mine, key)), c.sha256(join(bytes("orca-mobile-e2ee/v2/salt\0"), nonce, theirs)), join(bytes("orca-mobile-e2ee/v2/session\0"), hash), 96);
    keys = { out: all.slice(0, 32), into: all.slice(32, 64), session: all.slice(64) };
    state = "auth";
    socket.send(seal(JSON.stringify({ type: "e2ee_auth", v: 2, transcriptHashB64: base64(hash), deviceToken: secret.token })));
  }
  function heard(data) {
    if (relayHostId && data[0] === "{" && data.includes('"relay-moved"')) return on("moved", JSON.parse(data).cellUrl); // the relay's own words are not sealed
    if (state === "relay") {
      const r = JSON.parse(data);
      if (r.type !== "relay-hello") return;
      if (!r.ok) throw Object.assign(new Error(`the relay said no: ${r.code ?? ""}`), { relay: r.code });
      state = "hello";
      if (r.e2eeHelloForwarded !== true) socket.send(JSON.stringify(hello));
      return;
    }
    if (state === "hello") return agree(JSON.parse(data));
    let plain = open(typeof data === "string" ? unbase64(data) : data, typeof data === "string" ? TEXT : BINARY);
    if (!plain) throw new Error("a message did not open");
    if (typeof data !== "string") {
      if (plain[0] !== 0x7a) return; // only what is text inside is for us
      plain = unpacked(plain);
      if (!plain) return;
    }
    const words = text(plain);
    if (state === "auth") {
      const r = JSON.parse(words);
      if (r.type !== "e2ee_authenticated") throw Object.assign(new Error("Orca did not take the key"), { refused: ["unauthorized", "device_revoked"].includes(r.error?.code) });
      return (state = "open"), on("ready");
    }
    on("text", words);
  }
  const socket = pockon.socket(at, {
    headers: headers?.(base64url(bytes(JSON.stringify(hello)))),
    on(name, data, code) {
      if (over) return;
      if (name === "open") return socket.send(first ?? JSON.stringify(hello));
      if (name === "closed") return (over = true), on("closed", Object.assign(new Error(data || `closed (${code})`), { code, relay: relayHostId && code }));
      try {
        heard(data);
      } catch (e) {
        end(e);
      }
    },
  });
  return { send: (words) => state === "open" && !over && (socket.send(seal(words)), true), close: () => ((over = true), socket.close()) };
}

/** What Orca packed: a head of six bytes (what, of what, how long) and one gzip. Only text matters here. */
const unpacked = (frame) => (frame[1] === 1 ? c.gunzip(frame.slice(6)) : null);

// ------------------------------------------------------------------ the requests

const PATIENCE = 20_000;

/** An open line to Orca: `ask` for one answer, `follow` for one that goes on. */
function line(how) {
  const waits = new Map(), id = () => hex(c.random(8));
  let ready, failed, over = false;
  const opened = new Promise((yes, no) => ((ready = yes), (failed = no)));
  const wire = channel({
    ...how,
    on(name, data) {
      if (name === "ready") return ready();
      if (name === "moved") return how.moved?.(data);
      if (name === "text") return answer(JSON.parse(data));
      over = true;
      failed(data);
      for (const w of [...waits.values()]) w.no(data);
      waits.clear();
      how.closed?.(data);
    },
  });
  function answer(r) {
    const w = waits.get(r.id);
    if (!w) return;
    if (!r.ok) return waits.delete(r.id), w.no(Object.assign(new Error(r.error.message), { is: r.error.code }));
    if (w.follow) return w.follow(r.result);
    waits.delete(r.id), w.yes(r.result);
  }
  const self = {
    opened,
    ask(method, params, patience = PATIENCE) {
      const n = id();
      return new Promise((yes, no) => {
        if (over || !wire.send(JSON.stringify({ id: n, method, ...(params === undefined ? {} : { params }) }))) return no(new Error("no line to Orca"));
        waits.set(n, { yes, no });
        pockon.wait(patience).then(() => waits.delete(n) && no(new Error(`${method}: no answer`)));
      });
    },
    follow(method, params, on, no = () => {}) {
      const n = id();
      waits.set(n, { follow: on, no });
      wire.send(JSON.stringify({ id: n, method, ...(params === undefined ? {} : { params }) }));
    },
    close: () => ((over = true), wire.close()),
  };
  return self;
}

/** Through Orca's relay, that takes a phone to a computer behind any network. */
const byRelay = (relay, secret, credential, more) =>
  line({
    ...more, secret, relayHostId: relay.host, at: `${relay.cell}/v1/connect/${relay.host}`,
    first: JSON.stringify({ type: "relay-auth", v: 1, mode: "connect", credential }),
    headers: (hello) => ({ authorization: `Bearer ${credential}`, "x-orca-e2ee-hello": hello }),
  });

// ------------------------------------------------------------------ pairing

async function pair(code) {
  const o = offer(code), secret = { token: o.deviceToken, key: o.publicKeyB64 };
  let l;
  if (o.relay) l = byRelay({ cell: o.relay.cellUrl, host: o.relay.relayHostId }, secret, o.relay.inviteToken);
  else {
    const at = /^(wss?):\/\/([^/?#]+)(\/[^?#]*)?/.exec(o.endpoint ?? "");
    if (!at) throw new Error("the code has no address");
    await pockon.server(`${at[1] === "wss" ? "https" : "http"}://${at[2]}`);
    secret.path = at[3] ?? "/";
    l = line({ secret, at: secret.path });
  }
  try {
    await l.opened;
    await l.ask("runtime.clientCapabilities.update", { clientCapabilities: CAN });
    if (o.relay) {
      const token = base64url(c.random(32)), reqId = `install-${base64url(c.random(16))}`;
      await l.ask("pairing.provisionRelay", { reqId, newResumeTokenHash: base64url(c.sha256(bytes(token))) });
      const { relay } = await l.ask("pairing.getEndpoints", { installReqId: reqId });
      secret.relay = { director: relay?.directorUrl ?? o.relay.directorUrl, cell: relay?.cellUrl ?? o.relay.cellUrl, host: o.relay.relayHostId, token };
    }
    return secret;
  } finally {
    l.close();
  }
}
