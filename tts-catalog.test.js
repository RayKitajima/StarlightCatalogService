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
    sourceDir: "source", targetDir: "out", baseUrl: "https://catalog.example",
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
  function generate(icon) {
    const zip = new AdmZip();
    zip.addFile("entity.json", Buffer.from(JSON.stringify(service)));
    if (icon) {
      zip.addFile("icon.png", icon);
      zip.addFile("private.txt", Buffer.from("unrelated"));
    }
    zip.writeZip(path.join(featured, "Test Voice.zip"));
    return runGenerator();
  }
  function runGenerator() {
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

  const listing = () => read("TTSServices/Featured/index.json").items[0].digest;
  service.imageSource = { kind: "remote", url: "https://example.com/Icons/custom.png" };
  assert.equal(generate().status, 0);
  assert.deepEqual(listing().imageSource, service.imageSource);
  assert.deepEqual(read(item.path + "/entity.json"), service);

  for (const url of ["http://example.com/a", "https://secret@example.com/a",
    "https://example.com/a?secret", "https://example.com/a#secret"]) {
    service.imageSource.url = url;
    const invalid = generate();
    assert.match(invalid.stderr, /Invalid TTS imageSource/);
    assert.doesNotMatch(invalid.stderr, /secret/);
  }
  service.imageSource = { kind: "local", url: "../icon.png" };
  assert.match(generate().stderr, /Invalid TTS imageSource/);
  service.imageSource.url = "icon.png";
  assert.match(generate().stderr, /Missing, oversized/);
  assert.match(generate(Buffer.from("invalid")).stderr, /Invalid TTS icon/);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(513, 16);
  assert.match(generate(oversized).stderr, /Invalid TTS icon/);
  assert.equal(generate(png).status, 0);
  const imageSource = { kind: "remote", url: "https://catalog.example/" + item.path + "/icon.png" };
  assert.deepEqual(listing().imageSource, imageSource);
  assert.deepEqual(read(item.path + "/entity.json"), { ...service, imageSource });
  assert.deepEqual(fs.readFileSync(path.join(dir, "out", item.path, "icon.png")), png);
  assert.ok(!fs.existsSync(path.join(dir, "out", item.path, "private.txt")));
  fs.unlinkSync(path.join(featured, "Test Voice.zip"));
  const json = path.join(featured, "Test Voice.json");
  fs.writeFileSync(json, JSON.stringify({ ...service, iconData: png.toString("base64") }));
  const standalone = runGenerator();
  assert.equal(standalone.status, 0, standalone.stderr);
  assert.deepEqual(read(item.path + "/entity.json"), { ...service, imageSource });
  assert.deepEqual(listing().imageSource, imageSource);
  fs.unlinkSync(json);
  delete service.imageSource;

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
