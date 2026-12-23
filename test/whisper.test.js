const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { WhisperServer, files } = require("../app/whisper");
const LocalVision = require("../app/local-vision");
const {
  ready,
  transcribe,
  usePackagedWhisper,
  WhisperUnavailable,
} = require("../app/local-services");

const wav = "data:audio/wav;base64,UklGRg==";
const ok = (data) => ({
  ok: true,
  json: async () => data,
  arrayBuffer: async () => new ArrayBuffer(0),
});
const healthy = async (url) =>
  ok(url.endsWith("/health") ? { status: "ok" } : { text: " Scroll down." });

function fixture(options = {}) {
  const launched = [];
  const spawn = (program, args, { cwd, stdio }) => {
    const child = new EventEmitter();
    Object.assign(child, {
      program: path.basename(program),
      args,
      cwd,
      stdio,
      pid: launched.length + 1,
      stdin: Object.assign(new EventEmitter(), { end() {} }),
      kill() {
        child.killed = true;
      },
    });
    launched.push(child);
    options.launched?.(child);
    return child;
  };
  const server = new WhisperServer("/speech", {
    platform: "win32",
    arch: "x64",
    request: healthy,
    ...options,
    spawn,
  });
  return { server, launched };
}

test("the packaged server is private to Opensky and starts once", async () => {
  const { server, launched } = fixture();
  const [a, b] = await Promise.all([server.start(), server.start()]);
  assert.equal(a, b);
  assert.equal(await server.start(), a);
  assert.equal(launched.length, 1);
  assert.match(a, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{32}$/);
  const { args, cwd, stdio } = launched[0];
  assert.equal(args[args.indexOf("--host") + 1], "127.0.0.1");
  assert(a.endsWith(args[args.indexOf("--request-path") + 1]));
  // A user name outside the Windows code page must not reach the server.
  assert.equal(cwd, "/speech");
  assert.equal(path.basename(args.at(-1)), args.at(-1));
  assert.equal(stdio[0], "pipe");
  const other = fixture();
  assert.notEqual(
    new URL(await other.server.start()).pathname,
    new URL(a).pathname,
  );
});

test("a slow packaged Whisper skips previews and still runs the final command", async (t) => {
  t.after(() => usePackagedWhisper(null));
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { server } = fixture({
    request: async (url) => {
      if (url.endsWith("/inference")) now += 500;
      return healthy(url);
    },
  });
  usePackagedWhisper(server);
  let calls = 0;
  const actions = [];
  const client = new LocalVision(
    null,
    {
      partial() {},
      arm() {},
      cancel() {},
      status() {},
      done() {},
      act: async (steps) => void actions.push(...steps),
      error: assert.fail,
      frame: assert.fail,
    },
    (url) => {
      assert.equal(url, server.url + "/inference");
      calls++;
      return healthy(url);
    },
  );
  t.after(() => {
    client.close();
    server.close();
  });
  await client.voiceReady();
  for (let i = 0; i < 20; i++) client.audio(Buffer.alloc(640, 20));
  await new Promise(setImmediate);
  assert.equal(calls, 0);
  for (let i = 0; i < 13; i++) client.audio(Buffer.alloc(640));
  await new Promise(setImmediate);
  assert.equal(calls, 1);
  assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
  // The completed command was fast, so a new utterance can show a preview.
  for (let i = 0; i < 20; i++) client.audio(Buffer.alloc(640, 20));
  await new Promise(setImmediate);
  assert.equal(calls, 2);
  assert.equal(actions.length, 1);
});

test("a processor without AVX moves to the compatible build and stays there", async () => {
  const { server, launched } = fixture({
    launched: (child) => {
      if (child.program === "whisper-server.exe")
        setImmediate(() => child.emit("exit", 0xc000001d));
    },
    request: async (url, options) => {
      if (launched.at(-1).program === "whisper-server.exe")
        return new Promise((_, reject) =>
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason),
          ),
        );
      return healthy(url);
    },
  });
  await server.start();
  assert.deepEqual(
    launched.map((c) => c.program),
    ["whisper-server.exe", "whisper-server-compat.exe"],
  );
  launched.at(-1).emit("exit", 1);
  await server.start();
  assert.equal(launched.at(-1).program, "whisper-server-compat.exe");
});

test("a connection lost just before the crash still picks the compatible build", async () => {
  const { server, launched } = fixture({
    request: async (url) => {
      const child = launched.at(-1);
      if (
        child.program === "whisper-server.exe" &&
        url.endsWith("/inference")
      ) {
        setImmediate(() => child.emit("exit", 0xc000001d));
        throw new TypeError("fetch failed");
      }
      return healthy(url);
    },
  });
  await server.start();
  assert.deepEqual(
    launched.map((c) => c.program),
    ["whisper-server.exe", "whisper-server-compat.exe"],
  );
});

test("a damaged installation says so and asks no other speech server", async () => {
  const { server, launched } = fixture();
  server.incomplete = true;
  usePackagedWhisper(server);
  try {
    await assert.rejects(
      ready("whisper", async () => assert.fail("Contacted another server")),
      /Install Opensky again/,
    );
    assert.equal(launched.length, 0);
  } finally {
    usePackagedWhisper(null);
  }
});

test("other failures retry the same build, then give up", async () => {
  const { server, launched } = fixture({
    launched: (child) => setImmediate(() => child.emit("exit", 1)),
    request: async () => {
      throw Error("fetch failed");
    },
  });
  await assert.rejects(server.start(), /exited with 1/);
  assert.deepEqual(
    launched.map((c) => c.program),
    Array(3).fill("whisper-server.exe"),
  );
});

test("a stalled server is stopped instead of hanging voice", async () => {
  const { server, launched } = fixture({
    timeout: 30,
    request: async () => ({ ok: false }),
  });
  await assert.rejects(server.start(), { name: "TimeoutError" });
  assert.deepEqual(
    launched.map((c) => c.killed),
    [true],
  );
});

test("closing Opensky stops the server, even while it starts", async () => {
  const running = fixture();
  await running.server.start();
  running.server.close();
  assert(running.launched[0].killed);
  await assert.rejects(running.server.start(), /closing/);

  const { server, launched } = fixture({
    request: async () => ({ ok: false }),
    launched: (child) => {
      child.kill = () => {
        child.killed = true;
        setImmediate(() => child.emit("exit", null));
      };
    },
  });
  const starting = server.start();
  while (!launched.length) await new Promise(setImmediate);
  server.close();
  await assert.rejects(starting);
  assert.equal(launched.length, 1);
});

test("speech uses the packaged server, restarts it and explains a failure", async (t) => {
  t.after(() => usePackagedWhisper(null));
  const { signal } = new AbortController();
  const { server, launched } = fixture();
  usePackagedWhisper(server);
  const urls = [];
  const request = async (url) => {
    urls.push(url);
    return healthy(url);
  };
  assert.equal(await transcribe(wav, request, signal, "en"), "Scroll down");
  launched[0].emit("exit", 1);
  assert.equal(await transcribe(wav, request, signal, "en"), "Scroll down");
  assert.equal(launched.length, 2);
  assert.notEqual(urls[0], urls[1]);
  assert(urls.every((url) => /\/[a-f0-9]{32}\/inference$/.test(url)));

  usePackagedWhisper({ start: () => Promise.reject(Error("spawn EACCES")) });
  await assert.rejects(ready("whisper"), (error) => {
    assert(error instanceof WhisperUnavailable);
    assert.match(error.message, /Voice couldn’t start.*You can still type/);
    assert.doesNotMatch(error.message, /127\.0\.0\.1|whisper-server|EACCES/);
    return true;
  });
});

test("an incomplete installation falls back to a separate server", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-speech-"));
  try {
    for (const platform of ["darwin", "win32"]) {
      const server = new WhisperServer(dir, { platform });
      const list = files(platform);
      for (const name of list) {
        assert.equal(server.available(), false);
        fs.writeFileSync(path.join(dir, name), "");
      }
      assert.equal(server.available(), true);
      for (const name of list) fs.rmSync(path.join(dir, name));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("voice problems never ask people to start a server", () => {
  const { translate } = require("../app/i18n");
  for (const text of [
    "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
    "Voice couldn’t start. You can skip this and type, then try again later.",
    "Voice stopped unexpectedly. Try again.",
  ]) {
    assert.doesNotMatch(text, /whisper|server/i);
    for (const locale of ["ko", "zh-Hans", "zh-Hant"])
      assert.notEqual(translate(locale, text), text, locale);
  }
});

test("Windows ARM voice needs only the native server and never launches an x64 fallback", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-arm-speech-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const options = { platform: "win32", arch: "arm64" };
  const server = new WhisperServer(dir, options);
  const native = ["whisper-server.exe", "ggml-base-q5_1.bin", "LICENSE"];
  for (const file of native) fs.writeFileSync(path.join(dir, file), "");
  assert.deepEqual(files("win32", "arm64"), native);
  assert(server.available());
  assert.equal(
    new WhisperServer(dir, { ...options, arch: "x64" }).available(),
    false,
  );
  const broken = fixture({
    ...options,
    launched: (child) => setImmediate(() => child.emit("exit", 0xc000001d)),
    request: async () => {
      throw new TypeError("fetch failed");
    },
  });
  await assert.rejects(broken.server.start());
  assert.deepEqual(
    [...new Set(broken.launched.map((c) => c.program))],
    ["whisper-server.exe"],
  );
});

test("a slow warm-up helps the first short command without trimming a word", async (t) => {
  t.after(() => usePackagedWhisper(null));
  const { wave } = require("../app/speech");
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { server } = fixture({
    request: async (url) => {
      if (url.endsWith("/inference")) now += 15000;
      return healthy(url);
    },
  });
  t.after(() => server.close());
  usePackagedWhisper(server);
  const sizes = [];
  async function speak(seconds, elapsed) {
    const data = wave(Buffer.alloc(32000 * seconds, 8), 16000);
    const signal = new AbortController().signal;
    return transcribe(
      data,
      async (_, { body }) => {
        sizes.push(body.get("audio_ctx"));
        assert.deepEqual(
          Buffer.from(await body.get("file").arrayBuffer()),
          Buffer.from(data.split(",")[1], "base64"),
        );
        now += elapsed;
        return ok({ text: "Scroll down." });
      },
      signal,
      "en",
    );
  }
  await speak(2, 8000);
  await speak(12, 9000);
  await speak(25, 90);
  await speak(2, 90);
  usePackagedWhisper(null);
  await speak(2, 90);
  assert.deepEqual(sizes, ["1024", "1112", null, null, null]);
});

test("a timeout changes only the next request on the same server and never resends audio", async (t) => {
  t.after(() => usePackagedWhisper(null));
  const { wave } = require("../app/speech");
  const data = wave(Buffer.alloc(64000, 8), 16000);
  const { server } = fixture();
  t.after(() => server.close());
  usePackagedWhisper(server);
  const sizes = [];
  for (const failure of ["AbortError", "TimeoutError"]) {
    await assert.rejects(
      transcribe(
        data,
        async (_, { body }) => {
          sizes.push(body.get("audio_ctx"));
          throw new DOMException("cancelled", failure);
        },
        new AbortController().signal,
        "en",
      ),
    );
  }
  const read = async (_, { body }) => {
    sizes.push(body.get("audio_ctx"));
    return ok({ text: "Stop." });
  };
  await transcribe(data, read, new AbortController().signal, "en");
  const other = fixture().server;
  t.after(() => other.close());
  usePackagedWhisper(other);
  await transcribe(data, read, new AbortController().signal, "en");
  assert.deepEqual(sizes, [null, null, "1024", null]);
});

test("Whisper uses more of a Windows processor with threads to spare", () => {
  const args = (options) => {
    const { server } = fixture(options);
    return server.args(8178, "/secret");
  };
  const threads = (options) => {
    const list = args(options);
    // The model stays last, as a name without a folder.
    assert.equal(list.at(-1), "ggml-base-q5_1.bin");
    const at = list.indexOf("--threads");
    return at < 0 ? undefined : list[at + 1];
  };
  // Whisper picks four itself. Never ask for more than half the processor.
  for (const [parallelism, expected] of [
    [2, undefined],
    [4, undefined],
    [8, undefined],
    [12, "6"],
    [16, "8"],
    [32, "8"],
  ])
    assert.equal(threads({ parallelism }), expected, parallelism + " threads");
  // A Mac uses its graphics processor.
  assert.equal(threads({ platform: "darwin", parallelism: 16 }), undefined);
});

test("a shortened clip never makes the next one take the full window again", async (t) => {
  t.after(() => usePackagedWhisper(null));
  const { wave } = require("../app/speech");
  let now = 0;
  let full = 440;
  t.mock.method(performance, "now", () => now);
  const { server } = fixture({
    request: async (url) => {
      if (url.endsWith("/inference")) now += full;
      return healthy(url);
    },
  });
  t.after(() => server.close());
  usePackagedWhisper(server);
  const sizes = [];
  const speak = () =>
    transcribe(
      wave(Buffer.alloc(64000, 8), 16000),
      async (_, { body }) => {
        const size = body.get("audio_ctx");
        sizes.push(size);
        // The work grows with the window.
        now += full * (size ? size / 1500 : 1);
        return ok({ text: "Scroll down." });
      },
      new AbortController().signal,
      "en",
    );
  // The short clip takes 300 ms or less, but this PC didn't get faster.
  full = 430;
  for (let i = 0; i < 4; i++) await speak();
  assert.deepEqual(sizes, ["1024", "1024", "1024", "1024"]);
  // Once it really is fast, the full window is used and stays in use.
  full = 200;
  for (let i = 0; i < 4; i++) await speak();
  assert.deepEqual(sizes.slice(4), ["1024", null, null, null]);
});

const minutes = (n) => n * 60000;
test("Whisper gives its memory back after ten minutes without voice", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let listening = false;
  const { server, launched } = fixture({ listening: () => listening });
  t.after(() => server.close());
  const first = await server.start();
  t.mock.timers.tick(minutes(9));
  // Any use starts the ten minutes again.
  assert.equal(await server.start(), first);
  t.mock.timers.tick(minutes(9));
  assert(!launched[0].killed);
  t.mock.timers.tick(minutes(1));
  assert(launched[0].killed);
  assert.equal(server.url, null);
  // Its exit arrives later and changes nothing.
  launched[0].emit("exit", null);
  assert.notEqual(await server.start(), first);
  assert.equal(launched.length, 2);
  // An open microphone keeps it, however long nobody speaks.
  listening = true;
  t.mock.timers.tick(minutes(60));
  assert(!launched[1].killed);
  listening = false;
  t.mock.timers.tick(minutes(10));
  assert(launched[1].killed);
});

test("Whisper never stops for being idle while it starts or reads a clip", async (t) => {
  t.after(() => usePackagedWhisper(null));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const health = Promise.withResolvers();
  const { server, launched } = fixture({
    request: async (url) => {
      await health.promise;
      return healthy(url);
    },
  });
  t.after(() => server.close());
  usePackagedWhisper(server);
  const starting = server.start();
  while (!launched.length) await new Promise(setImmediate);
  t.mock.timers.tick(minutes(10));
  assert(!launched[0].killed);
  health.resolve();
  await starting;
  const reply = Promise.withResolvers();
  const reading = transcribe(
    wav,
    () => reply.promise,
    new AbortController().signal,
    "en",
  );
  t.mock.timers.tick(minutes(30));
  assert(!launched[0].killed);
  reply.resolve(ok({ text: "Scroll down." }));
  assert.equal(await reading, "Scroll down");
  t.mock.timers.tick(minutes(10));
  assert(launched[0].killed);
  // Closing Opensky is still final.
  server.close();
  await assert.rejects(server.start(), /closing/);
});

test("a compatible build stays chosen after Whisper was idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { server, launched } = fixture();
  t.after(() => server.close());
  server.programs = ["whisper-server-compat.exe"];
  await server.start();
  t.mock.timers.tick(minutes(10));
  await server.start();
  assert.deepEqual(
    launched.map((c) => c.program),
    Array(2).fill("whisper-server-compat.exe"),
  );
});

test("voice waits for the first start only, and a failed restart still ends it", async (t) => {
  t.after(() => usePackagedWhisper(null));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let health = Promise.withResolvers();
  const { server, launched } = fixture({
    request: async (url) => {
      await health.promise;
      return healthy(url);
    },
  });
  t.after(() => server.close());
  usePackagedWhisper(server);
  const failures = [];
  const client = new LocalVision(null, {
    partial() {},
    voiceFailed: (error) => failures.push(error),
  });
  t.after(() => client.close());
  const settled = async (promise) => {
    let done = false;
    promise.then(() => (done = true));
    await new Promise(setImmediate);
    return done;
  };
  const first = client.voiceReady();
  assert.equal(await settled(first), false);
  health.resolve();
  await first;
  // After a rest it starts again while the person already speaks.
  t.mock.timers.tick(minutes(10));
  assert(launched[0].killed);
  health = Promise.withResolvers();
  assert.equal(await settled(client.voiceReady()), true);
  const reading = transcribe(wav, healthy, new AbortController().signal, "en");
  assert.equal(await settled(reading), false);
  health.resolve();
  assert.equal(await reading, "Scroll down");
  assert.equal(launched.length, 2);
  assert.deepEqual(failures, []);
  // If it can't, voice must not go on without anyone to hear it.
  t.mock.timers.tick(minutes(10));
  server.spawn = () => {
    throw Error("spawn EACCES");
  };
  await client.voiceReady();
  while (!failures.length) await new Promise(setImmediate);
  assert(failures[0] instanceof WhisperUnavailable);
  // The next session waits for an answer again.
  await assert.rejects(client.voiceReady(), WhisperUnavailable);
  assert.equal(failures.length, 1);
});

test("a session that ended hears nothing about a failed restart", async (t) => {
  t.after(() => usePackagedWhisper(null));
  const { server } = fixture();
  usePackagedWhisper(server);
  const client = new LocalVision(null, {
    voiceFailed: () => assert.fail("The session was over"),
  });
  await client.voiceReady();
  server.unload();
  server.spawn = () => {
    throw Error("spawn EACCES");
  };
  await client.voiceReady();
  client.close();
  await assert.rejects(server.start());
  await new Promise(setImmediate);
  server.close();
});
