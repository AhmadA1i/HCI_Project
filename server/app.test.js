const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let baseUrl;
const testId = `${process.pid}-${Date.now()}`;
const testDatabasePath = path.join(os.tmpdir(), `unifind-test-${testId}.sqlite`);
const testUploadDirectory = path.join(os.tmpdir(), `unifind-uploads-${testId}`);
let server;

test.before(async () => {
  server = spawn(process.execPath, ["index.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: "0", UNIFIND_DB_PATH: testDatabasePath, UNIFIND_UPLOAD_DIR: testUploadDirectory },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let startupError = "";
  server.stderr.on("data", (chunk) => { startupError += chunk.toString(); });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Test API server did not start. ${startupError}`)), 10000);
    server.stdout.on("data", (chunk) => {
      const match = chunk.toString().match(/UniFind API listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    server.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Test API exited before startup (${code}). ${startupError}`));
    });
  });
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server && !server.killed) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
  for (const suffix of ["", "-shm", "-wal"]) {
    fs.rmSync(`${testDatabasePath}${suffix}`, { force: true });
  }
  fs.rmSync(testUploadDirectory, { recursive: true, force: true });
});

test("health endpoint responds", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("found items can be searched and filtered", async () => {
  const response = await fetch(`${baseUrl}/api/items?q=water&category=Other`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.ok(body.items.some((item) => item.itemName === "Blue water bottle"));
});

test("listing flags can be submitted and reviewed once", async () => {
  const { items } = await (await fetch(`${baseUrl}/api/items`)).json();
  const item = items[0];
  const input = {
    targetType: "listing",
    targetId: item.id,
    reason: "Suspicious or scam",
    details: "The listing asks people to share personal information.",
  };
  const submitted = await fetch(`${baseUrl}/api/safety-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const submittedBody = await submitted.json();
  assert.equal(submitted.status, 201);
  assert.equal(submittedBody.flag.targetType, "listing");
  assert.equal(submittedBody.flag.itemName, item.itemName);
  assert.equal(submittedBody.flag.status, "Open");

  const duplicate = await fetch(`${baseUrl}/api/safety-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.equal(duplicate.status, 409);

  const queue = await fetch(`${baseUrl}/api/moderation/flags?status=Open`, {
    headers: { "X-Demo-Profile": "admin" },
  });
  const queueBody = await queue.json();
  assert.equal(queue.status, 200);
  assert.ok(queueBody.flags.some((flag) => flag.id === submittedBody.flag.id));

  const decision = await fetch(`${baseUrl}/api/moderation/flags/${submittedBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Reviewed" }),
  });
  const decisionBody = await decision.json();
  assert.equal(decision.status, 200);
  assert.equal(decisionBody.flag.status, "Reviewed");

  const repeatedDecision = await fetch(`${baseUrl}/api/moderation/flags/${submittedBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Dismissed" }),
  });
  assert.equal(repeatedDecision.status, 409);
});

test("student and admin demo profiles have separate routes and admins can hide and restore listings", async () => {
  const created = await fetch(`${baseUrl}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "student" },
    body: JSON.stringify({
      type: "Found",
      itemName: "Admin moderation visibility test",
      category: "Other",
      description: "A temporary found listing for role and visibility tests.",
      location: "Test campus",
      date: new Date().toISOString().slice(0, 10),
    }),
  });
  const createdBody = await created.json();
  assert.equal(created.status, 201);

  const adminItems = await fetch(`${baseUrl}/api/items`, {
    headers: { "X-Demo-Profile": "admin" },
  });
  assert.equal(adminItems.status, 403);
  const adminReports = await fetch(`${baseUrl}/api/reports`, {
    headers: { "X-Demo-Profile": "admin" },
  });
  assert.equal(adminReports.status, 403);
  const studentQueue = await fetch(`${baseUrl}/api/moderation/flags`, {
    headers: { "X-Demo-Profile": "student" },
  });
  assert.equal(studentQueue.status, 403);
  const invalidProfile = await fetch(`${baseUrl}/api/items`, {
    headers: { "X-Demo-Profile": "visitor" },
  });
  assert.equal(invalidProfile.status, 400);

  const flagged = await fetch(`${baseUrl}/api/safety-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "student" },
    body: JSON.stringify({
      targetType: "listing",
      targetId: createdBody.report.id,
      reason: "Other",
      details: "Review this listing in the admin profile.",
    }),
  });
  const flaggedBody = await flagged.json();
  assert.equal(flagged.status, 201);

  const hidden = await fetch(`${baseUrl}/api/moderation/flags/${flaggedBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Hide" }),
  });
  const hiddenBody = await hidden.json();
  assert.equal(hidden.status, 200);
  assert.equal(hiddenBody.flag.status, "Reviewed");
  assert.ok(hiddenBody.flag.hiddenAt);

  const publicSearch = await fetch(`${baseUrl}/api/items?q=Admin%20moderation%20visibility%20test`);
  const searchBody = await publicSearch.json();
  assert.equal(searchBody.items.some((item) => item.id === createdBody.report.id), false);
  const publicDetail = await fetch(`${baseUrl}/api/items/${createdBody.report.id}`);
  assert.equal(publicDetail.status, 404);
  const studentReports = await fetch(`${baseUrl}/api/reports`);
  const studentReportsBody = await studentReports.json();
  const retainedReport = studentReportsBody.reports.find((report) => report.id === createdBody.report.id);
  assert.ok(retainedReport.hiddenAt);

  const restored = await fetch(`${baseUrl}/api/moderation/flags/${flaggedBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Restore" }),
  });
  const restoredBody = await restored.json();
  assert.equal(restored.status, 200);
  assert.equal(restoredBody.flag.hiddenAt, null);
  const visibleDetail = await fetch(`${baseUrl}/api/items/${createdBody.report.id}`);
  assert.equal(visibleDetail.status, 200);
});

test("report creation validates required fields and persists a valid report", async () => {
  const invalid = await fetch(`${baseUrl}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "Found" }),
  });
  assert.equal(invalid.status, 400);

  const reportInput = {
    type: "Lost",
    itemName: "Green notebook test",
    category: "Other",
    description: "A test notebook.",
    location: "Test building",
    date: new Date().toISOString().slice(0, 10),
    email: "api-test@unifind.test",
  };
  const created = await fetch(`${baseUrl}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(reportInput),
  });
  const body = await created.json();
  assert.equal(created.status, 201);
  assert.equal(body.report.itemName, reportInput.itemName);

  const list = await fetch(`${baseUrl}/api/reports`);
  const listBody = await list.json();
  assert.ok(listBody.reports.some((report) => report.id === body.report.id));
  assert.equal("ownerEmail" in listBody.reports[0], false);
});

test("reports accept valid photos and reject a mismatched image signature", async () => {
  const form = new FormData();
  form.set("type", "Found");
  form.set("itemName", "Photo upload test");
  form.set("category", "Other");
  form.set("description", "A test report with a photo.");
  form.set("location", "Test building");
  form.set("date", new Date().toISOString().slice(0, 10));
  form.append(
    "photo",
    new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rXcAAAAASUVORK5CYII=", "base64")], { type: "image/png" }),
    "item.png",
  );
  const created = await fetch(`${baseUrl}/api/reports`, { method: "POST", body: form });
  const body = await created.json();
  assert.equal(created.status, 201);
  assert.match(body.report.photoUrl, /^\/api\/uploads\/[a-f0-9-]+\.png$/);

  const image = await fetch(`${baseUrl}${body.report.photoUrl}`);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-type"), /^image\/png/);

  const flagResponse = await fetch(`${baseUrl}/api/safety-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "student" },
    body: JSON.stringify({
      targetType: "listing",
      targetId: body.report.id,
      reason: "Other",
    }),
  });
  const flagBody = await flagResponse.json();
  assert.equal(flagResponse.status, 201);
  const hideResponse = await fetch(`${baseUrl}/api/moderation/flags/${flagBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Hide" }),
  });
  assert.equal(hideResponse.status, 200);
  const hiddenImage = await fetch(`${baseUrl}${body.report.photoUrl}`);
  assert.equal(hiddenImage.status, 404);
  const restoreResponse = await fetch(`${baseUrl}/api/moderation/flags/${flagBody.flag.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Demo-Profile": "admin" },
    body: JSON.stringify({ decision: "Restore" }),
  });
  assert.equal(restoreResponse.status, 200);
  const restoredImage = await fetch(`${baseUrl}${body.report.photoUrl}`);
  assert.equal(restoredImage.status, 200);

  const invalidForm = new FormData();
  for (const [key, value] of Object.entries({
    type: "Found",
    itemName: "Invalid photo test",
    category: "Other",
    description: "An invalid image.",
    location: "Test building",
    date: new Date().toISOString().slice(0, 10),
  })) invalidForm.set(key, value);
  invalidForm.append("photo", new Blob(["not an image"], { type: "image/png" }), "fake.png");
  const invalid = await fetch(`${baseUrl}/api/reports`, { method: "POST", body: invalidForm });
  assert.equal(invalid.status, 400);
});

test("report owner cannot be selected by the request", async () => {
  const reportInput = {
    type: "Lost",
    itemName: "Owner isolation test",
    category: "Other",
    description: "A test report.",
    location: "Test building",
    date: new Date().toISOString().slice(0, 10),
    email: "someone-else@example.com",
  };
  const created = await fetch(`${baseUrl}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(reportInput),
  });
  assert.equal(created.status, 201);
  const list = await fetch(`${baseUrl}/api/reports`);
  const body = await list.json();
  assert.ok(body.reports.some((report) => report.itemName === reportInput.itemName));
});

test("invalid calendar dates are rejected", async () => {
  const response = await fetch(`${baseUrl}/api/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "Lost",
      itemName: "Date validation test",
      category: "Other",
      description: "A test report.",
      location: "Test building",
      date: "2026-02-31",
    }),
  });
  assert.equal(response.status, 400);
});

test("claims require three answers and a finder can decide each claim once", async () => {
  const itemsResponse = await fetch(`${baseUrl}/api/items`);
  const { items } = await itemsResponse.json();
  const item = items[0];

  const missingAnswers = await fetch(`${baseUrl}/api/items/${item.id}/claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ brand: "Blue" }),
  });
  assert.equal(missingAnswers.status, 400);

  const submitted = await fetch(`${baseUrl}/api/items/${item.id}/claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      brand: "Blue",
      contents: "A notebook and pen",
      identifiable: "A star sticker on the back",
      claimantEmail: "someone-else@example.com",
    }),
  });
  const submittedBody = await submitted.json();
  assert.equal(submitted.status, 201);
  assert.equal(submittedBody.claim.status, "Pending");
  assert.equal("claimantEmail" in submittedBody.claim, false);

  const finderNotifications = await fetch(`${baseUrl}/api/notifications?role=finder`);
  const finderNotificationBody = await finderNotifications.json();
  assert.equal(finderNotifications.status, 200);
  assert.ok(finderNotificationBody.notifications.some((notification) => notification.kind === "claim" && notification.claimId === submittedBody.claim.id && !notification.isRead));

  const unavailableChat = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/messages`);
  assert.equal(unavailableChat.status, 409);

  const review = await fetch(`${baseUrl}/api/reports/${item.id}/claims`);
  const reviewBody = await review.json();
  assert.equal(review.status, 200, JSON.stringify(reviewBody));
  assert.ok(reviewBody.claims.some((claim) => claim.id === submittedBody.claim.id));
  assert.equal(reviewBody.claims[0].identifyingAnswer, "A star sticker on the back");

  const secondClaimResponse = await fetch(`${baseUrl}/api/items/${item.id}/claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      brand: "Different answer",
      contents: "A book",
      identifiable: "A scratch on the side",
    }),
  });
  const secondClaimBody = await secondClaimResponse.json();
  assert.equal(secondClaimResponse.status, 201);

  const decision = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision: "Verified" }),
  });
  const decisionBody = await decision.json();
  assert.equal(decision.status, 200);
  assert.equal(decisionBody.claim.status, "Verified");

  const claimantNotifications = await fetch(`${baseUrl}/api/notifications?role=claimant`);
  const claimantNotificationBody = await claimantNotifications.json();
  const verifiedNotification = claimantNotificationBody.notifications.find((notification) => notification.claimId === submittedBody.claim.id);
  assert.equal(verifiedNotification.kind, "decision");
  assert.equal(verifiedNotification.claimStatus, "Verified");

  const updatedItemResponse = await fetch(`${baseUrl}/api/items/${item.id}`);
  const updatedItem = await updatedItemResponse.json();
  assert.equal(updatedItem.item.status, "Verified");
  const openItemsResponse = await fetch(`${baseUrl}/api/items`);
  const openItems = await openItemsResponse.json();
  assert.equal(openItems.items.some((entry) => entry.id === item.id), false);

  const chatResponse = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ senderRole: "claimant", content: "Thank you, where can I collect it?" }),
  });
  const chatBody = await chatResponse.json();
  assert.equal(chatResponse.status, 201);
  assert.equal(chatBody.message.senderRole, "claimant");

  const messageFlagResponse = await fetch(`${baseUrl}/api/safety-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetType: "message",
      targetId: chatBody.message.id,
      reason: "Inappropriate content",
      details: "Please review this message.",
    }),
  });
  const messageFlagBody = await messageFlagResponse.json();
  assert.equal(messageFlagResponse.status, 201);
  assert.equal(messageFlagBody.flag.targetType, "message");
  assert.equal(messageFlagBody.flag.messageContent, "Thank you, where can I collect it?");

  const messageNotifications = await fetch(`${baseUrl}/api/notifications?role=finder`);
  const messageNotificationBody = await messageNotifications.json();
  const messageNotification = messageNotificationBody.notifications.find((notification) => notification.kind === "message" && notification.claimId === submittedBody.claim.id);
  assert.ok(messageNotification);

  const markRead = await fetch(`${baseUrl}/api/notifications/${messageNotification.id}/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "finder" }),
  });
  assert.equal(markRead.status, 200);
  const refreshedNotifications = await fetch(`${baseUrl}/api/notifications?role=finder`);
  const refreshedBody = await refreshedNotifications.json();
  assert.equal(refreshedBody.notifications.find((notification) => notification.id === messageNotification.id).isRead, true);

  const messagesResponse = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/messages`);
  const messagesBody = await messagesResponse.json();
  assert.equal(messagesResponse.status, 200);
  assert.equal(messagesBody.messages.length, 1);
  assert.equal(messagesBody.messages[0].content, "Thank you, where can I collect it?");

  const invalidMessage = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ senderRole: "admin", content: "A message" }),
  });
  assert.equal(invalidMessage.status, 400);

  const allClaimsResponse = await fetch(`${baseUrl}/api/reports/${item.id}/claims`);
  const allClaimsBody = await allClaimsResponse.json();
  const rejectedOtherClaim = allClaimsBody.claims.find((claim) => claim.id === secondClaimBody.claim.id);
  assert.equal(rejectedOtherClaim.status, "Rejected");

  const repeatedDecision = await fetch(`${baseUrl}/api/claims/${submittedBody.claim.id}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision: "Rejected" }),
  });
  assert.equal(repeatedDecision.status, 409);

});
