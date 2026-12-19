// Run by smoke.sh inside a disposable, offline Gateway. Each execution belongs
// to one operator connection, so keep it open until we've read back the edit.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { on } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const socket = new WebSocket("ws://127.0.0.1:18789");
const messages = on(socket, "message", { close: ["close"], signal: AbortSignal.timeout(150_000) });
async function receive(matches) {
  while (true) {
    const { value, done } = await messages.next();
    assert(!done, "Gateway disconnected");
    const frame = JSON.parse(value[0].data);
    if (matches(frame)) return frame;
  }
}
async function rpc(method, params) {
  const id = crypto.randomUUID();
  socket.send(JSON.stringify({ type: "req", id, method, params }));
  const result = await receive(frame => frame.type === "res" && frame.id === id);
  assert(result.ok, method + ": " + result.error?.message);
  return result.payload;
}

try {
  await receive(frame => frame.event === "connect.challenge");
  await rpc("connect", {
    minProtocol: 4, maxProtocol: 4,
    client: { id: "cli", mode: "cli", platform: "linux", version: "1.0.0" },
    role: "operator", scopes: ["operator.read", "operator.write"],
    auth: { token: process.env.OPENCLAW_GATEWAY_TOKEN },
  });
  const status = await rpc("computer.status", { probe: true });
  assert(status.configured && status.available, status.error || "Computer unavailable");
  const provider = status.computerUse.provider;
  assert.equal(provider.id, "cua-computer");
  const executionId = crypto.randomUUID();
  async function invoke(command, params) {
    const result = await rpc("computer.invoke", {
      command, generation: provider.generation, params: { ...params, executionId },
      timeoutMs: 60_000, idempotencyKey: crypto.randomUUID(),
    });
    return result.payload;
  }
  async function act(action, params = {}) {
    const result = await invoke("computer.act", { action, ...params });
    assert(result.ok, action + " failed: " + JSON.stringify(result.error));
    return result;
  }
  const shot = await invoke("screen.snapshot", { format: "png", maxWidth: 1280 });
  assert(shot.base64?.startsWith("iVBOR") && shot.displayFrameId, "Expected a PNG frame");
  console.log("Captured the managed desktop via cua-computer");

  const apps = (await act("list_apps")).details.apps;
  const editor = apps.find(app => /mousepad/i.test(app.name));
  assert(editor, "Mousepad not found");
  await act("launch_app", { app: editor.app });
  let windowRef;
  for (let i = 0; i < 40 && !windowRef; i++) {
    await delay(500);
    const windows = (await act("list_windows")).details.windows;
    windowRef = windows.find(w => /mousepad/i.test(w.appName + " " + w.title))?.windowRef;
  }
  assert(windowRef, "Mousepad did not open");
  await act("bring_to_front", { windowRef });
  await delay(500); // Allow the editor accessibility tree to settle after focus.
  async function textArea() {
    const { observation } = await act("get_window_state", { windowRef, includeScreenshot: false });
    // The editor is the largest text field, even when a search entry is visible.
    const area = el => el.bounds.width * el.bounds.height;
    const [field] = observation.elements
      .filter(el => /text.?area|text.?field|^(text|entry|edit|editable text)$/i.test(el.role))
      .sort((left, right) => area(right) - area(left));
    assert(field, "Missing accessible editor");
    const target = { windowRef, observationId: observation.observationId,
      elementRef: field.elementRef, deliveryMode: "foreground" };
    return { target, text: [field.value, field.label].join(" ") };
  }
  const marker = "CUA-" + crypto.randomUUID();
  await act("left_click", (await textArea()).target);
  await act("type", { ...(await textArea()).target, text: marker });
  assert((await textArea()).text.includes(marker), "Typed marker could not be read back");
  console.log("Mousepad launch, click, text input and readback passed");

  // The fixture has no backend state. Only this exact input mutates the title
  // seen by XFCE and the <main> text returned through the Browser tool.
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(`<title>Shared tab</title><input aria-label="Marker"><main>Ready</main>
      <script>document.querySelector("input").oninput = e => {
        document.title = document.querySelector("main").textContent = e.target.value;
      }</script>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  async function browser(action, params = {}) {
    const response = await fetch("http://127.0.0.1:18789/tools/invoke", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.OPENCLAW_GATEWAY_TOKEN,
      },
      body: JSON.stringify({ tool: "browser", args: { action, ...params } }),
      signal: AbortSignal.timeout(45_000),
    });
    const reply = await response.json();
    assert(reply.ok && !reply.result.isError, action + ": " + JSON.stringify(reply.error || reply.result));
    assert(reply.result.content.every(item => item.type === "text"), "Unexpected image");
    return reply.result.details;
  }
  const url = "http://127.0.0.1:" + server.address().port + "/";
  const { targetId } = await browser("open", { url });
  assert(targetId);
  await browser("focus", { targetId });
  const snapshot = await browser("snapshot", { targetId });
  const ref = snapshot.text.match(/textbox "Marker" \[ref=(\w+)\]/)?.[1];
  assert(ref, snapshot.text);
  const prefix = "DOM-" + crypto.randomUUID().slice(0, 8);
  await browser("act", { targetId, request: { kind: "type", ref, text: prefix } });
  let chromium;
  for (let i = 0; i < 40 && !chromium; i++) {
    await delay(250);
    const { windows } = (await act("list_windows")).details;
    chromium = windows.find(w => w.title.includes(prefix) && /chromium/i.test(w.title + w.appName));
  }
  assert(chromium, "CUA could not see the title set through Browser");
  await act("bring_to_front", { windowRef: chromium.windowRef });
  await act("key", { keys: "End" });
  const suffix = "-CUA-" + crypto.randomUUID().slice(0, 8);
  await act("type", { text: suffix });
  const readback = await browser("text", { targetId, selector: "main", maxChars: 100 });
  assert.equal(readback.targetId, targetId);
  assert(readback.text.includes(prefix + suffix), readback.text);
  console.log("Same Chromium tab passed: Browser DOM -> CUA window -> desktop typing -> Browser text", targetId);
  server.close();
} finally {
  socket.close();
}
