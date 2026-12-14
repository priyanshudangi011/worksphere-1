import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";

const payload = Buffer.from("synthetic attachment");
const fakeToken = "fixture-invitation-token";
const objects = new Map();
let emailAttempts = 0;
let conditionalWrites = 0;
const fixture = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (request.url === "/emails" && request.method === "POST") {
      assert.equal(request.headers.authorization, "Bearer re_fixture_only");
      const message = JSON.parse(body.toString());
      assert.deepEqual(Array.isArray(message.to) ? message.to : [message.to], ["recipient@example.test"]);
      assert.match(message.text, /http:\/\/127\.0\.0\.1:3000\/accept-invitation\?token=fixture-invitation-token/);
      response.setHeader("Content-Type", "application/json");
      if (++emailAttempts === 1) {
        response.end(JSON.stringify({ id: "local-email-fixture" }));
      } else {
        response.statusCode = 503;
        response.end(JSON.stringify({ name: "application_error", statusCode: 503, message: `Unavailable: ${fakeToken}` }));
      }
      return;
    }
    const key = new URL(request.url, "http://127.0.0.1").pathname;
    assert.equal(key, "/fixture-bucket/assessment/org/project/task/file.bin");
    assert.match(request.headers.authorization, /^AWS4-HMAC-SHA256 /);
    if (request.method === "PUT") {
      assert.equal(request.headers["if-none-match"], "*");
      conditionalWrites++;
      if (objects.has(key)) {
        response.writeHead(412, { "Content-Type": "application/xml" });
        response.end("<Error><Code>PreconditionFailed</Code></Error>");
      } else {
        objects.set(key, body);
        response.end();
      }
    } else if (request.method === "GET" && objects.has(key)) {
      response.end(objects.get(key));
    } else if (request.method === "DELETE") {
      objects.delete(key);
      response.writeHead(204).end();
    } else {
      response.writeHead(404, { "Content-Type": "application/xml" });
      response.end("<Error><Code>NoSuchKey</Code></Error>");
    }
  } catch {
    response.writeHead(400, { "Content-Type": "application/xml" });
    response.end("<Error><Code>FixtureContractMismatch</Code></Error>");
  }
});

fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const origin = `http://127.0.0.1:${fixture.address().port}`;

Object.assign(process.env, {
  RESEND_BASE_URL: origin,
  RESEND_API_KEY: "re_fixture_only",
  EMAIL_FROM: "WorkSphere <sender@example.test>",
  WEB_ORIGIN: "http://127.0.0.1:3000",
  STORAGE_DRIVER: "s3",
  AWS_ENDPOINT_URL: origin,
  AWS_ENDPOINT_URL_S3: origin,
  AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "false",
  AWS_REGION: "us-east-1",
  AWS_ACCESS_KEY_ID: "fixture-only",
  AWS_SECRET_ACCESS_KEY: "fixture-only",
  AWS_EC2_METADATA_DISABLED: "true",
  S3_BUCKET: "fixture-bucket",
  S3_PREFIX: "assessment"
});
delete process.env.AWS_SESSION_TOKEN;

try {
  const { invitationEmailService } = await import("../apps/api/dist/modules/invitations/invitation-email.service.js");
  const { attachmentStorageService } = await import("../apps/api/dist/modules/tasks/attachment-storage.service.js");
  const invitation = { email: "recipient@example.test", organizationName: "Fixture", role: "TEAM_MEMBER", token: fakeToken };
  assert.equal(await invitationEmailService.send(invitation), "sent");
  await assert.rejects(() => invitationEmailService.send(invitation), error =>
    error.statusCode === 503 && error.message.includes("[REDACTED]") && !error.message.includes(fakeToken)
  );
  assert.equal(emailAttempts, 2);

  const key = "org/project/task/file.bin";
  await attachmentStorageService.save(key, payload);
  await attachmentStorageService.save(key, payload);
  await assert.rejects(() => attachmentStorageService.save(key, Buffer.from("different payload")),
    error => error.statusCode === 409);
  assert.deepEqual(await attachmentStorageService.read(key), payload);
  assert.equal(conditionalWrites, 3);
  await attachmentStorageService.remove(key);
  assert.equal(objects.size, 0);
  console.log("Local HTTP provider contracts passed: Resend delivery/failure and S3 signed conditional write, replay, read, and delete.");
} finally {
  fixture.closeAllConnections();
  await new Promise((resolve, reject) => fixture.close(error => error ? reject(error) : resolve()));
}
