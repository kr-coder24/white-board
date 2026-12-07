const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { it } = require("node:test");
const mongoose = require("mongoose");
const request = require("supertest");
const { OAuth2 } = require("oauth");
const { createApplication } = require("../app");
const User = require("../models/User");
const EmailChallenge = require("../models/EmailChallenge");

const mongoUrl = process.env.MONGODB_TEST_URL;
const origin = "http://localhost:5173";
const callbackPath = "/api/auth/google/callback";

it("verifies email ownership and completes Google sign-in without taking over existing accounts", { skip: !mongoUrl, timeout: 30000 }, async (t) => {
  const url = new URL(mongoUrl);
  assert.equal(url.protocol, "mongodb:");
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Use a disposable loopback database");
  url.pathname = "/whiteboard_auth_test_" + randomUUID().replaceAll("-", "");

  const saved = { ...process.env };
  Object.assign(process.env, { RESEND_API_KEY: "email-test", AUTH_EMAIL_FROM: "whiteboard@example.test",
    GOOGLE_CLIENT_ID: "google-test", GOOGLE_CLIENT_SECRET: "google-test", JWT_SECRET: "test-only-state-signing-secret" });
  delete process.env.GOOGLE_CALLBACK_URL;
  let emailBody;
  let lastVerifier;
  let nextProfile = { sub: "google-new", name: "Google Tester", email: "google@example.test", email_verified: true };
  t.mock.method(global, "fetch", async (endpoint, options) => {
    assert.equal(endpoint, "https://api.resend.com/emails");
    emailBody = JSON.parse(options.body);
    return new Response(null, { status: 200 });
  });
  t.mock.method(OAuth2.prototype, "getOAuthAccessToken", (code, params, complete) => {
    assert.equal(code, "test-provider-code");
    assert.equal(params.redirect_uri, origin + callbackPath);
    lastVerifier = params.code_verifier;
    complete(null, "test-provider-token");
  });
  t.mock.method(OAuth2.prototype, "get", (_profileEndpoint, token, complete) => {
    assert.equal(token, "test-provider-token");
    complete(null, JSON.stringify(nextProfile));
  });

  await mongoose.connect(url.href, { serverSelectionTimeoutMS: 5000 });
  const { app, io } = createApplication({ clientUrl: origin });
  try {
    await Promise.all([User.init(), EmailChallenge.init()]);
    const http = request(app);
    const account = request.agent(app);
    await http.get("/api/auth/options").expect(200, { google: true, emailSignUp: "verify" });
    const registration = { name: "Mailbox Tester", email: "  OWNER@Example.test ", password: "test-suite-password" };
    await http.post("/api/auth/email/send-code").send({ email: "bad..mail@ex-ample.test" }).expect(400);
    await http.post("/api/auth/register").send({ ...registration, email: "x@example..test" }).expect(400);
    await http.post("/api/auth/register").send(registration).expect(400);
    const { body } = await http.post("/api/auth/email/send-code").send({ email: registration.email }).expect(202);
    const code = emailBody.text.match(/\b\d{8}\b/)[0];
    assert.deepEqual(emailBody.to, ["owner@example.test"]);
    assert.notEqual((await EmailChallenge.findById("owner@example.test")).codeHash, code);
    await http.post("/api/auth/email/send-code").send({ email: registration.email }).expect(429);
    await http.post("/api/auth/register").send({ ...registration, email: "someone@example.test", challengeId: body.challengeId, code }).expect(400);
    await account.post("/api/auth/register").send({ ...registration, challengeId: body.challengeId, code }).expect(201);
    await account.get("/api/auth/me").expect(200);
    assert.ok((await User.findOne({ email: "owner@example.test" })).emailVerifiedAt);
    await http.post("/api/auth/register").send({ ...registration, challengeId: body.challengeId, code }).expect(400);

    async function begin(agent, options = {}) {
      const response = await agent.get("/api/auth/google").query({ returnTo: "/board/share/test_link", ...options }).expect(302);
      const google = new URL(response.headers.location);
      assert.equal(google.origin, "https://accounts.google.com");
      assert.equal(google.searchParams.get("redirect_uri"), origin + callbackPath);
      assert.equal(google.searchParams.get("code_challenge_method"), "S256");
      return google.searchParams;
    }
    function complete(agent, params) {
      return agent.get(callbackPath).query({ code: "test-provider-code", state: params.get("state") });
    }

    const stranger = request.agent(app);
    const wrongState = await begin(stranger, { origin: "https://untrusted.example" });
    await stranger.get(callbackPath).query({ code: "test-provider-code", state: "mismatch" }).expect(302)
      .expect("Location", origin + "/auth/callback?error=auth_failed");
    await http.get(callbackPath).query({ code: "test-provider-code", state: wrongState.get("state") }).expect(302)
      .expect("Location", origin + "/auth/callback?error=auth_failed");
    assert.equal(lastVerifier, undefined);

    const goodState = await begin(stranger);
    await complete(stranger, goodState).expect(302).expect("Location", origin + "/board/share/test_link");
    assert.equal(createHash("sha256").update(lastVerifier).digest("base64url"), goodState.get("code_challenge"));
    const { body: session } = await stranger.get("/api/auth/me").expect(200);
    assert.equal(session.user.googleConnected, true);

    nextProfile = { ...nextProfile, sub: "google-owner", email: "owner@example.test" };
    const other = request.agent(app);
    const sameEmail = await begin(other);
    await complete(other, sameEmail).expect(302).expect("Location", /error=account_exists/);
    await other.get("/api/auth/me").expect(401);
    const unverified = await begin(other);
    nextProfile = { ...nextProfile, email_verified: false };
    await complete(other, unverified).expect(302).expect("Location", /error=email_unverified/);
    nextProfile = { ...nextProfile, email_verified: true };
    const linkState = await begin(account, { link: 1, returnTo: "/dashboard" });
    await complete(account, linkState).expect(302).expect("Location", origin + "/dashboard");
    const returning = request.agent(app);
    await complete(returning, await begin(returning)).expect(302);
    const { body: linked } = await returning.get("/api/auth/me").expect(200);
    assert.equal(linked.user.email, "owner@example.test");

    process.env.NODE_ENV = "development";
    process.env.GOOGLE_CALLBACK_URL = "http://localhost:5000" + callbackPath;
    const legacy = await http.get("/api/auth/google").expect(302);
    assert.equal(new URL(legacy.headers.location).searchParams.get("redirect_uri"), process.env.GOOGLE_CALLBACK_URL);
  } finally {
    await io.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    for (const key of ["RESEND_API_KEY", "AUTH_EMAIL_FROM", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "JWT_SECRET", "GOOGLE_CALLBACK_URL", "NODE_ENV"]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
