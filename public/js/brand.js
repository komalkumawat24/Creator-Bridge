/* CreatorBridge — Brand Workspace Page (public/pages/brand.html) */

(function () {
  "use strict";

  const {
    escapeHtml,
    isSafeImageUrl,
    compressImageFile,
    formatCurrencyCents,
    getCurrentUser,
    authReady,
  } = window.CreatorBridgeApp;

  let uploadedCampaignImageDataUrl = "";

  function statusBadgeClass(status) {
    if (status === "open" || status === "accepted") return "badge badge--success";
    if (status === "draft" || status === "shortlisted" || status === "pending") {
      return "badge badge--warning";
    }
    if (status === "rejected") return "badge badge--danger";
    return "badge badge--neutral";
  }

  function formatFollowers(count) {
    const numeric = Number(count) || 0;
    if (numeric >= 1000000) return `${(numeric / 1000000).toFixed(1)}M`;
    if (numeric >= 1000) return `${(numeric / 1000).toFixed(1)}K`;
    return String(numeric);
  }

  function formatLabel(value) {
    if (!value) return "—";
    return value.charAt(0).toUpperCase() + value.slice(1);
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

  function validateCampaignForm(values) {
    const errors = {};
    if (values.title.length < 5) {
      errors.title = "Title must be at least 5 characters.";
    }
    if (!values.niche) {
      errors.niche = "Niche is required.";
    }
    if (!values.budget_inr || !/^\d+(\.\d{1,2})?$/.test(values.budget_inr) || Number(values.budget_inr) <= 0) {
      errors.budget_inr = "Enter a positive budget in INR (max 2 decimal places).";
    }
    if (values.deliverables.length < 3) {
      errors.deliverables = "Describe deliverables (at least 3 characters).";
    }
    if (values.description.length < 15) {
      errors.description = "Description must be at least 15 characters.";
    }
    return errors;
  }

  function getSafeImageUrl(rawUrl) {
    return isSafeImageUrl(rawUrl) ? rawUrl : null;
  }

  function collabBadgeMeta(collabType) {
    if (collabType === "barter") return { cls: "badge badge--barter", label: "Barter" };
    if (collabType === "hybrid") return { cls: "badge badge--hybrid", label: "Paid + Barter" };
    return { cls: "badge badge--paid", label: "Paid" };
  }

  function renderBrandCampaignCard(campaign) {
    const id = encodeURIComponent(campaign.id);
    const budget = escapeHtml(
      formatCurrencyCents(campaign.budget_cents, campaign.currency)
    );
    const deadline = campaign.deadline ? escapeHtml(campaign.deadline) : "Flexible";
    const appCount = Number(campaign.application_count) || 0;
    const appLabel = appCount === 1 ? "1 application" : `${appCount} applications`;
    const collab = collabBadgeMeta(campaign.collab_type);
    const safeImg = getSafeImageUrl(campaign.image_url);
    const mediaHtml = safeImg
      ? `<a class="campaign-card__media" href="/pages/campaign.html?id=${id}">
           <img class="campaign-card__img" src="${escapeHtml(safeImg)}" alt="${escapeHtml(
             campaign.title
           )}" loading="lazy" />
         </a>`
      : `<a class="campaign-card__media" href="/pages/campaign.html?id=${id}">
           <div class="campaign-card__placeholder">${escapeHtml(formatLabel(campaign.niche))}</div>
         </a>`;

    const toggleAction =
      campaign.status === "open"
        ? `<button class="btn btn--secondary btn--sm" type="button" data-campaign-action="status" data-campaign-id="${campaign.id}" data-next-status="closed">Close</button>`
        : `<button class="btn btn--secondary btn--sm" type="button" data-campaign-action="status" data-campaign-id="${campaign.id}" data-next-status="open">${campaign.status === "draft" ? "Publish" : "Reopen"}</button>`;

    return `
      <article class="campaign-card">
        ${mediaHtml}
        <div class="campaign-card__body">
          <div class="campaign-card__top">
            <div class="badge-group">
              <span class="badge badge--primary">${escapeHtml(formatLabel(campaign.platform))}</span>
              <span class="${collab.cls}">${collab.label}</span>
              <span class="badge badge--neutral">${escapeHtml(formatLabel(campaign.niche))}</span>
            </div>
            <span class="${statusBadgeClass(campaign.status)}">${escapeHtml(
              formatLabel(campaign.status)
            )}</span>
          </div>

          <h3 class="campaign-card__title">
            <a href="/pages/campaign.html?id=${id}">${escapeHtml(campaign.title)}</a>
          </h3>

          <div class="campaign-card__meta">
            <span>Deadline: <strong>${deadline}</strong></span>
            <span>${escapeHtml(appLabel)}</span>
          </div>

          <div class="campaign-card__footer" style="flex-wrap: wrap;">
            <span class="campaign-card__budget">${budget}</span>
            <div class="action-row">
              <a class="btn btn--secondary btn--sm" href="/pages/campaign.html?id=${id}">View</a>
              ${toggleAction}
              <button class="btn btn--danger btn--sm" type="button" data-campaign-action="delete" data-campaign-id="${campaign.id}" data-campaign-title="${escapeHtml(campaign.title)}">Delete</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  async function loadBrandCampaigns(brandId) {
    const gridEl = document.getElementById("brand-campaigns-grid");
    const stateEl = document.getElementById("brand-campaigns-state");
    const countEl = document.getElementById("brand-campaign-count");

    gridEl.innerHTML = "";
    stateEl.className = "callout callout--muted";
    stateEl.textContent = "Loading your campaigns...";
    stateEl.hidden = false;
    countEl.textContent = "";

    try {
      const data = await window.CreatorBridgeAPI.getCampaigns({
        status: "all",
        brand_profile_id: brandId,
      });
      const campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];

      countEl.textContent =
        campaigns.length === 1 ? "1 campaign" : `${campaigns.length} campaigns`;

      if (campaigns.length === 0) {
        stateEl.textContent = "No campaigns yet. Use the form above to publish your first one!";
        stateEl.hidden = false;
        return;
      }

      stateEl.hidden = true;
      gridEl.innerHTML = campaigns.map(renderBrandCampaignCard).join("");

      gridEl.querySelectorAll('[data-campaign-action="status"]').forEach((btn) => {
        btn.addEventListener("click", async () => {
          const cid = btn.getAttribute("data-campaign-id");
          const nextStatus = btn.getAttribute("data-next-status");
          btn.disabled = true;
          try {
            await window.CreatorBridgeAPI.updateCampaign(cid, { status: nextStatus });
            await loadBrandCampaigns(brandId);
          } catch (error) {
            stateEl.className = "callout callout--error";
            stateEl.textContent = error.message;
            stateEl.hidden = false;
            btn.disabled = false;
          }
        });
      });

      gridEl.querySelectorAll('[data-campaign-action="delete"]').forEach((btn) => {
        btn.addEventListener("click", async () => {
          const cid = btn.getAttribute("data-campaign-id");
          const title = btn.getAttribute("data-campaign-title") || "this campaign";
          if (!window.confirm(`Delete "${title}" and its applications?`)) return;
          btn.disabled = true;
          try {
            await window.CreatorBridgeAPI.deleteCampaign(cid);
            await loadBrandCampaigns(brandId);
            await loadBrandApplications(brandId);
          } catch (error) {
            stateEl.className = "callout callout--error";
            stateEl.textContent = error.message;
            stateEl.hidden = false;
            btn.disabled = false;
          }
        });
      });
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
      stateEl.hidden = false;
    }
  }

  function renderReviewActions(status, appId) {
    if (status === "pending") {
      return `
        <button class="btn btn--secondary btn--sm" type="button" data-app-id="${appId}" data-next-status="shortlisted">Shortlist</button>
        <button class="btn btn--primary btn--sm" type="button" data-app-id="${appId}" data-next-status="accepted">Accept</button>
        <button class="btn btn--danger btn--sm" type="button" data-app-id="${appId}" data-next-status="rejected">Reject</button>
      `;
    }
    if (status === "shortlisted") {
      return `
        <button class="btn btn--primary btn--sm" type="button" data-app-id="${appId}" data-next-status="accepted">Accept</button>
        <button class="btn btn--danger btn--sm" type="button" data-app-id="${appId}" data-next-status="rejected">Reject</button>
      `;
    }
    return `<span class="muted">Final status (${escapeHtml(formatLabel(status))}) — no further actions.</span>`;
  }

  async function loadBrandApplications(brandId) {
    const listEl = document.getElementById("brand-apps-list");
    const stateEl = document.getElementById("brand-apps-state");
    const feedbackEl = document.getElementById("brand-apps-feedback");
    const statusFilterEl = document.getElementById("brand-app-status-filter");
    if (!listEl || !stateEl || !statusFilterEl) return;

    const statusFilter = statusFilterEl.value.trim();
    listEl.innerHTML = "";
    stateEl.className = "callout callout--muted";
    stateEl.textContent = "Loading applications...";
    stateEl.hidden = false;

    try {
      const data = await window.CreatorBridgeAPI.getApplications({
        status: statusFilter,
      });
      const applications = Array.isArray(data.applications) ? data.applications : [];

      if (applications.length === 0) {
        stateEl.textContent = "No applications match this filter yet.";
        stateEl.hidden = false;
        return;
      }

      stateEl.hidden = true;
      listEl.innerHTML = applications
        .map((app) => {
          const campaignUrl = `/pages/campaign.html?id=${encodeURIComponent(app.campaign_id)}`;
          const creatorUrl = `/pages/creator.html?id=${encodeURIComponent(app.creator_profile_id)}`;
          const isFinal = !["pending", "shortlisted"].includes(app.status);
          const engagement =
            app.engagement_rate !== null && app.engagement_rate !== undefined
              ? `${Number(app.engagement_rate).toFixed(2)}%`
              : "—";

          return `
            <article class="application-item">
              <div class="application-item__header">
                <div>
                  <p class="application-item__title">
                    <a href="${creatorUrl}">${escapeHtml(app.creator_display_name)} (${escapeHtml(
                      app.creator_handle
                    )})</a>
                  </p>
                  <span class="muted">
                    Campaign: <a href="${campaignUrl}">${escapeHtml(app.campaign_title)}</a> ·
                    ${escapeHtml(formatFollowers(app.follower_count))} followers (${escapeHtml(
                      engagement
                    )}) ·
                    Rate: <strong>${escapeHtml(
                      formatCurrencyCents(app.proposed_rate_cents, app.campaign_currency)
                    )}</strong>
                  </span>
                </div>
                <span class="${statusBadgeClass(app.status)}">${escapeHtml(
                  formatLabel(app.status)
                )}</span>
              </div>

              <p class="application-item__pitch">${escapeHtml(app.pitch)}</p>

              ${
                isFinal
                  ? app.brand_notes
                    ? `<p class="muted" style="margin: 0;"><strong>Notes:</strong> ${escapeHtml(
                        app.brand_notes
                      )}</p>`
                    : ""
                  : `<div class="field">
                       <label for="notes-${app.id}">Reviewer Notes (optional)</label>
                       <input id="notes-${app.id}" class="form-control" type="text" maxlength="1000" value="${escapeHtml(
                         app.brand_notes || ""
                       )}" placeholder="Add a short note for this decision..." />
                     </div>`
              }

              <div class="action-row">
                ${renderReviewActions(app.status, app.id)}
              </div>
            </article>
          `;
        })
        .join("");

      listEl.querySelectorAll("[data-next-status]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const appId = btn.getAttribute("data-app-id");
          const nextStatus = btn.getAttribute("data-next-status");
          const notesInput = document.getElementById(`notes-${appId}`);
          const brandNotes = notesInput ? notesInput.value.trim() : undefined;

          feedbackEl.hidden = true;
          btn.disabled = true;

          try {
            await window.CreatorBridgeAPI.updateApplicationStatus(appId, {
              status: nextStatus,
              brand_notes: brandNotes,
            });
            feedbackEl.className = "callout callout--success";
            feedbackEl.textContent = `Application marked as ${formatLabel(nextStatus)}.`;
            feedbackEl.hidden = false;
            loadBrandApplications(brandId);
          } catch (error) {
            feedbackEl.className = "callout callout--error";
            feedbackEl.textContent = error.message;
            feedbackEl.hidden = false;
            btn.disabled = false;
          }
        });
      });
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
      stateEl.hidden = false;
    }
  }

  function syncWorkspaceWithAuth() {
    const noticeEl = document.getElementById("brand-role-notice");
    const contentEl = document.getElementById("brand-workspace-content");
    const ownerEl = document.getElementById("brand-form-owner");
    const feedbackEl = document.getElementById("brand-apps-feedback");
    const user = getCurrentUser();

    if (feedbackEl) feedbackEl.hidden = true;

    if (!user) {
      noticeEl.innerHTML = `
        Please <a href="/pages/login.html?next=%2Fpages%2Fbrand.html"><strong>log in</strong></a>
        or <a href="/pages/signup.html?next=%2Fpages%2Fbrand.html"><strong>create a Brand account</strong></a>
        to publish campaigns and review applications.
      `;
      noticeEl.hidden = false;
      contentEl.hidden = true;
      return;
    }

    if (user.role !== "brand") {
      noticeEl.innerHTML = `
        You are signed in as a <strong>Creator</strong> (${escapeHtml(user.handle || user.display_name)}).
        To publish campaigns, log out and sign in with a <strong>Brand account</strong>.
      `;
      noticeEl.hidden = false;
      contentEl.hidden = true;
      return;
    }

    noticeEl.hidden = true;
    contentEl.hidden = false;
    ownerEl.textContent = user.company_name || user.display_name;
    loadBrandCampaigns(user.brand_profile_id);
    loadBrandApplications(user.brand_profile_id);
  }

  function initCampaignImageUploader() {
    const fileInput = document.getElementById("campaign-image-file");
    const urlInput = document.getElementById("campaign-image");
    const previewEl = document.getElementById("campaign-image-preview");
    const removeBtn = document.getElementById("campaign-image-remove");
    const statusEl = document.getElementById("campaign-image-status");
    const errorEl = document.querySelector('[data-error-for="image_url"]');
    if (!fileInput || !previewEl || !removeBtn || !statusEl) return;

    function clearUpload() {
      uploadedCampaignImageDataUrl = "";
      fileInput.value = "";
      previewEl.src = "";
      previewEl.hidden = true;
      removeBtn.hidden = true;
      statusEl.textContent = "JPG, PNG, or WebP (auto-compressed)";
    }

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (errorEl) errorEl.textContent = "";
      statusEl.textContent = "Optimizing image...";

      try {
        const dataUrl = await compressImageFile(file, {
          maxWidth: 1000,
          maxHeight: 625,
          quality: 0.82,
        });
        uploadedCampaignImageDataUrl = dataUrl;
        if (urlInput) urlInput.value = "";
        previewEl.src = dataUrl;
        previewEl.hidden = false;
        removeBtn.hidden = false;
        statusEl.textContent = `Ready: ${file.name}`;
      } catch (err) {
        clearUpload();
        if (errorEl) errorEl.textContent = err.message;
      }
    });

    if (urlInput) {
      urlInput.addEventListener("input", () => {
        const val = urlInput.value.trim();
        if (val) {
          uploadedCampaignImageDataUrl = "";
          fileInput.value = "";
          if (isSafeImageUrl(val)) {
            previewEl.src = val;
            previewEl.hidden = false;
            removeBtn.hidden = false;
            statusEl.textContent = "Using image URL";
          }
        } else if (!uploadedCampaignImageDataUrl) {
          previewEl.hidden = true;
          removeBtn.hidden = true;
          statusEl.textContent = "JPG, PNG, or WebP (auto-compressed)";
        }
      });
    }

    removeBtn.addEventListener("click", () => {
      if (urlInput) urlInput.value = "";
      clearUpload();
    });

    return clearUpload;
  }

  function initCreateCampaignForm(clearImageUpload) {
    const form = document.getElementById("create-campaign-form");
    const feedbackEl = document.getElementById("create-campaign-feedback");
    const submitBtn = document.getElementById("create-campaign-btn");
    if (!form) return;

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      feedbackEl.hidden = true;

      const user = getCurrentUser();
      if (!user || user.role !== "brand") {
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = "Log in with a Brand account first.";
        feedbackEl.hidden = false;
        return;
      }

      const payload = {
        title: document.getElementById("campaign-title").value.trim(),
        platform: document.getElementById("campaign-platform").value.trim(),
        niche: document.getElementById("campaign-niche").value.trim(),
        budget_inr: document.getElementById("campaign-budget").value.trim(),
        collab_type: document.getElementById("campaign-collab-type").value.trim(),
        image_url:
          uploadedCampaignImageDataUrl ||
          document.getElementById("campaign-image").value.trim(),
        deadline: document.getElementById("campaign-deadline").value.trim(),
        status: document.getElementById("campaign-status").value.trim(),
        deliverables: document.getElementById("campaign-deliverables").value.trim(),
        description: document.getElementById("campaign-description").value.trim(),
      };

      const clientErrors = validateCampaignForm(payload);
      if (Object.keys(clientErrors).length > 0) {
        showFieldErrors(form, clientErrors);
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = "Please fix the highlighted fields.";
        feedbackEl.hidden = false;
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = "Publishing...";

      try {
        const data = await window.CreatorBridgeAPI.createCampaign(payload);
        const created = data.campaign;
        form.reset();
        if (clearImageUpload) clearImageUpload();

        const detailUrl = `/pages/campaign.html?id=${encodeURIComponent(created.id)}`;
        feedbackEl.className = "callout callout--success";
        feedbackEl.innerHTML = `Campaign <strong>${escapeHtml(
          created.title
        )}</strong> created! <a href="${detailUrl}">View campaign &rarr;</a>`;
        feedbackEl.hidden = false;

        loadBrandCampaigns(user.brand_profile_id);
      } catch (error) {
        showFieldErrors(form, error.details);
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = error.message;
        feedbackEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Publish Campaign";
      }
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const clearImageUpload = initCampaignImageUploader();
    initCreateCampaignForm(clearImageUpload);
    const statusFilterEl = document.getElementById("brand-app-status-filter");
    if (statusFilterEl) {
      statusFilterEl.addEventListener("change", () => {
        const user = getCurrentUser();
        if (user && user.role === "brand") {
          loadBrandApplications(user.brand_profile_id);
        }
      });
    }
    await authReady;
    syncWorkspaceWithAuth();
    window.addEventListener("auth:change", syncWorkspaceWithAuth);
  });
})();
