// The translator through Orca's relay: Orca's own runtime behind the stand-in relay of Orca's own tests (its real one takes an
// account). relay-host.sh beside this file starts it. From service/server:
//   NODE_TLS_REJECT_UNAUTHORIZED=0 bun test ../../plugins/orca/tests/relay.e2e.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { callIt, pair, run, stop, type Work } from "../../../service/server/src/translator/run";

const HOST = "http://127.0.0.1:6790", FRONT = "https://localhost:6791";
const state = async () => (await fetch(`${HOST}/state`)).json() as any;
const set = (path: string, body = "") => fetch(HOST + path, { method: "POST", body });
let front: ReturnType<typeof Bun.serve>, code = "", ended = false;
const work: Work = {
  name: "orca", server: "https://relay.onorca.dev", own: true, hosts: [FRONT], code: await Bun.file(`${import.meta.dir}/../translator.js`).text(),
  login: async () => ({}), kept: null, keep: async (s) => void (work.kept = s), gadgets: async () => [], siblings: async () => [], over: async () => void (ended = true), send: async () => {},
};
const heads: Record<string, string | null>[] = [];

beforeAll(async () => {
  const { url, cell } = (await (await fetch(`${HOST}/start`)).json()) as any;
  code = url;
  // Encrypted as the real one, in front of both: a translator reaches only https addresses.
  const dir = mkdtempSync(`${tmpdir()}/relay-`);
  Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", `${dir}/k`, "-out", `${dir}/c`]);
  front = Bun.serve<{ path: string; to?: WebSocket; early: (string | Buffer)[] }>({
    port: 6791, hostname: "localhost", tls: { key: Bun.file(`${dir}/k`), cert: Bun.file(`${dir}/c`) },
    async fetch(q, server) {
      const path = new URL(q.url).pathname;
      heads.push({ auth: q.headers.get("authorization"), hello: q.headers.get("x-orca-e2ee-hello") });
      if (server.upgrade(q, { data: { path, early: [] } })) return;
      return fetch(HOST + path, { method: q.method, body: await q.text() });
    },
    websocket: {
      open(s) {
        const to = (s.data.to = new WebSocket(cell + s.data.path));
        to.binaryType = "arraybuffer";
        to.onopen = () => s.data.early.splice(0).forEach((m) => to.send(m));
        to.onmessage = (e) => void s.send(e.data);
        to.onclose = (e) => s.close(e.code >= 4000 ? e.code : 1000, e.reason);
      },
      message: (s, m) => void (s.data.to!.readyState === 1 ? s.data.to!.send(m) : s.data.early.push(m)),
      close: (s) => s.data.to?.close(),
    },
  });
});
afterAll(() => (stop("orca"), front?.stop(true)));
const home = () => callIt("orca", "ask", { op: "home" }, { id: "g1" });
async function until(is: () => Promise<boolean>, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(200)) if (await is().catch(() => false)) return;
  throw new Error("it did not come");
}

test("the code of a computer behind the relay pairs, and leaves a key of its own", async () => {
  const r = await pair(work, code, "quadrado");
  (work.server = r.server), (work.secret = r.secret);
  expect(await state()).toMatchObject({ installs: 1, inviteSpent: true });
  expect(heads[0]!.hello).toBeTruthy();
  expect(JSON.stringify(r.secret)).not.toContain("I".repeat(43)); // the invite serves once
}, 60_000);

test("the line that stays goes by that key", async () => {
  run("orca", work);
  await until(async () => Array.isArray((await home()).works));
}, 40_000);

test("cut in the middle, it comes back by itself, asking where the computer is", async () => {
  const { resolves } = await state();
  await set("/cut");
  await until(async () => (await state()).resolves > resolves && Array.isArray((await home()).works));
}, 60_000);

test("with the computer off it says so, and comes back when it is on", async () => {
  await set("/offline", "yes"), await set("/cut");
  await until(async () => (await home()).away === true);
  await set("/offline", "no");
  await until(async () => Array.isArray((await home()).works), 60_000);
  expect(ended).toBe(false);
}, 90_000);

test("the same code does not pair twice", async () => {
  expect(pair({ ...work, secret: undefined }, code, "outro")).rejects.toThrow();
}, 30_000);
