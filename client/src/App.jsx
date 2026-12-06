import { useEffect, useMemo, useState } from "react";

const categories = ["Phone", "ID", "Keys", "Wallet", "Bag", "Other"];
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

function apiAsset(path) {
  return apiBaseUrl ? `${apiBaseUrl}${path}` : path;
}

async function request(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    "X-Demo-Profile": localStorage.getItem("unifind-demo-profile") || "student",
    ...options.headers,
  };
  if (options.body instanceof FormData) delete headers["Content-Type"];
  const response = await fetch(`${apiBaseUrl}/api${path}`, {
    ...options,
    headers,
  });
  const contentType = response.headers.get("content-type") || "";
  let body = null;
  if (contentType.includes("application/json")) {
    try {
      body = await response.json();
    } catch {
      throw new Error("The server returned an invalid response. Please try again.");
    }
  }
  if (!response.ok) throw new Error(body?.error || "The server returned an unexpected response. Check that the API is running, then try again.");
  if (!body) throw new Error("The server returned an unexpected response. Please try again.");
  return body;
}

function App() {
  const [demoProfile, setDemoProfile] = useState(() => localStorage.getItem("unifind-demo-profile") === "admin" ? "admin" : "student");
  const [page, setPage] = useState(() => localStorage.getItem("unifind-demo-profile") === "admin" ? "safety-review" : "home");
  const [items, setItems] = useState([]);
  const [reports, setReports] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [reportType, setReportType] = useState("Found");
  const [activeReportTab, setActiveReportTab] = useState("Found");
  const [form, setForm] = useState(emptyForm());
  const [claimAnswers, setClaimAnswers] = useState(emptyClaim());
  const [activeClaim, setActiveClaim] = useState(null);
  const [reviewClaims, setReviewClaims] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoadState, setChatLoadState] = useState("loading");
  const [chatDraft, setChatDraft] = useState("");
  const [chatRole, setChatRole] = useState("claimant");
  const [reviewLoadState, setReviewLoadState] = useState("loading");
  const [photoPreview, setPhotoPreview] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [notificationRole, setNotificationRole] = useState("claimant");
  const [safetyTarget, setSafetyTarget] = useState(null);
  const [safetyReason, setSafetyReason] = useState("Personal information");
  const [safetyDetails, setSafetyDetails] = useState("");
  const [safetyFlags, setSafetyFlags] = useState([]);
  const [itemsLoadState, setItemsLoadState] = useState("loading");
  const [reportsLoadState, setReportsLoadState] = useState("loading");
  const [notificationsLoadState, setNotificationsLoadState] = useState("loading");
  const [moderationLoadState, setModerationLoadState] = useState("loading");
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function emptyForm() {
    return { itemName: "", category: "", description: "", location: "", date: new Date().toISOString().slice(0, 10), photo: null };
  }

  function emptyClaim() {
    return { brand: "", contents: "", identifiable: "" };
  }

  async function loadItems(search = query, selectedCategory = category) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (selectedCategory) params.set("category", selectedCategory);
    setItemsLoadState("loading");
    try {
      setItems((await request(`/items?${params}`)).items);
      setItemsLoadState("ready");
    } catch (cause) {
      setItemsLoadState("error");
      throw cause;
    }
  }

  async function loadReports() {
    setReportsLoadState("loading");
    try {
      setReports((await request("/reports")).reports);
      setReportsLoadState("ready");
    } catch (cause) {
      setReportsLoadState("error");
      throw cause;
    }
  }

  async function loadNotifications(role = notificationRole) {
    setNotificationsLoadState("loading");
    try {
      setNotifications((await request(`/notifications?role=${role}`)).notifications);
      setNotificationsLoadState("ready");
    } catch (cause) {
      setNotificationsLoadState("error");
      throw cause;
    }
  }

  function startSafetyReport(targetType, targetId, context) {
    setSafetyTarget({ targetType, targetId, context });
    setSafetyReason("Personal information");
    setSafetyDetails("");
    setError("");
    setPage("safety-report");
  }

  async function submitSafetyReport(event) {
    event.preventDefault();
    if (!safetyTarget || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/safety-reports", {
        method: "POST",
        body: JSON.stringify({
          targetType: safetyTarget.targetType,
          targetId: safetyTarget.targetId,
          reason: safetyReason,
          details: safetyDetails,
        }),
      });
      setNotice("Flag submitted for demo review.");
      setPage(safetyTarget.targetType === "listing" ? "details" : "chat");
      setSafetyTarget(null);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function openSafetyReview() {
    setError("");
    setNotice("");
    setSafetyFlags([]);
    setModerationLoadState("loading");
    setPage("safety-review");
    try {
      setSafetyFlags((await request("/moderation/flags")).flags);
      setModerationLoadState("ready");
    } catch (cause) {
      setModerationLoadState("error");
      setError(cause.message);
    }
  }

  function switchDemoProfile() {
    const nextProfile = demoProfile === "student" ? "admin" : "student";
    localStorage.setItem("unifind-demo-profile", nextProfile);
    setDemoProfile(nextProfile);
    setError("");
    setNotice("");
    setSafetyTarget(null);
    setPage(nextProfile === "admin" ? "safety-review" : "home");
  }

  async function decideSafetyFlag(flag, decision) {
    setError("");
    setBusy(true);
    try {
      const { flag: updatedFlag } = await request(`/moderation/flags/${flag.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setSafetyFlags((current) => current.map((entry) => entry.id === flag.id ? updatedFlag : entry));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  useEffect(() => {
    if (demoProfile === "admin") {
      openSafetyReview();
      return;
    }
    Promise.all([loadItems("", ""), loadReports(), loadNotifications("claimant")]).catch((cause) => setError(cause.message));
  }, [demoProfile]);

  useEffect(() => {
    if (page !== "search") return undefined;
    const timer = window.setTimeout(() => {
      loadItems().catch((cause) => setError(cause.message));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [page, query, category]);

  const visibleReports = useMemo(
    () => reports.filter((report) => report.type === activeReportTab),
    [reports, activeReportTab],
  );

  function openReport(type) {
    setReportType(type);
    setForm(emptyForm());
    setPhotoPreview("");
    setStep(type === "Found" ? 1 : 2);
    setError("");
    setPage("report");
  }

  async function submitReport(event) {
    event.preventDefault();
    setError("");
    if (reportType === "Found" && step === 1) {
      if (!form.itemName.trim() || !form.category || !form.description.trim()) {
        setError("Add an item name, choose a category and describe the item to continue.");
        return;
      }
      setStep(2);
      return;
    }

    setBusy(true);
    try {
      const body = new FormData();
      body.set("type", reportType);
      body.set("itemName", form.itemName);
      body.set("category", form.category);
      body.set("description", form.description);
      body.set("location", form.location);
      body.set("date", form.date);
      if (form.photo) body.set("photo", form.photo);
      const { report } = await request("/reports", {
        method: "POST",
        body,
      });
      await Promise.all([loadItems("", ""), loadReports()]);
      setNotice(`Report #${report.id} submitted. Status: Open.`);
      setPage("reports");
      setActiveReportTab(reportType);
      setForm(emptyForm());
      setPhotoPreview("");
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function showItem(item) {
    setError("");
    setSelectedItem(item);
    setPage("details");
    try {
      const result = await request(`/items/${item.id}`);
      setSelectedItem(result.item);
    } catch (cause) {
      setError(cause.message);
    }
  }

  function startClaim() {
    setClaimAnswers(emptyClaim());
    setError("");
    setPage("claim");
  }

  async function submitClaim(event) {
    event.preventDefault();
    setError("");
    if (!claimAnswers.brand.trim() || !claimAnswers.contents.trim() || !claimAnswers.identifiable.trim()) {
      setError("Answer all verification questions.");
      return;
    }

    setBusy(true);
    try {
      const { claim } = await request(`/items/${selectedItem.id}/claims`, {
        method: "POST",
        body: JSON.stringify(claimAnswers),
      });
      setActiveClaim(claim);
      setPage("claim-result");
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function openReview(report) {
    setSelectedItem(report);
    setReviewClaims([]);
    setReviewLoadState("loading");
    setError("");
    setPage("review");
    try {
      const { claims } = await request(`/reports/${report.id}/claims`);
      setReviewClaims(claims);
      setReviewLoadState("ready");
    } catch (cause) {
      setReviewLoadState("error");
      setError(cause.message);
    }
  }

  async function decideClaim(claim, decision) {
    setBusy(true);
    setError("");
    try {
      const result = await request(`/claims/${claim.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      const { claims } = await request(`/reports/${selectedItem.id}/claims`);
      setReviewClaims(claims);
      setActiveClaim((current) => current?.id === result.claim.id ? result.claim : current);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function openChat(claim) {
    setActiveClaim(claim);
    setChatMessages([]);
    setChatDraft("");
    setChatLoadState("loading");
    setError("");
    setPage("chat");
    try {
      const { messages } = await request(`/claims/${claim.id}/messages`);
      setChatMessages(messages);
      setChatLoadState("ready");
    } catch (cause) {
      setChatLoadState("error");
      setError(cause.message);
    }
  }

  async function sendChatMessage(event) {
    event.preventDefault();
    const content = chatDraft.trim();
    if (!content || !activeClaim || busy) return;
    setBusy(true);
    setError("");
    try {
      const { message } = await request(`/claims/${activeClaim.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ senderRole: chatRole, content }),
      });
      setChatMessages((current) => [...current, message]);
      setChatDraft("");
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  function selectPhoto(file) {
    setError("");
    if (!file) {
      setForm((current) => ({ ...current, photo: null }));
      setPhotoPreview("");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Choose an image smaller than 5 MB.");
      return;
    }
    setForm((current) => ({ ...current, photo: file }));
    setPhotoPreview(URL.createObjectURL(file));
  }

  function openNotifications() {
    setError("");
    setNotice("");
    setPage("notifications");
    loadNotifications().catch((cause) => setError(cause.message));
  }

  function switchNotificationRole(role) {
    setNotificationRole(role);
    loadNotifications(role).catch((cause) => setError(cause.message));
  }

  async function openNotification(notification) {
    setError("");
    try {
      await request(`/notifications/${notification.id}/read`, {
        method: "POST",
        body: JSON.stringify({ role: notificationRole }),
      });
      setNotifications((current) => current.map((entry) => entry.id === notification.id ? { ...entry, isRead: true } : entry));

      const claim = {
        id: notification.claimId,
        reportId: notification.reportId,
        status: notification.claimStatus,
        itemName: notification.itemName,
        category: notification.category,
        location: notification.location,
      };
      if (notificationRole === "finder" && notification.kind === "claim") {
        await openReview({ id: notification.reportId, itemName: notification.itemName, location: notification.location });
      } else if (notification.kind === "message" && notification.claimStatus === "Verified") {
        await openChat(claim);
      } else {
        setActiveClaim(claim);
        setPage("claim-result");
      }
    } catch (cause) {
      setError(cause.message);
    }
  }

  function navigate(nextPage) {
    if (demoProfile === "admin") {
      openSafetyReview();
      return;
    }
    setError("");
    setNotice("");
    setPage(nextPage);
    if (nextPage === "reports") loadReports().catch((cause) => setError(cause.message));
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => navigate("home")} aria-label="UniFind home">
          <span className="brand-mark">U</span>
          <span>UniFind</span>
        </button>
        <div className="topbar-actions">
          <span className="demo-pill">DEMO MODE</span>
          {demoProfile === "student" && <button className="notification-bell" onClick={openNotifications} aria-label={`Notifications${notifications.some((entry) => !entry.isRead) ? ", unread items" : ""}`}>
            ♧
            {notifications.some((entry) => !entry.isRead) && <span className="notification-count">{notifications.filter((entry) => !entry.isRead).length}</span>}
          </button>}
          <button className="profile-switch" onClick={switchDemoProfile} aria-label="Switch Student/Admin demo profile" title={`Current profile: ${demoProfile}. Switch to ${demoProfile === "student" ? "Admin" : "Student"}; email sign-in is not enabled`}>
            <span className="profile-initial" aria-hidden="true">{demoProfile === "student" ? "S" : "A"}</span>
            <span className="profile-label">{demoProfile === "student" ? "Student" : "Admin"}</span>
            <span className="profile-switch-indicator" aria-hidden="true">↔</span>
          </button>
        </div>
      </header>

      <main className="main-content">
        {error && !["report", "claim", "safety-report"].includes(page) && <div className="alert error" role="alert"><span aria-hidden="true">⚠</span> {error} <button onClick={() => setError("")}>Dismiss</button></div>}
        {notice && <div className="alert success" role="status"><span aria-hidden="true">✓</span> {notice} <button onClick={() => setNotice("")}>Dismiss</button></div>}

        {page === "home" && (
          <Home items={items} itemsLoadState={itemsLoadState} onRetry={() => loadItems("", "").catch((cause) => setError(cause.message))} onReport={openReport} onSearch={() => navigate("search")} onOpen={showItem} onReports={() => navigate("reports")} />
        )}
        {page === "search" && (
          <section>
            <PageIntro eyebrow="THE CAMPUS BOARD" title="Find something?" text="Search items found around campus and see if one belongs to you." />
            <label className="searchbox"><span aria-hidden="true">⌕</span><input aria-label="Search items" placeholder="Try “blue water bottle”" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <div className="chip-row" role="group" aria-label="Filter by category">
              <button aria-pressed={!category} className={`chip ${!category ? "selected" : ""}`} onClick={() => setCategory("")}>All items</button>
              {categories.map((name) => <button key={name} aria-pressed={category === name} className={`chip ${category === name ? "selected" : ""}`} onClick={() => setCategory(category === name ? "" : name)}>{category === name && "✓ "}{name}</button>)}
            </div>
            <div className="section-heading"><div><p className="eyebrow">RECENTLY REPORTED</p><h2>Found on campus</h2></div><span className="muted">{items.length} {items.length === 1 ? "item" : "items"}</span></div>
            {itemsLoadState === "loading" ? <p className="loading-state" role="status">Searching found items…</p> : itemsLoadState === "error" ? <EmptyState title="Items couldn’t load" text="Check your connection or API, then try again." action="Try again" onClick={() => loadItems().catch((cause) => setError(cause.message))} /> : items.length ? <ItemGrid items={items} onOpen={showItem} /> : <EmptyState title="No items found yet" text="Try a different search, or tell the campus community what you lost." action="Report a lost item" onClick={() => openReport("Lost")} />}
          </section>
        )}
        {page === "details" && selectedItem && (
          <section className="narrow">
            <button className="back-link" onClick={() => navigate("search")}>← Back to search</button>
            <div className="detail-card">
              <div className="detail-illustration">{selectedItem.photoUrl ? <img src={apiAsset(selectedItem.photoUrl)} alt={`Photo of ${selectedItem.itemName}`} /> : iconFor(selectedItem.category)}</div>
              <span className="status-badge">{selectedItem.status || "Open"}</span>
              <p className="eyebrow">{selectedItem.category} · FOUND ITEM</p>
              <h1>{selectedItem.itemName}</h1>
              <p className="detail-description">{selectedItem.description}</p>
              <div className="detail-meta"><span>⌖</span><div><small>Found near</small><strong>{selectedItem.location}</strong></div></div>
              <div className="detail-meta"><span>◷</span><div><small>Date found</small><strong>{formatDate(selectedItem.date)}</strong></div></div>
              <p className="privacy-note">Finder contact details are kept private. {selectedItem.status === "Verified" ? "This item has already been claimed." : "If this is yours, submit a claim for the finder to review."}</p>
              {selectedItem.status !== "Verified" && <button className="button primary full" onClick={startClaim}>Claim this item <span>→</span></button>}
              <button className="button secondary full safety-report-button" onClick={() => startSafetyReport("listing", selectedItem.id, selectedItem.itemName)}>Report this listing</button>
            </div>
          </section>
        )}
        {page === "claim" && selectedItem && (
          <section className="narrow">
            <button className="back-link" onClick={() => navigate("details")}>← Back to item</button>
            <PageIntro eyebrow="PRIVATE CLAIM" title="Help us verify it’s yours" text="Only the finder can review these answers. Be specific, but don’t include your contact details." />
            <form className="form-card" onSubmit={submitClaim} noValidate>
              <div className="review-card"><p className="eyebrow">ITEM YOU’RE CLAIMING</p><strong>{selectedItem.itemName}</strong><span>{selectedItem.category} · {selectedItem.location}</span></div>
              <Field label="What brand is the item?" required><input maxLength={200} value={claimAnswers.brand} onChange={(event) => setClaimAnswers({ ...claimAnswers, brand: event.target.value })} placeholder="Share the brand or write “not sure”" /></Field>
              <Field label="What is inside the item?" required><textarea rows="3" maxLength={1000} value={claimAnswers.contents} onChange={(event) => setClaimAnswers({ ...claimAnswers, contents: event.target.value })} placeholder="Describe something only the owner would know" /></Field>
              <Field label="What makes it identifiable?" required><textarea rows="3" maxLength={500} value={claimAnswers.identifiable} onChange={(event) => setClaimAnswers({ ...claimAnswers, identifiable: event.target.value })} placeholder="A mark, sticker, scratch or other unique detail" /></Field>
              {error && <p className="inline-error" role="alert">⚠ {error}</p>}
              <p className="privacy-note">Your answers are stored with this demo report and shown to its finder for review.</p>
              <button className="button primary full" disabled={busy}>{busy ? "Submitting…" : "Submit claim"} <span>{busy ? "◌" : "→"}</span></button>
            </form>
          </section>
        )}
        {page === "claim-result" && activeClaim && (
          <section className="narrow">
            <button className="back-link" onClick={() => navigate("search")}>← Back to search</button>
            <div className={`claim-result ${activeClaim.status.toLowerCase()}`}>
              <span className="result-symbol" aria-hidden="true">{activeClaim.status === "Verified" ? "✓" : activeClaim.status === "Rejected" ? "⚠" : "◷"}</span>
              <p className="eyebrow">{activeClaim.status.toUpperCase()} CLAIM</p>
              <h1>{activeClaim.status === "Verified" ? "Claim verified" : activeClaim.status === "Rejected" ? "Claim not verified" : "Claim sent to the finder"}</h1>
              <p>{activeClaim.status === "Verified" ? "The finder confirmed your ownership. Arrange the return here without sharing contact details." : activeClaim.status === "Rejected" ? "The finder could not verify your ownership. You can try again with more specific details." : "Your answers are waiting for the finder to review. You’ll see the decision here."}</p>
              <div className="review-card"><p className="eyebrow">ITEM</p><strong>{activeClaim.itemName}</strong><span>{activeClaim.category} · {activeClaim.location}</span></div>
              {activeClaim.status === "Pending" && <button className="button secondary full" onClick={() => openReview(selectedItem)}>Open demo finder review</button>}
              {activeClaim.status === "Rejected" && <button className="button primary full" onClick={() => { setClaimAnswers(emptyClaim()); setPage("claim"); }}>Submit a new claim <span>→</span></button>}
              {activeClaim.status === "Verified" && <button className="button primary full" onClick={() => openChat(activeClaim)}>Open private chat <span>→</span></button>}
              {activeClaim.status !== "Rejected" && <button className="button text-action full" onClick={() => navigate("reports")}>View my reports</button>}
              <p className="demo-review-note">Demo only: finder and claimant actions share one test profile. Real accounts and permissions are required before using this with students.</p>
            </div>
          </section>
        )}
        {page === "chat" && activeClaim && (
          <section className="narrow">
            <button className="back-link" onClick={() => setPage("claim-result")}>← Back to claim</button>
            <PageIntro eyebrow="PRIVATE CHAT · DEMO" title={`Return the ${activeClaim.itemName.toLowerCase()}`} text={`${activeClaim.category} · ${activeClaim.location}`} />
            <div className="chat-card">
              <div className="demo-review-note">Demo only: switch participant to try both sides. Real private messaging requires authenticated user accounts.</div>
              <div className="participant-switch" role="group" aria-label="Demo chat participant">
                <span>View as</span>
                {["claimant", "finder"].map((role) => <button key={role} aria-pressed={chatRole === role} className={chatRole === role ? "active" : ""} onClick={() => setChatRole(role)}>{role === "claimant" ? "Claimant" : "Finder"}</button>)}
              </div>
              <div className="message-list" aria-live="polite" aria-label="Chat messages">
                {chatLoadState === "loading" ? <p className="loading-state" role="status">Loading messages…</p> : chatLoadState === "error" ? <div className="chat-empty"><strong>Messages couldn’t load</strong><p>Check your connection, then try again.</p><button className="button secondary" onClick={() => openChat(activeClaim)}>Try again</button></div> : chatMessages.length ? chatMessages.map((message) => <MessageRow key={message.id} message={message} chatRole={chatRole} onFlag={() => startSafetyReport("message", message.id, activeClaim.itemName)} />) : <div className="chat-empty"><span>✦</span><strong>No messages yet</strong><p>Say hello to start arranging the return.</p></div>}
              </div>
              <form className="chat-compose" onSubmit={sendChatMessage}>
                <label className="sr-only" htmlFor="chat-message">Type a message</label>
                <textarea id="chat-message" rows="2" maxLength={1000} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder="Write a message…" />
                <button className="button primary" disabled={!chatDraft.trim() || busy}>{busy ? "Sending…" : "Send"} <span>↑</span></button>
              </form>
              <p className="form-footnote">Do not share your phone number, email, or other personal contact information.</p>
            </div>
          </section>
        )}
        {page === "notifications" && (
          <section>
            <PageIntro eyebrow="UPDATES" title="Notifications" text="See new claims, decisions, and private messages." />
            <div className="notification-profile">
              <span>Demo profile</span>
              {["claimant", "finder"].map((role) => <button key={role} aria-pressed={notificationRole === role} className={notificationRole === role ? "active" : ""} onClick={() => switchNotificationRole(role)}>{role === "claimant" ? "Claimant" : "Finder"}</button>)}
            </div>
            <p className="notification-demo-note">Demo only: switch profile to preview updates for either side.</p>
            {notificationsLoadState === "loading" ? <p className="loading-state" role="status">Loading notifications…</p> : notificationsLoadState === "error" ? <EmptyState title="Notifications couldn’t load" text="Check your connection, then try again." action="Try again" onClick={() => loadNotifications().catch((cause) => setError(cause.message))} /> : notifications.length ? <div className="notification-list">{notifications.map((notification) => <NotificationRow key={notification.id} notification={notification} onOpen={() => openNotification(notification)} />)}</div> : <EmptyState title="You’re all caught up" text="New claims and messages will appear here." action="Go home" onClick={() => navigate("home")} />}
          </section>
        )}
        {page === "safety-report" && safetyTarget && (
          <section className="narrow">
            <button className="back-link" onClick={() => setPage(safetyTarget.targetType === "listing" ? "details" : "chat")}>← Back</button>
            <PageIntro eyebrow="SAFETY" title="Report a concern" text={`Tell the demo moderator what is concerning about “${safetyTarget.context}”.`} />
            <div className="demo-review-note">This is a classroom demo. Flags are stored locally and are not monitored by a real moderation team.</div>
            <form className="form-card" onSubmit={submitSafetyReport}>
              <Field label="Reason" required>
                <select className="field-select" value={safetyReason} onChange={(event) => setSafetyReason(event.target.value)}>
                  {["Personal information", "Suspicious or scam", "Inappropriate content", "Other"].map((reason) => <option key={reason}>{reason}</option>)}
                </select>
              </Field>
              <Field label="Additional details (optional)">
                <textarea rows="4" maxLength={500} value={safetyDetails} onChange={(event) => setSafetyDetails(event.target.value)} placeholder="Share only the information needed to explain your concern." />
              </Field>
              {error && <p className="inline-error" role="alert">⚠ {error}</p>}
              <button className="button primary full" disabled={busy}>{busy ? "Submitting…" : "Submit safety flag"} <span>{busy ? "◌" : "→"}</span></button>
            </form>
          </section>
        )}
        {page === "safety-review" && demoProfile === "admin" && (
          <section>
            <PageIntro eyebrow="ADMIN PROFILE · DEMO MODERATION" title="Safety review" text="Review user-submitted flags for found listings and chat messages." />
            <div className="demo-review-note review-warning">Demo only: switching profiles is not authentication. Hiding a listing removes it from public search and details but preserves the report; hidden listings can be restored. Email sign-in is not enabled.</div>
            {moderationLoadState === "loading" ? <p className="loading-state" role="status">Loading safety flags…</p> : moderationLoadState === "error" ? <EmptyState title="Safety flags couldn’t load" text="Check your connection, then try again." action="Try again" onClick={openSafetyReview} /> : safetyFlags.length ? <div className="safety-flag-list">{safetyFlags.map((flag) => <SafetyFlagCard key={flag.id} flag={flag} busy={busy} onDecision={decideSafetyFlag} />)}</div> : <EmptyState title="No safety flags" text="Submitted concerns will appear here for demo review." action="Back to my reports" onClick={() => navigate("reports")} />}
          </section>
        )}
        {page === "review" && selectedItem && (
          <section className="narrow">
            <button className="back-link" onClick={() => navigate("reports")}>← Back to my reports</button>
            <PageIntro eyebrow="DEMO FINDER REVIEW" title="Claims for this item" text={`${selectedItem.itemName} · ${selectedItem.location}`} />
            <div className="demo-review-note review-warning">Demo mode: these controls simulate the finder reviewing a claim. Real authorization is not enabled.</div>
            {reviewLoadState === "loading" ? <p className="loading-state" role="status">Loading claims…</p> : reviewLoadState === "error" ? <EmptyState title="Claims couldn’t load" text="Check your connection, then try again." action="Try again" onClick={() => openReview(selectedItem)} /> : reviewClaims.length ? <div className="claim-list">{reviewClaims.map((claim) => <ClaimReviewCard key={claim.id} claim={claim} busy={busy} onDecision={decideClaim} onViewResult={() => { setActiveClaim(claim); setPage("claim-result"); }} onChat={() => openChat(claim)} />)}</div> : <EmptyState title="No claims yet" text="When someone submits verification answers, they will appear here for the finder." action="Back to reports" onClick={() => navigate("reports")} />}
          </section>
        )}
        {page === "report" && (
          <section className="narrow">
            <button className="back-link" onClick={() => step === 2 && reportType === "Found" ? setStep(1) : navigate("home")}>← {step === 2 && reportType === "Found" ? "Edit item details" : "Back home"}</button>
            <PageIntro eyebrow={`REPORT ${reportType.toUpperCase()} ITEM`} title={reportType === "Found" && step === 2 ? "Where did you find it?" : reportType === "Found" ? "Tell us what you found" : "Tell us what you lost"} text={reportType === "Found" ? `Step ${step} of 2 · Your report helps reunite an item with its owner.` : "Share a few details so your community can help find it."} />
            <form className="form-card" onSubmit={submitReport} noValidate>
              <PhotoField preview={photoPreview} onSelect={selectPhoto} onRemove={() => selectPhoto(null)} />
              {reportType === "Found" && step === 2 ? (
                <>
                  <div className="review-card"><p className="eyebrow">YOUR REPORT</p><strong>{form.itemName}</strong><span>{form.category} · {form.description}</span></div>
                  <Field label="Where was it found?" required error={!form.location && error ? "This field is required" : ""}><input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="e.g. Main library, 2nd floor" /></Field>
                  <Field label="Date found" required><input type="date" value={form.date} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
                </>
              ) : (
                <>
                  <Field label="Item name" required error={!form.itemName.trim() && error ? "This field is required" : ""}><input autoFocus value={form.itemName} onChange={(event) => setForm({ ...form, itemName: event.target.value })} placeholder="e.g. Blue water bottle" maxLength={100} /></Field>
                  <fieldset className="field"><legend>Category <span>*</span></legend><div className="chip-row" role="group" aria-label="Choose an item category">{categories.map((name) => <button type="button" key={name} aria-pressed={form.category === name} className={`chip ${form.category === name ? "selected" : ""}`} onClick={() => setForm({ ...form, category: name })}>{form.category === name && "✓ "}{name}</button>)}</div></fieldset>
                  <Field label="Description" required error={!form.description.trim() && error ? "This field is required" : ""}><textarea rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Colour, brand or other details that could help identify it" maxLength={1000} /></Field>
                  {reportType === "Lost" && <>
                    <Field label="Where was it last seen?" required><input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="Building or area on campus" /></Field>
                    <Field label="Date lost" required><input type="date" value={form.date} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
                  </>}
                </>
              )}
              {error && <p className="inline-error" role="alert">⚠ {error}</p>}
              <button className="button primary full" disabled={busy}>{busy ? "Submitting…" : reportType === "Found" && step === 1 ? "Continue" : "Submit report"} <span>{busy ? "◌" : "→"}</span></button>
              <p className="form-footnote">Your report is saved to this demo. Avoid adding private contact information.</p>
            </form>
          </section>
        )}
        {page === "reports" && (
          <section>
            <PageIntro eyebrow="YOUR ACTIVITY" title="My reports" text="Keep track of items you have reported to the campus community." />
            <div className="segmented">
              {["Found", "Lost"].map((tab) => <button key={tab} aria-pressed={activeReportTab === tab} className={activeReportTab === tab ? "active" : ""} onClick={() => setActiveReportTab(tab)}>{tab} items</button>)}
            </div>
            {reportsLoadState === "loading" ? <p className="loading-state" role="status">Loading your reports…</p> : reportsLoadState === "error" ? <EmptyState title="Reports couldn’t load" text="Check your connection, then try again." action="Try again" onClick={() => loadReports().catch((cause) => setError(cause.message))} /> : visibleReports.length ? <div className="report-list">{visibleReports.map((report) => <ReportRow key={report.id} report={report} onOpen={() => report.type === "Found" ? showItem(report) : setNotice("Lost item report details are available in My Reports.")} onReview={() => openReview(report)} />)}</div> : <EmptyState title="No reports yet" text={`Your ${activeReportTab.toLowerCase()} item reports will show up here.`} action="Create a report" onClick={() => openReport(activeReportTab)} />}
          </section>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Main navigation">
        {demoProfile === "student" ? <>
          <NavButton active={page === "home"} icon="⌂" label="Home" onClick={() => navigate("home")} />
          <NavButton active={page === "search" || page === "details" || page === "claim" || page === "claim-result" || page === "chat" || page === "safety-report"} icon="⌕" label="Search" onClick={() => navigate("search")} />
          <NavButton active={page === "reports" || page === "report" || page === "review"} icon="▤" label="My reports" onClick={() => navigate("reports")} />
        </> : <NavButton active={page === "safety-review"} icon="▤" label="Moderation" onClick={openSafetyReview} />}
      </nav>
    </div>
  );
}

function Home({ items, itemsLoadState, onRetry, onReport, onSearch, onOpen, onReports }) {
  return (
    <section>
      <div className="welcome-row"><div><p className="eyebrow">YOUR CAMPUS, CONNECTED</p><h1>Good things find<br />their way back.</h1><p className="intro-copy">A little help from your campus community goes a long way.</p></div><div className="welcome-art" aria-hidden="true">✳</div></div>
      <div className="action-grid">
        <button className="action-tile lost-tile" onClick={() => onReport("Lost")}><span className="tile-icon">⌕</span><span className="tile-title">I lost something</span><span className="tile-copy">Search or report a missing item</span><span className="tile-arrow">↗</span></button>
        <button className="action-tile found-tile" onClick={() => onReport("Found")}><span className="tile-icon">✓</span><span className="tile-title">I found something</span><span className="tile-copy">Help return it to its owner</span><span className="tile-arrow">↗</span></button>
      </div>
      <div className="section-heading"><div><p className="eyebrow">GOOD FINDS, RECENTLY</p><h2>Recently found</h2></div><button className="text-button" onClick={onSearch}>See all <span>→</span></button></div>
      {itemsLoadState === "loading" ? <p className="loading-state" role="status">Loading recent found items…</p> : itemsLoadState === "error" ? <EmptyState title="Items couldn’t load" text="Check your connection or API, then try again." action="Try again" onClick={onRetry} /> : items.length ? <ItemGrid items={items.slice(0, 3)} onOpen={onOpen} /> : <div className="soft-empty"><span>✦</span><div><strong>Nothing reported just yet</strong><p>Be the first to help someone find what they lost.</p></div><button onClick={() => onReport("Found")}>Report an item</button></div>}
      <button className="reports-strip" onClick={onReports}><span className="reports-icon">▤</span><span><strong>Keep an eye on your reports</strong><small>See updates and report status in one place</small></span><span className="tile-arrow">→</span></button>
    </section>
  );
}

function PageIntro({ eyebrow, title, text }) {
  return <div className="page-intro"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{text}</p></div>;
}

function Field({ label, required, error, children }) {
  return <label className={`field ${error ? "has-error" : ""}`}><span>{label} {required && <b>*</b>}</span>{children}{error && <small className="field-error">⚠ {error}</small>}</label>;
}

function ItemGrid({ items, onOpen }) {
  return <div className="item-grid">{items.map((item, index) => <button className="item-card" key={item.id} onClick={() => onOpen(item)}><div className={`item-art art-${index % 4}`}>{item.photoUrl ? <img className="item-photo" src={apiAsset(item.photoUrl)} alt={`Photo of ${item.itemName}`} /> : iconFor(item.category)}<span className="status-badge">● Open</span></div><div className="item-card-info"><span className="category-label">{item.category}</span><strong>{item.itemName}</strong><span className="item-place">⌖ {item.location}</span></div></button>)}</div>;
}

function ReportRow({ report, onOpen, onReview }) {
  return <article className="report-row"><div className="report-icon">{report.photoUrl ? <img src={apiAsset(report.photoUrl)} alt="" /> : iconFor(report.category)}</div><div className="report-copy"><strong>{report.itemName}</strong><span>{report.category} · {report.location}</span><small>Reported {formatDate(report.createdAt)}</small></div><span className="status-badge">{report.hiddenAt ? "Hidden by admin" : report.status}</span>{report.type === "Found" && <button className="review-open" onClick={onReview}>Review claims</button>}<button className="row-open" onClick={onOpen} aria-label={`View ${report.itemName}`}>→</button></article>;
}

function PhotoField({ preview, onSelect, onRemove }) {
  return <div className="photo-field">
    <label htmlFor="report-photo">Add a photo <span>Optional</span></label>
    <p>JPEG, PNG or WebP · up to 5 MB</p>
    <input id="report-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => onSelect(event.target.files?.[0] || null)} />
    {preview && <div className="photo-preview"><img src={preview} alt="Preview of the selected item" /><button type="button" className="button text-action" onClick={onRemove}>Remove photo</button></div>}
  </div>;
}

function NotificationRow({ notification, onOpen }) {
  return <button className={`notification-row ${notification.isRead ? "" : "unread"}`} onClick={onOpen}>
    <span className={`notification-icon kind-${notification.kind}`}>{notification.kind === "claim" ? "?" : notification.kind === "message" ? "✉" : "✓"}</span>
    <span className="notification-copy"><strong>{notification.title}</strong><span>{notification.body}</span><small>{notification.itemName} · {formatDate(notification.createdAt)}</small></span>
    {!notification.isRead && <span className="unread-dot" aria-label="Unread" />}
    <span className="notification-arrow" aria-hidden="true">→</span>
  </button>;
}

function MessageRow({ message, chatRole, onFlag }) {
  return <div className={`message-row ${message.senderRole === chatRole ? "sent" : "received"}`}>
    <span className="message-sender">{message.senderRole === "claimant" ? "Claimant" : "Finder"}</span>
    <p className="message-bubble">{message.content}</p>
    <div className="message-actions"><time>{formatTime(message.createdAt)}</time><button className="message-report" aria-label={`Report message from ${message.senderRole}`} onClick={onFlag}>Report message</button></div>
  </div>;
}

function SafetyFlagCard({ flag, busy, onDecision }) {
  return <article className="safety-flag-card">
    <div className="claim-review-heading">
      <div><p className="eyebrow">{flag.targetType === "listing" ? "LISTING FLAG" : "MESSAGE FLAG"} · #{flag.id}</p><h2>{flag.itemName}</h2></div>
      <span className={`status-badge status-${flag.hiddenAt ? "hidden" : flag.status.toLowerCase()}`}>{flag.hiddenAt ? "Hidden" : flag.status}</span>
    </div>
    <p className="safety-flag-reason"><strong>Reason:</strong> {flag.reason}</p>
    {flag.targetType === "message" && <blockquote className="flagged-message">{flag.messageContent}</blockquote>}
    {flag.details && <p className="safety-flag-details">{flag.details}</p>}
    <p className="claim-date">Submitted {formatDate(flag.createdAt)} · {flag.location}</p>
    {flag.hiddenAt ? <button className="button secondary" disabled={busy} onClick={() => onDecision(flag, "Restore")}>Restore listing</button> : flag.status === "Open" && <div className="decision-actions">
      {flag.targetType === "listing" && <button className="button secondary" disabled={busy} onClick={() => onDecision(flag, "Hide")}>Hide listing</button>}
      <button className="button primary" disabled={busy} onClick={() => onDecision(flag, "Reviewed")}>Mark reviewed</button>
      <button className="button reject-button" disabled={busy} onClick={() => onDecision(flag, "Dismissed")}>Dismiss flag</button>
    </div>}
  </article>;
}

function ClaimReviewCard({ claim, busy, onDecision, onViewResult, onChat }) {
  return <article className="claim-review-card">
    <div className="claim-review-heading"><div><p className="eyebrow">CLAIM #{claim.id}</p><h2>{claim.itemName}</h2></div><span className={`status-badge status-${claim.status.toLowerCase()}`}>{claim.status}</span></div>
    <dl className="answer-list">
      <div><dt>What brand is the item?</dt><dd>{claim.brandAnswer}</dd></div>
      <div><dt>What is inside the item?</dt><dd>{claim.contentsAnswer}</dd></div>
      <div><dt>What makes it identifiable?</dt><dd>{claim.identifyingAnswer}</dd></div>
    </dl>
    <p className="claim-date">Submitted {formatDate(claim.createdAt)}</p>
    {claim.status === "Pending" ? <div className="decision-actions"><button className="button primary" disabled={busy} onClick={() => onDecision(claim, "Verified")}>✓ Verify claim</button><button className="button reject-button" disabled={busy} onClick={() => onDecision(claim, "Rejected")}>Reject claim</button></div> : claim.status === "Verified" ? <div className="decision-actions"><button className="button secondary" onClick={() => onViewResult(claim)}>View claimant result</button><button className="button primary" onClick={() => onChat(claim)}>Open private chat</button></div> : <button className="button text-action" onClick={() => onViewResult(claim)}>View claimant result →</button>}
  </article>;
}

function formatTime(value) {
  const date = new Date(`${value.replace(" ", "T")}Z`);
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(date);
}

function EmptyState({ title, text, action, onClick }) {
  return <div className="empty-state"><span className="empty-icon">⌕</span><h2>{title}</h2><p>{text}</p><button className="button primary" onClick={onClick}>{action}</button></div>;
}

function NavButton({ active, icon, label, onClick }) {
  return <button className={`nav-button ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} onClick={onClick}><span aria-hidden="true">{icon}</span><small>{label}</small></button>;
}

function iconFor(category = "") {
  return ({ Phone: "▯", ID: "▤", Keys: "⚿", Wallet: "▰", Bag: "▣", Other: "✦" })[category] || "✦";
}

function formatDate(value) {
  if (!value) return "Date not set";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export default App;
