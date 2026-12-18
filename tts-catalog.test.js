const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const AdmZip = require("adm-zip");

test("Speech Services packages preserve v1 exports and use catalog-relative paths", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tts-catalog-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(__dirname, "generate-index.js"), path.join(dir, "generate-index.js"));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
    sourceDir: "source", targetDir: "out",
  }));
  const featured = path.join(dir, "source/TTSServices/Featured");
  fs.mkdirSync(featured, { recursive: true });
  const service = {
    kind: "tts", version: 1, name: "Test Voice", description: "Example",
    spec: {
      endpoint: "https://example.com/tts", method: "POST",
      headers: { Authorization: "Bearer <credentials:ExampleKey>" },
      body: { input: "<text>" }, response: { kind: "binary", format: "mp3" },
    },
  };
  function generate() {
    const zip = new AdmZip();
    zip.addFile("entity.json", Buffer.from(JSON.stringify(service)));
    zip.writeZip(path.join(featured, "Test Voice.zip"));
    return spawnSync(process.execPath, ["generate-index.js"], {
      cwd: dir, encoding: "utf8",
      env: { ...process.env, NODE_PATH: path.dirname(path.dirname(require.resolve("adm-zip"))) },
    });
  }
  const read = file => JSON.parse(fs.readFileSync(path.join(dir, "out", file)));
  const result = generate();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read("index.json").items[0].path, "TTSServices");
  assert.equal(read("TTSServices/index.json").items[0].path, "Featured");
  const [item] = read("TTSServices/Featured/index.json").items;
  assert.equal(item.path, "TTSServices/Featured/Test-Voice");
  assert.equal(item.isDirectory, false);
  assert.deepEqual(item.digest, {
    entityType: "TTSService", name: service.name, description: "Example · ExampleKey",
    endpoint: service.spec.endpoint,
  });
  assert.deepEqual(read(item.path + "/entity.json"), service);

  service.version = 2;
  assert.match(generate().stderr, /Invalid TTS v1/);
  service.version = 1;
  service.spec.headers.Authorization = "Bearer example-literal";
  assert.match(generate().stderr, /credential placeholders/);
  service.spec.headers.Authorization = "Bearer <credentials:invalid-name>";
  assert.match(generate().stderr, /credential placeholders/);
  service.spec.headers = {};
  service.spec.body.items = [{ api_key: "example-literal" }];
  const rejected = generate();
  assert.match(rejected.stderr, /credential placeholders/);
  assert.doesNotMatch(rejected.stderr, /example-literal/);
  assert.ok(!fs.existsSync(path.join(dir, "out", item.path, "entity.json")));
});
