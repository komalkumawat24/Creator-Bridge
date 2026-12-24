/* CreatorBridge — Creator Directory & Profile Page */

(function () {
  "use strict";

  const {
    escapeHtml,
    isSafeImageUrl,
    getInitials,
    compressImageFile,
    formatCurrencyCents,
    getCurrentUser,
    updateCurrentUser,
    authReady,
  } = window.CreatorBridgeApp;

  function renderAvatar(creator, sizeClass = "") {
    const cls = sizeClass ? `avatar ${sizeClass}` : "avatar";
    if (isSafeImageUrl(creator.avatar_url)) {
      return `<img class="${cls}" src="${escapeHtml(creator.avatar_url)}" alt="${escapeHtml(
        creator.display_name
      )}" />`;
    }
    return `<span class="${cls}" aria-hidden="true">${escapeHtml(
      getInitials(creator.display_name)
    )}</span>`;
  }

  function applicationBadgeClass(status) {
    if (status === "accepted") return "badge badge--success";
    if (status === "pending" || status === "shortlisted") return "badge badge--warning";
    if (status === "rejected") return "badge badge--danger";
    return "badge badge--neutral";
  }

  function formatLabel(value) {
    if (!value) return "—";
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function formatFollowers(count) {
    const numeric = Number(count) || 0;
    if (numeric >= 1000000) return `${(numeric / 1000000).toFixed(1)}M`;
    if (numeric >= 1000) return `${(numeric / 1000).toFixed(1)}K`;
    return String(numeric);
  }

  function formatEngagement(rate) {
    if (rate === null || rate === undefined || rate === "") return "—";
    const numeric = Number(rate);
    if (!Number.isFinite(numeric)) return "—";
    return `${numeric.toFixed(2)}%`;
  }

  function getSafeExternalUrl(rawUrl) {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
      return null;
    } catch (_err) {
      return null;
    }
  }

  function formatTier(tier) {
    if (tier === "nano") return "Nano";
    if (tier === "micro") return "Micro";
    if (tier === "mid") return "Mid-Tier";
    if (tier === "macro") return "Macro";
    return "Nano";
  }

  function renderCreatorCard(creator) {
    const id = encodeURIComponent(creator.id);
    const bio = creator.bio ? escapeHtml(creator.bio) : "No bio added yet.";
    const location = creator.location ? escapeHtml(creator.location) : "Remote";
    const tierLabel = escapeHtml(formatTier(creator.tier));
    const trustBadge = creator.is_demo
      ? `<span class="badge badge--demo">Demo</span>`
      : creator.email_verified
        ? `<span class="verified-tick" title="Verified email" aria-label="Verified creator">&#10003;</span>`
        : "";

    return `
      <article class="campaign-card">
        <div class="campaign-card__body">
          <div class="campaign-card__top">
            <div class="badge-group">
              <span class="badge badge--primary">${escapeHtml(formatLabel(creator.platform))}</span>
              <span class="badge badge--tier">${tierLabel}</span>
              <span class="badge badge--neutral">${escapeHtml(formatLabel(creator.niche))}</span>
              ${trustBadge}
            </div>
            <span class="muted">${location}</span>
          </div>

          <div class="creator-card-head">
            ${renderAvatar(creator)}
            <div>
              <h3 class="campaign-card__title">
                <a href="/pages/creator.html?id=${id}">${escapeHtml(creator.display_name)}</a>
              </h3>
              <p class="campaign-card__brand">${escapeHtml(creator.handle)}</p>
            </div>
          </div>

          <p class="muted line-clamp-2" style="margin: 0;">${bio}</p>

          <div class="campaign-card__meta">
            <span><strong>${escapeHtml(formatFollowers(creator.follower_count))}</strong> followers</span>
            <span><strong>${escapeHtml(formatEngagement(creator.engagement_rate))}</strong> eng.</span>
          </div>

          <div class="campaign-card__footer">
            <span class="muted">${Number(creator.accepted_count) || 0} accepted</span>
            <a class="btn btn--secondary btn--sm" href="/pages/creator.html?id=${id}">View profile</a>
          </div>
        </div>
      </article>
    `;
  }

  async function loadCreators() {
    const gridEl = document.getElementById("creator-grid");
    const stateEl = document.getElementById("creator-list-state");
    const countEl = document.getElementById("creator-count");
    if (!gridEl || !stateEl || !countEl) return;

    const filters = {
      q: document.getElementById("creator-filter-search").value.trim(),
      platform: document.getElementById("creator-filter-platform").value.trim(),
      tier: document.getElementById("creator-filter-tier").value.trim(),
      niche: document.getElementById("creator-filter-niche").value.trim(),
    };

    gridEl.innerHTML = "";
    stateEl.className = "callout callout--muted";
    stateEl.textContent = "Loading creators...";
    stateEl.hidden = false;
    countEl.textContent = "";

    try {
      const data = await window.CreatorBridgeAPI.getCreators(filters);
      const creators = Array.isArray(data.creators) ? data.creators : [];

      countEl.textContent =
        creators.length === 1 ? "1 creator" : `${creators.length} creators`;

      if (creators.length === 0) {
        stateEl.textContent = "No creators match those filters.";
        stateEl.hidden = false;
        return;
      }

      stateEl.hidden = true;
      gridEl.innerHTML = creators.map(renderCreatorCard).join("");
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
      stateEl.hidden = false;
      countEl.textContent = "";
    }
  }

  async function loadMyApplications() {
    const cardEl = document.getElementById("my-applications-card");
    const stateEl = document.getElementById("my-apps-state");
    const listEl = document.getElementById("my-apps-list");
    const countEl = document.getElementById("my-apps-count");
    const feedbackEl = document.getElementById("my-apps-feedback");
    if (!cardEl || !stateEl || !listEl) return;

    const user = getCurrentUser();
    if (!user || user.role !== "creator") {
      cardEl.hidden = true;
      return;
    }

    cardEl.hidden = false;
    feedbackEl.hidden = true;
    listEl.innerHTML = "";
    stateEl.className = "callout callout--muted";
    stateEl.textContent = "Loading your applications...";
    stateEl.hidden = false;
    countEl.textContent = "";

    try {
      const data = await window.CreatorBridgeAPI.getApplications();
      const applications = Array.isArray(data.applications) ? data.applications : [];
      countEl.textContent =
        applications.length === 1 ? "1 application" : `${applications.length} applications`;

      if (applications.length === 0) {
        stateEl.textContent =
          "You haven't applied to any campaigns yet. Browse open campaigns to apply!";
        return;
      }

      stateEl.hidden = true;
      listEl.innerHTML = applications
        .map((app) => {
          const canWithdraw = app.status === "pending" || app.status === "shortlisted";
          const campaignUrl = `/pages/campaign.html?id=${encodeURIComponent(app.campaign_id)}`;
          const notes = app.brand_notes
            ? `<p class="muted" style="margin: 0;"><strong>Brand notes:</strong> ${escapeHtml(
                app.brand_notes
              )}</p>`
            : "";

          return `
            <article class="application-item">
              <div class="application-item__header">
                <div>
                  <p class="application-item__title">
                    <a href="${campaignUrl}">${escapeHtml(app.campaign_title)}</a>
                  </p>
                  <span class="muted">
                    ${escapeHtml(app.company_name)} · Proposed rate:
                    <strong>${escapeHtml(
                      formatCurrencyCents(app.proposed_rate_cents, app.campaign_currency)
                    )}</strong>
                  </span>
                </div>
                <span class="${applicationBadgeClass(app.status)}">${escapeHtml(
                  formatLabel(app.status)
                )}</span>
              </div>
              <p class="application-item__pitch">${escapeHtml(app.pitch)}</p>
              ${notes}
              ${
                canWithdraw
                  ? `<div class="action-row">
                       <button class="btn btn--danger btn--sm" type="button" data-withdraw-id="${app.id}">
                         Withdraw
                       </button>
                     </div>`
                  : ""
              }
            </article>
          `;
        })
        .join("");

      listEl.querySelectorAll("[data-withdraw-id]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const appId = btn.getAttribute("data-withdraw-id");
          btn.disabled = true;
          btn.textContent = "Withdrawing...";
          try {
            await window.CreatorBridgeAPI.updateApplicationStatus(appId, {
              status: "withdrawn",
            });
            await loadMyApplications();
            await loadCreators();
            feedbackEl.className = "callout callout--success";
            feedbackEl.textContent = "Application withdrawn.";
            feedbackEl.hidden = false;
          } catch (error) {
            feedbackEl.className = "callout callout--error";
            feedbackEl.textContent = error.message;
            feedbackEl.hidden = false;
            btn.disabled = false;
            btn.textContent = "Withdraw";
          }
        });
      });
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
    }
  }

  function syncDirectoryForRole() {
    const user = getCurrentUser();
    const isCreator = Boolean(user && user.role === "creator");
    const filterCard = document.getElementById("creator-filter-heading")?.closest("section");
    const gridEl = document.getElementById("creator-grid");
    const stateEl = document.getElementById("creator-list-state");
    const headingEl = document.querySelector("#creator-directory-view .hero h1");

    if (headingEl) {
      headingEl.textContent = isCreator ? "My Applications" : "Creator Directory";
    }
    if (filterCard) filterCard.hidden = isCreator;
    if (gridEl) gridEl.hidden = isCreator;
    if (isCreator) {
      if (stateEl) stateEl.hidden = true;
    } else {
      loadCreators();
    }
    loadMyApplications();
  }

  function initDirectoryView() {
    document.getElementById("creator-directory-view").hidden = false;
    const form = document.getElementById("creator-filter-form");
    const clearBtn = document.getElementById("creator-clear-btn");

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      loadCreators();
    });

    clearBtn.addEventListener("click", () => {
      document.getElementById("creator-filter-search").value = "";
      document.getElementById("creator-filter-platform").value = "";
      document.getElementById("creator-filter-tier").value = "";
      document.getElementById("creator-filter-niche").value = "";
      loadCreators();
    });

    authReady.then(syncDirectoryForRole);
    window.addEventListener("auth:change", syncDirectoryForRole);
  }

  function isOwnProfile(creator) {
    const user = getCurrentUser();
    return Boolean(
      user &&
        user.role === "creator" &&
        Number(user.creator_profile_id) === Number(creator.id)
    );
  }

  function renderProfileMarkup(creator) {
    const safePortfolio = getSafeExternalUrl(creator.portfolio_url);
    const portfolioHtml = safePortfolio
      ? `<p style="margin: 0.75rem 0 0;"><a href="${escapeHtml(
          safePortfolio
        )}" target="_blank" rel="noopener noreferrer">View portfolio &rarr;</a></p>`
      : "";

    const showEditForm = isOwnProfile(creator);
    const editSection = showEditForm
      ? `
        <section class="card" aria-labelledby="edit-profile-heading">
          <h2 id="edit-profile-heading">Edit Your Profile</h2>
          <p class="muted" style="margin-top: 0;">
            Signed in as <strong>${escapeHtml(creator.handle)}</strong>.
          </p>
          <div id="edit-profile-feedback" class="callout" role="status" hidden style="margin-bottom: 1rem;"></div>
          <form id="edit-creator-form" class="form-grid" novalidate>
            <div class="field field--full">
              <label for="edit-avatar-file">Profile Photo</label>
              <div class="upload-box">
                <div class="upload-controls">
                  <span id="edit-avatar-preview-wrap">${renderAvatar(creator, "avatar--lg")}</span>
                  <div class="action-row">
                    <label class="btn btn--secondary btn--sm" for="edit-avatar-file" style="cursor: pointer;">
                      Upload photo
                    </label>
                    <input
                      id="edit-avatar-file"
                      class="upload-file-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                    />
                    <button id="edit-avatar-remove" class="btn btn--danger btn--sm" type="button" ${
                      isSafeImageUrl(creator.avatar_url) ? "" : "hidden"
                    }>
                      Remove
                    </button>
                  </div>
                </div>
                <span id="edit-avatar-status" class="muted">Square-cropped JPG, PNG, or WebP (auto-compressed)</span>
              </div>
              <span class="field-error" data-error-for="avatar_url"></span>
            </div>

            <div class="field">
              <label for="edit-platform">Platform</label>
              <select id="edit-platform" class="form-control" required>
                ${["instagram", "youtube", "tiktok", "blog", "other"]
                  .map(
                    (p) =>
                      `<option value="${p}" ${creator.platform === p ? "selected" : ""}>${formatLabel(p)}</option>`
                  )
                  .join("")}
              </select>
              <span class="field-error" data-error-for="platform"></span>
            </div>

            <div class="field">
              <label for="edit-niche">Niche</label>
              <input id="edit-niche" class="form-control" type="text" maxlength="60" required value="${escapeHtml(
                creator.niche
              )}" />
              <span class="field-error" data-error-for="niche"></span>
            </div>

            <div class="field">
              <label for="edit-followers">Follower count</label>
              <input id="edit-followers" class="form-control" type="number" min="0" step="1" required value="${escapeHtml(
                creator.follower_count
              )}" />
              <span class="field-error" data-error-for="follower_count"></span>
            </div>

            <div class="field">
              <label for="edit-engagement">Engagement rate (%)</label>
              <input id="edit-engagement" class="form-control" type="number" min="0" max="100" step="0.01" value="${escapeHtml(
                creator.engagement_rate ?? ""
              )}" />
              <span class="field-error" data-error-for="engagement_rate"></span>
            </div>

            <div class="field">
              <label for="edit-location">Location</label>
              <input id="edit-location" class="form-control" type="text" maxlength="100" value="${escapeHtml(
                creator.location ?? ""
              )}" />
              <span class="field-error" data-error-for="location"></span>
            </div>

            <div class="field">
              <label for="edit-portfolio">Portfolio URL</label>
              <input id="edit-portfolio" class="form-control" type="url" placeholder="https://..." value="${escapeHtml(
                creator.portfolio_url ?? ""
              )}" />
              <span class="field-error" data-error-for="portfolio_url"></span>
            </div>

            <div class="field field--full">
              <label for="edit-bio">Bio</label>
              <textarea id="edit-bio" class="form-control" maxlength="1000">${escapeHtml(
                creator.bio ?? ""
              )}</textarea>
              <span class="field-error" data-error-for="bio"></span>
            </div>

            <div class="field--full">
              <button id="save-profile-btn" class="btn btn--primary" type="submit">Save Changes</button>
            </div>
          </form>
        </section>
      `
      : "";

    const isIncomplete = !Number(creator.follower_count) || !String(creator.bio || "").trim();
    const ownerHiddenNotice =
      isOwner && isIncomplete
        ? `<div class="callout callout--muted" style="margin-bottom: 1rem;">
             Your profile is currently hidden from the public Creator Directory. Add a short <strong>bio</strong> and <strong>follower count</strong> below to appear in search results.
           </div>`
        : "";
    const detailTrustBadge = creator.is_demo
      ? `<span class="badge badge--demo">Demo profile</span>`
      : creator.email_verified
        ? `<span class="verified-tick" title="Verified email" aria-label="Verified creator">&#10003;</span>`
        : "";

    return `
      ${ownerHiddenNotice}
      <article class="card">
        <div class="campaign-card__top" style="margin-bottom: 0.75rem;">
          <div class="badge-group">
            <span class="badge badge--primary">${escapeHtml(formatLabel(creator.platform))}</span>
            <span class="badge badge--tier">${escapeHtml(formatTier(creator.tier))}</span>
            <span class="badge badge--neutral">${escapeHtml(formatLabel(creator.niche))}</span>
            ${detailTrustBadge}
          </div>
          <span class="muted">${escapeHtml(creator.location || "Remote")}</span>
        </div>

        <div class="creator-profile-head">
          ${renderAvatar(creator, "avatar--lg")}
          <div>
            <h1 style="margin: 0 0 0.25rem;">${escapeHtml(creator.display_name)}</h1>
            <p class="muted" style="margin: 0;">${escapeHtml(creator.handle)}</p>
          </div>
        </div>

        <p style="margin-top: 0;">${escapeHtml(creator.bio || "No bio added yet.")}</p>
        ${portfolioHtml}

        <div class="stat-grid">
          <div class="stat-box">
            <div class="stat-box__label">Followers</div>
            <div class="stat-box__value">${escapeHtml(formatFollowers(creator.follower_count))}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">Engagement</div>
            <div class="stat-box__value">${escapeHtml(formatEngagement(creator.engagement_rate))}</div>
            <div class="muted" style="font-size: 0.72rem; margin-top: 0.15rem;">Self-reported</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">Applications</div>
            <div class="stat-box__value">${Number(creator.application_count) || 0}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">Accepted</div>
            <div class="stat-box__value">${Number(creator.accepted_count) || 0}</div>
          </div>
        </div>
      </article>

      ${editSection}
    `;
  }

  function clearFieldErrors(form) {
    form.querySelectorAll(".field-error").forEach((el) => {
      el.textContent = "";
    });
  }

  function showFieldErrors(form, details) {
    if (!details || typeof details !== "object") return;
    Object.entries(details).forEach(([field, message]) => {
      const target = form.querySelector(`[data-error-for="${field}"]`);
      if (target) target.textContent = String(message);
    });
  }

  function validateProfileForm(values) {
    const errors = {};
    if (!values.niche) errors.niche = "Niche is required.";
    if (!Number.isInteger(values.follower_count) || values.follower_count < 0) {
      errors.follower_count = "Enter a whole number of 0 or more.";
    }
    if (
      values.engagement_rate !== null &&
      (!Number.isFinite(values.engagement_rate) ||
        values.engagement_rate < 0 ||
        values.engagement_rate > 100)
    ) {
      errors.engagement_rate = "Enter a percentage between 0 and 100.";
    }
    if (values.portfolio_url && !getSafeExternalUrl(values.portfolio_url)) {
      errors.portfolio_url = "Portfolio URL must start with http:// or https://.";
    }
    return errors;
  }

  function attachEditFormHandler(creator) {
    const form = document.getElementById("edit-creator-form");
    const feedbackEl = document.getElementById("edit-profile-feedback");
    const saveBtn = document.getElementById("save-profile-btn");
    if (!form || !feedbackEl || !saveBtn) return;

    let pendingAvatarUrl = creator.avatar_url || null;
    const avatarInput = document.getElementById("edit-avatar-file");
    const avatarRemoveBtn = document.getElementById("edit-avatar-remove");
    const avatarPreviewWrap = document.getElementById("edit-avatar-preview-wrap");
    const avatarStatusEl = document.getElementById("edit-avatar-status");
    const avatarErrorEl = form.querySelector('[data-error-for="avatar_url"]');

    if (avatarInput && avatarPreviewWrap && avatarStatusEl && avatarRemoveBtn) {
      avatarInput.addEventListener("change", async () => {
        const file = avatarInput.files && avatarInput.files[0];
        if (!file) return;
        if (avatarErrorEl) avatarErrorEl.textContent = "";
        avatarStatusEl.textContent = "Optimizing profile photo...";

        try {
          const dataUrl = await compressImageFile(file, {
            maxWidth: 360,
            maxHeight: 360,
            squareCrop: true,
            quality: 0.82,
          });
          pendingAvatarUrl = dataUrl;
          avatarPreviewWrap.innerHTML = `<img class="avatar avatar--lg" src="${escapeHtml(
            dataUrl
          )}" alt="Profile preview" />`;
          avatarRemoveBtn.hidden = false;
          avatarStatusEl.textContent = `Ready to save: ${file.name}`;
        } catch (err) {
          avatarInput.value = "";
          if (avatarErrorEl) avatarErrorEl.textContent = err.message;
          avatarStatusEl.textContent = "Square-cropped JPG, PNG, or WebP (auto-compressed)";
        }
      });

      avatarRemoveBtn.addEventListener("click", () => {
        pendingAvatarUrl = null;
        avatarInput.value = "";
        avatarPreviewWrap.innerHTML = `<span class="avatar avatar--lg" aria-hidden="true">${escapeHtml(
          getInitials(creator.display_name)
        )}</span>`;
        avatarRemoveBtn.hidden = true;
        avatarStatusEl.textContent = "Photo removed — click Save Changes to apply.";
      });
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      feedbackEl.hidden = true;

      const rawFollowers = document.getElementById("edit-followers").value.trim();
      const rawEngagement = document.getElementById("edit-engagement").value.trim();
      const payload = {
        platform: document.getElementById("edit-platform").value.trim(),
        niche: document.getElementById("edit-niche").value.trim(),
        follower_count: rawFollowers === "" ? NaN : Number(rawFollowers),
        engagement_rate: rawEngagement === "" ? null : Number(rawEngagement),
        location: document.getElementById("edit-location").value.trim(),
        portfolio_url: document.getElementById("edit-portfolio").value.trim(),
        bio: document.getElementById("edit-bio").value.trim(),
        avatar_url: pendingAvatarUrl,
      };

      const clientErrors = validateProfileForm(payload);
      if (Object.keys(clientErrors).length > 0) {
        showFieldErrors(form, clientErrors);
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = "Please fix the highlighted fields.";
        feedbackEl.hidden = false;
        return;
      }

      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";

      try {
        const data = await window.CreatorBridgeAPI.updateCreator(creator.id, payload);
        const activeUser = getCurrentUser();
        if (activeUser && Number(activeUser.creator_profile_id) === Number(data.creator.id)) {
          updateCurrentUser({ ...activeUser, avatar_url: data.creator.avatar_url });
        }
        renderDetail(data.creator, "Profile updated successfully!");
      } catch (error) {
        showFieldErrors(form, error.details);
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = error.message;
        feedbackEl.hidden = false;
        saveBtn.disabled = false;
        saveBtn.textContent = "Save Changes";
      }
    });
  }

  let currentCreator = null;

  function renderDetail(creator, successMessage = "") {
    currentCreator = creator;
    const contentEl = document.getElementById("creator-detail-content");
    const stateEl = document.getElementById("creator-detail-state");

    document.title = `${creator.display_name} (${creator.handle}) — CreatorBridge`;
    contentEl.innerHTML = renderProfileMarkup(creator);
    stateEl.hidden = true;
    contentEl.hidden = false;

    if (successMessage) {
      const feedbackEl = document.getElementById("edit-profile-feedback");
      if (feedbackEl) {
        feedbackEl.className = "callout callout--success";
        feedbackEl.textContent = successMessage;
        feedbackEl.hidden = false;
      }
    }

    attachEditFormHandler(creator);
  }

  async function initDetailView(rawId) {
    document.getElementById("creator-detail-view").hidden = false;
    const stateEl = document.getElementById("creator-detail-state");

    if (!/^\d+$/.test(rawId) || Number(rawId) <= 0) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = "Invalid creator ID in URL.";
      return;
    }

    try {
      const data = await window.CreatorBridgeAPI.getCreator(rawId);
      if (!data || !data.creator) {
        stateEl.className = "callout callout--error";
        stateEl.textContent = "Creator profile not found.";
        return;
      }
      await authReady;
      renderDetail(data.creator);
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
    }

    window.addEventListener("auth:change", () => {
      if (currentCreator) {
        renderDetail(currentCreator);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    const creatorId = params.get("id");
    if (creatorId !== null) {
      initDetailView(creatorId);
    } else {
      initDirectoryView();
    }
  });
})();
