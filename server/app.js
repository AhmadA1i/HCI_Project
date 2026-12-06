const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { randomUUID } = require("node:crypto");
const database = require("./db");
const storage = require("./storage");

const app = express();
const categories = new Set(["Phone", "ID", "Keys", "Wallet", "Bag", "Other"]);
const notificationRoles = new Set(["claimant", "finder"]);
const demoProfiles = new Set(["student", "admin"]);
const allowedImages = new Map([
  ["image/jpeg", { extension: "jpg", signature: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff }],
  ["image/png", { extension: "png", signature: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) }],
  ["image/webp", { extension: "webp", signature: (buffer) => buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" }],
]);
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_request, file, callback) {
    if (!allowedImages.has(file.mimetype)) {
      const error = new Error("Choose a JPEG, PNG, or WebP image.");
      error.status = 400;
      callback(error);
      return;
    }
    callback(null, true);
  },
});
const demoOwnerEmail = "student@unifind.test";
const reportFields = `
  id, type, item_name AS "itemName", category, description, location,
  report_date AS date, status, hidden_at AS "hiddenAt", photo_path AS "photoPath",
  created_at AS "createdAt"
`;
const claimFields = `
  c.id, c.report_id AS "reportId", c.brand_answer AS "brandAnswer",
  c.contents_answer AS "contentsAnswer", c.identifying_answer AS "identifyingAnswer",
  c.status, c.created_at AS "createdAt", c.reviewed_at AS "reviewedAt",
  r.item_name AS "itemName", r.category, r.location
`;
const messageFields = `
  id, claim_id AS "claimId", sender_role AS "senderRole",
  content, created_at AS "createdAt"
`;
const notificationFields = `
  n.id, n.recipient_role AS "recipientRole", n.kind, n.title, n.body,
  n.report_id AS "reportId", n.claim_id AS "claimId",
  c.status AS "claimStatus", r.item_name AS "itemName", r.category, r.location,
  n.read_at AS "readAt", n.created_at AS "createdAt"
`;
const flagFields = `
  f.id, f.target_type AS "targetType", f.reason, f.details, f.status,
  f.created_at AS "createdAt", f.reviewed_at AS "reviewedAt",
  r.id AS "reportId", r.item_name AS "itemName", r.category, r.location,
  r.hidden_at AS "hiddenAt",
  cm.id AS "messageId", cm.sender_role AS "senderRole", cm.content AS "messageContent"
`;
const flagReasons = new Set(["Personal information", "Suspicious or scam", "Inappropriate content", "Other"]);
const allowedOrigins = (process.env.CLIENT_ORIGINS || "http://127.0.0.1:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function requireDemoProfile(profile) {
  return (request, response, next) => {
    if (request.demoProfile !== profile) {
      return response.status(403).json({ error: `Switch to the ${profile} demo profile to access this feature.` });
    }
    return next();
  };
}

async function addPhotoUrl(report) {
  if (!report) return report;
  const { photoPath, ...publicReport } = report;
  return { ...publicReport, photoUrl: photoPath ? `/api/uploads/${encodeURIComponent(photoPath)}` : null };
}

async function addPhotoUrls(reports) {
  return Promise.all(reports.map(addPhotoUrl));
}

async function insertNotification(transactionQuery, recipientRole, kind, title, body, reportId, claimId) {
  await transactionQuery(`
    INSERT INTO notifications (recipient_role, kind, title, body, report_id, claim_id)
    VALUES ($1, $2, $3, $4, $5, $6)
  `, [recipientRole, kind, title, body, reportId, claimId]);
}

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", (request, response, next) => {
  const requestedProfile = request.get("x-demo-profile");
  if (requestedProfile && !demoProfiles.has(requestedProfile)) {
    return response.status(400).json({ error: "Choose a valid demo profile." });
  }
  request.demoProfile = requestedProfile || "student";
  return next();
});

app.get("/api/health", asyncRoute(async (_request, response) => {
  await database.query("SELECT 1");
  response.json({ status: "ok" });
}));

app.get("/api/uploads/:filename", asyncRoute(async (request, response) => {
  const filename = request.params.filename;
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
    return response.status(404).json({ error: "Photo not found." });
  }
  const result = await database.query(`
    SELECT hidden_at AS "hiddenAt" FROM reports WHERE photo_path = $1
  `, [filename]);
  const report = result.rows[0];
  if (!report || report.hiddenAt) return response.status(404).json({ error: "Photo not found." });
  const photo = await storage.downloadPhoto(filename);
  if (!photo) return response.status(404).json({ error: "Photo not found." });
  response.set("Cache-Control", "private, no-store");
  response.type(photo.contentType);
  return response.send(photo.buffer);
}));

app.get("/api/items", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const search = typeof request.query.q === "string" ? request.query.q.trim().slice(0, 100) : "";
  const category = typeof request.query.category === "string" ? request.query.category : "";
  if (category && !categories.has(category)) {
    return response.status(400).json({ error: "Choose a valid item category." });
  }

  const conditions = ["type = 'Found'", "status = 'Open'", "hidden_at IS NULL"];
  const values = [];
  if (search) {
    values.push(`%${search}%`);
    const placeholder = `$${values.length}`;
    conditions.push(`(item_name ILIKE ${placeholder} OR description ILIKE ${placeholder} OR location ILIKE ${placeholder})`);
  }
  if (category) {
    values.push(category);
    conditions.push(`category = $${values.length}`);
  }
  const result = await database.query(`
    SELECT ${reportFields} FROM reports
    WHERE ${conditions.join(" AND ")}
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  `, values);
  return response.json({ items: await addPhotoUrls(result.rows) });
}));

app.get("/api/items/:id", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return response.status(400).json({ error: "Item ID must be a positive number." });
  }
  const result = await database.query(`
    SELECT ${reportFields} FROM reports
    WHERE id = $1 AND type = 'Found' AND hidden_at IS NULL
  `, [id]);
  if (!result.rows[0]) return response.status(404).json({ error: "That item could not be found." });
  return response.json({ item: await addPhotoUrl(result.rows[0]) });
}));

app.get("/api/reports", requireDemoProfile("student"), asyncRoute(async (_request, response) => {
  const result = await database.query(`
    SELECT ${reportFields} FROM reports
    WHERE owner_email = $1
    ORDER BY created_at DESC, id DESC
  `, [demoOwnerEmail]);
  return response.json({ reports: await addPhotoUrls(result.rows) });
}));

app.post("/api/reports", requireDemoProfile("student"), imageUpload.single("photo"), asyncRoute(async (request, response) => {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ error: "Provide report details." });
  }
  const type = typeof body.type === "string" ? body.type : "";
  const itemName = typeof body.itemName === "string" ? body.itemName.trim() : "";
  const category = typeof body.category === "string" ? body.category : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const location = typeof body.location === "string" ? body.location.trim() : "";
  const date = typeof body.date === "string" ? body.date : "";
  const today = new Date().toISOString().slice(0, 10);

  if (!["Lost", "Found"].includes(type)) return response.status(400).json({ error: "Report type must be Lost or Found." });
  if (!itemName || itemName.length > 100) return response.status(400).json({ error: "Enter an item name (up to 100 characters)." });
  if (!categories.has(category)) return response.status(400).json({ error: "Choose a valid item category." });
  if (!description || description.length > 1000) return response.status(400).json({ error: "Add a description (up to 1,000 characters)." });
  if (!location || location.length > 200) return response.status(400).json({ error: "Enter a location (up to 200 characters)." });
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || date > today) {
    return response.status(400).json({ error: "Choose a valid date that is not in the future." });
  }

  let photoFilename = null;
  let photoContentType = null;
  if (request.file) {
    const imageType = allowedImages.get(request.file.mimetype);
    if (!imageType.signature(request.file.buffer)) {
      return response.status(400).json({ error: "The uploaded file is not a valid JPEG, PNG, or WebP image." });
    }
    photoFilename = `${randomUUID()}.${imageType.extension}`;
    photoContentType = request.file.mimetype;
    await storage.uploadPhoto(photoFilename, request.file.buffer, photoContentType);
  }

  try {
    const result = await database.query(`
      INSERT INTO reports (type, item_name, category, description, location, report_date, owner_email, photo_path)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING ${reportFields}
    `, [type, itemName, category, description, location, date, demoOwnerEmail, photoFilename]);
    return response.status(201).json({ report: await addPhotoUrl(result.rows[0]) });
  } catch (error) {
    if (photoFilename) {
      try {
        await storage.deletePhoto(photoFilename);
      } catch (cleanupError) {
        console.error("Could not remove uploaded photo after report creation failed.", cleanupError);
      }
    }
    throw error;
  }
}));

app.post("/api/items/:id/claims", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const reportId = Number(request.params.id);
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    return response.status(400).json({ error: "Item ID must be a positive number." });
  }
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ error: "Provide answers to all three questions." });
  }
  const answers = {
    brand: typeof body.brand === "string" ? body.brand.trim() : "",
    contents: typeof body.contents === "string" ? body.contents.trim() : "",
    identifiable: typeof body.identifiable === "string" ? body.identifiable.trim() : "",
  };
  if (!answers.brand || !answers.contents || !answers.identifiable) {
    return response.status(400).json({ error: "Answer all three verification questions." });
  }
  if (answers.brand.length > 200 || answers.contents.length > 1000 || answers.identifiable.length > 500) {
    return response.status(400).json({ error: "Keep each answer within the indicated length." });
  }
  const itemResult = await database.query(`
    SELECT id, item_name AS "itemName", category, location
    FROM reports WHERE id = $1 AND type = 'Found' AND status = 'Open' AND hidden_at IS NULL
  `, [reportId]);
  const item = itemResult.rows[0];
  if (!item) return response.status(404).json({ error: "This found item is no longer available to claim." });

  const claimId = await database.transaction(async (query) => {
    const result = await query(`
      INSERT INTO claims (report_id, claimant_email, brand_answer, contents_answer, identifying_answer)
      VALUES ($1, $2, $3, $4, $5) RETURNING id
    `, [reportId, demoOwnerEmail, answers.brand, answers.contents, answers.identifiable]);
    const id = result.rows[0].id;
    await insertNotification(query, "finder", "claim", "New claim received", `A student submitted a claim for ${item.itemName}.`, reportId, id);
    return id;
  });
  const claimResult = await database.query(`
    SELECT ${claimFields} FROM claims c JOIN reports r ON r.id = c.report_id WHERE c.id = $1
  `, [claimId]);
  return response.status(201).json({ claim: claimResult.rows[0] });
}));

app.get("/api/reports/:id/claims", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const reportId = Number(request.params.id);
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    return response.status(400).json({ error: "Report ID must be a positive number." });
  }
  const report = await database.query(`
    SELECT id FROM reports WHERE id = $1 AND type = 'Found' AND owner_email = $2
  `, [reportId, demoOwnerEmail]);
  if (!report.rows[0]) return response.status(404).json({ error: "That found report could not be found." });
  const claims = await database.query(`
    SELECT ${claimFields} FROM claims c
    JOIN reports r ON r.id = c.report_id
    WHERE c.report_id = $1
    ORDER BY c.created_at DESC, c.id DESC
  `, [reportId]);
  return response.json({ claims: claims.rows });
}));

app.post("/api/claims/:id/decision", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const claimId = Number(request.params.id);
  if (!Number.isSafeInteger(claimId) || claimId < 1) {
    return response.status(400).json({ error: "Claim ID must be a positive number." });
  }
  const decision = request.body?.decision;
  if (!["Verified", "Rejected"].includes(decision)) {
    return response.status(400).json({ error: "Choose Verified or Rejected." });
  }
  const claimResult = await database.query(`
    SELECT c.id, c.report_id AS "reportId", c.status FROM claims c
    JOIN reports r ON r.id = c.report_id
    WHERE c.id = $1 AND r.owner_email = $2
  `, [claimId, demoOwnerEmail]);
  const claim = claimResult.rows[0];
  if (!claim) return response.status(404).json({ error: "That claim could not be found." });
  if (claim.status !== "Pending") return response.status(409).json({ error: "This claim has already been reviewed." });

  await database.transaction(async (query) => {
    const affectedResult = decision === "Verified"
      ? await query(`
        SELECT c.id, c.report_id AS "reportId", r.item_name AS "itemName"
        FROM claims c JOIN reports r ON r.id = c.report_id
        WHERE c.report_id = $1 AND c.status = 'Pending'
      `, [claim.reportId])
      : await query(`
        SELECT c.id, c.report_id AS "reportId", r.item_name AS "itemName"
        FROM claims c JOIN reports r ON r.id = c.report_id WHERE c.id = $1
      `, [claimId]);
    await query(`
      UPDATE claims SET status = $1, reviewed_at = NOW()
      WHERE id = $2 AND status = 'Pending'
    `, [decision, claimId]);
    if (decision === "Verified") {
      await query("UPDATE reports SET status = 'Verified' WHERE id = $1", [claim.reportId]);
      await query(`
        UPDATE claims SET status = 'Rejected', reviewed_at = NOW()
        WHERE report_id = $1 AND id <> $2 AND status = 'Pending'
      `, [claim.reportId, claimId]);
    }
    for (const affectedClaim of affectedResult.rows) {
      const claimDecision = affectedClaim.id === claimId ? decision : "Rejected";
      await insertNotification(
        query,
        "claimant",
        "decision",
        claimDecision === "Verified" ? "Claim verified" : "Claim not verified",
        claimDecision === "Verified"
          ? `Your claim for ${affectedClaim.itemName} was verified.`
          : `Your claim for ${affectedClaim.itemName} was not verified.`,
        affectedClaim.reportId,
        affectedClaim.id,
      );
    }
  });
  const updatedClaim = await database.query(`
    SELECT ${claimFields} FROM claims c JOIN reports r ON r.id = c.report_id WHERE c.id = $1
  `, [claimId]);
  return response.json({ claim: updatedClaim.rows[0] });
}));

app.get("/api/claims/:id/messages", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const claimId = Number(request.params.id);
  if (!Number.isSafeInteger(claimId) || claimId < 1) {
    return response.status(400).json({ error: "Claim ID must be a positive number." });
  }
  const claimResult = await database.query("SELECT id, status FROM claims WHERE id = $1", [claimId]);
  const claim = claimResult.rows[0];
  if (!claim) return response.status(404).json({ error: "That claim could not be found." });
  if (claim.status !== "Verified") {
    return response.status(409).json({ error: "Private chat opens only after a claim is verified." });
  }
  const messages = await database.query(`
    SELECT ${messageFields} FROM chat_messages
    WHERE claim_id = $1
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  `, [claimId]);
  return response.json({ messages: messages.rows.reverse() });
}));

app.post("/api/claims/:id/messages", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const claimId = Number(request.params.id);
  if (!Number.isSafeInteger(claimId) || claimId < 1) {
    return response.status(400).json({ error: "Claim ID must be a positive number." });
  }
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ error: "Write a message before sending." });
  }
  const senderRole = body.senderRole;
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!["claimant", "finder"].includes(senderRole)) {
    return response.status(400).json({ error: "Choose a valid demo participant." });
  }
  if (!content || content.length > 1000) {
    return response.status(400).json({ error: "Messages must be between 1 and 1,000 characters." });
  }
  const claimResult = await database.query("SELECT id, status FROM claims WHERE id = $1", [claimId]);
  const claim = claimResult.rows[0];
  if (!claim) return response.status(404).json({ error: "That claim could not be found." });
  if (claim.status !== "Verified") {
    return response.status(409).json({ error: "Private chat opens only after a claim is verified." });
  }
  const contextResult = await database.query(`
    SELECT c.report_id AS "reportId", r.item_name AS "itemName"
    FROM claims c JOIN reports r ON r.id = c.report_id WHERE c.id = $1
  `, [claimId]);
  const context = contextResult.rows[0];
  const messageId = await database.transaction(async (query) => {
    const result = await query(`
      INSERT INTO chat_messages (claim_id, sender_role, content) VALUES ($1, $2, $3)
      RETURNING id
    `, [claimId, senderRole, content]);
    await insertNotification(
      query,
      senderRole === "claimant" ? "finder" : "claimant",
      "message",
      "New private message",
      `There is a new message about ${context.itemName}.`,
      context.reportId,
      claimId,
    );
    return result.rows[0].id;
  });
  const message = await database.query(`SELECT ${messageFields} FROM chat_messages WHERE id = $1`, [messageId]);
  return response.status(201).json({ message: message.rows[0] });
}));

app.get("/api/notifications", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const role = typeof request.query.role === "string" ? request.query.role : "";
  if (!notificationRoles.has(role)) {
    return response.status(400).json({ error: "Choose a valid demo notification profile." });
  }
  const result = await database.query(`
    SELECT ${notificationFields} FROM notifications n
    JOIN claims c ON c.id = n.claim_id
    JOIN reports r ON r.id = n.report_id
    WHERE n.recipient_role = $1
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 100
  `, [role]);
  const notifications = result.rows.map((notification) => ({
    ...notification,
    isRead: notification.readAt !== null,
  }));
  return response.json({ notifications });
}));

app.post("/api/notifications/:id/read", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const notificationId = Number(request.params.id);
  if (!Number.isSafeInteger(notificationId) || notificationId < 1) {
    return response.status(400).json({ error: "Notification ID must be a positive number." });
  }
  const role = request.body?.role;
  if (!notificationRoles.has(role)) {
    return response.status(400).json({ error: "Choose a valid demo notification profile." });
  }
  const result = await database.query(`
    UPDATE notifications SET read_at = COALESCE(read_at, NOW())
    WHERE id = $1 AND recipient_role = $2
  `, [notificationId, role]);
  if (result.rowCount === 0) {
    return response.status(404).json({ error: "That notification could not be found." });
  }
  return response.json({ success: true });
}));

app.post("/api/safety-reports", requireDemoProfile("student"), asyncRoute(async (request, response) => {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ error: "Provide the content to flag and a reason." });
  }
  const targetType = body.targetType;
  const targetId = Number(body.targetId);
  const reason = typeof body.reason === "string" ? body.reason : "";
  const details = typeof body.details === "string" ? body.details.trim() : "";
  if (!["listing", "message"].includes(targetType) || !Number.isSafeInteger(targetId) || targetId < 1) {
    return response.status(400).json({ error: "Choose a valid listing or message to flag." });
  }
  if (!flagReasons.has(reason)) {
    return response.status(400).json({ error: "Choose a valid reason for this flag." });
  }
  if (details.length > 500) {
    return response.status(400).json({ error: "Keep additional details within 500 characters." });
  }

  let reportId;
  let messageId = null;
  if (targetType === "listing") {
    const report = await database.query("SELECT id FROM reports WHERE id = $1 AND type = 'Found'", [targetId]);
    if (!report.rows[0]) return response.status(404).json({ error: "That listing could not be found." });
    reportId = report.rows[0].id;
  } else {
    const message = await database.query(`
      SELECT m.id, c.report_id AS "reportId" FROM chat_messages m
      JOIN claims c ON c.id = m.claim_id WHERE m.id = $1
    `, [targetId]);
    if (!message.rows[0]) return response.status(404).json({ error: "That message could not be found." });
    reportId = message.rows[0].reportId;
    messageId = message.rows[0].id;
  }
  const existing = targetType === "listing"
    ? await database.query("SELECT id FROM content_flags WHERE target_type = 'listing' AND report_id = $1", [reportId])
    : await database.query("SELECT id FROM content_flags WHERE target_type = 'message' AND message_id = $1", [messageId]);
  if (existing.rows[0]) return response.status(409).json({ error: "This content has already been flagged in the demo." });

  const inserted = await database.query(`
    INSERT INTO content_flags (target_type, report_id, message_id, reason, details)
    VALUES ($1, $2, $3, $4, $5) RETURNING id
  `, [targetType, reportId, messageId, reason, details]);
  const result = await database.query(`
    SELECT ${flagFields} FROM content_flags f
    JOIN reports r ON r.id = f.report_id
    LEFT JOIN chat_messages cm ON cm.id = f.message_id
    WHERE f.id = $1
  `, [inserted.rows[0].id]);
  return response.status(201).json({ flag: result.rows[0] });
}));

app.get("/api/moderation/flags", requireDemoProfile("admin"), asyncRoute(async (request, response) => {
  const status = typeof request.query.status === "string" ? request.query.status : "";
  if (status && !["Open", "Reviewed", "Dismissed"].includes(status)) {
    return response.status(400).json({ error: "Choose a valid moderation status." });
  }
  const result = await database.query(`
    SELECT ${flagFields} FROM content_flags f
    JOIN reports r ON r.id = f.report_id
    LEFT JOIN chat_messages cm ON cm.id = f.message_id
    ${status ? "WHERE f.status = $1" : ""}
    ORDER BY CASE f.status WHEN 'Open' THEN 0 ELSE 1 END, f.created_at DESC, f.id DESC
    LIMIT 100
  `, status ? [status] : []);
  return response.json({ flags: result.rows });
}));

app.post("/api/moderation/flags/:id/decision", requireDemoProfile("admin"), asyncRoute(async (request, response) => {
  const flagId = Number(request.params.id);
  if (!Number.isSafeInteger(flagId) || flagId < 1) {
    return response.status(400).json({ error: "Flag ID must be a positive number." });
  }
  const decision = request.body?.decision;
  if (!["Reviewed", "Dismissed", "Hide", "Restore"].includes(decision)) {
    return response.status(400).json({ error: "Choose Reviewed, Dismissed, Hide, or Restore." });
  }
  const flagResult = await database.query(`
    SELECT f.id, f.status, f.target_type AS "targetType", f.report_id AS "reportId",
      r.hidden_at AS "hiddenAt"
    FROM content_flags f JOIN reports r ON r.id = f.report_id
    WHERE f.id = $1
  `, [flagId]);
  const flag = flagResult.rows[0];
  if (!flag) return response.status(404).json({ error: "That safety flag could not be found." });
  if (decision === "Restore") {
    if (flag.targetType !== "listing" || flag.status !== "Reviewed" || !flag.hiddenAt) {
      return response.status(409).json({ error: "This listing is not currently hidden by this review." });
    }
    await database.query("UPDATE reports SET hidden_at = NULL WHERE id = $1", [flag.reportId]);
  } else {
    if (decision === "Hide" && flag.targetType !== "listing") {
      return response.status(400).json({ error: "Only a flagged listing can be hidden." });
    }
    if (flag.status !== "Open") {
      return response.status(409).json({ error: "This safety flag has already been reviewed." });
    }
    await database.transaction(async (query) => {
      if (decision === "Hide") {
        await query("UPDATE reports SET hidden_at = NOW() WHERE id = $1", [flag.reportId]);
      }
      const status = decision === "Dismissed" ? "Dismissed" : "Reviewed";
      await query(`
        UPDATE content_flags SET status = $1, reviewed_at = NOW()
        WHERE id = $2 AND status = 'Open'
      `, [status, flagId]);
    });
  }
  const updatedFlag = await database.query(`
    SELECT ${flagFields} FROM content_flags f
    JOIN reports r ON r.id = f.report_id
    LEFT JOIN chat_messages cm ON cm.id = f.message_id
    WHERE f.id = $1
  `, [flagId]);
  return response.json({ flag: updatedFlag.rows[0] });
}));

app.use((error, _request, response, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    return response.status(413).json({ error: "Choose an image smaller than 5 MB." });
  }
  if (error.status === 400) {
    return response.status(400).json({ error: error.message });
  }
  if (error instanceof SyntaxError && "body" in error) {
    return response.status(400).json({ error: "Request body must be valid JSON." });
  }
  return response.status(500).json({ error: "Something went wrong on our side. Please try again in a minute." });
});

module.exports = app;
