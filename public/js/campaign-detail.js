/* CreatorBridge — Campaign Detail Page (public/pages/campaign.html) */

(function () {
  "use strict";

  const { escapeHtml, formatCurrencyCents, getCurrentUser, authReady } =
    window.CreatorBridgeApp;

  let currentCampaign = null;

  function statusBadgeClass(status) {
    if (status === "open" || status === "accepted") return "badge badge--success";
    if (status === "draft" || status === "shortlisted" || status === "pending") {
      return "badge badge--warning";
    }
    if (status === "rejected") return "badge badge--danger";
    return "badge badge--neutral";
  }

  function formatLabel(value) {
    if (!value) return "—";
    return value.charAt(0).toUpperCase() + value.slice(1);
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

  function renderCampaignDetail(campaign) {
    const budget = escapeHtml(
      formatCurrencyCents(campaign.budget_cents, campaign.currency)
    );
    const deadline = campaign.deadline ? escapeHtml(campaign.deadline) : "Flexible";
    const appCount = Number(campaign.application_count) || 0;
    const appLabel = appCount === 1 ? "1 application" : `${appCount} applications`;
    const safeWebsite = getSafeExternalUrl(campaign.website_url);

    const websiteMarkup = safeWebsite
      ? `<p style="margin: 0.75rem 0 0;"><a href="${escapeHtml(
          safeWebsite
        )}" target="_blank" rel="noopener noreferrer">Visit brand website &rarr;</a></p>`
      : "";

    const brandDesc = campaign.brand_description
      ? `<p class="muted" style="margin: 0.5rem 0 0;">${escapeHtml(
          campaign.brand_description
        )}</p>`
      : "";

    const rawImg = campaign.image_url || "";
    const safeImg = window.CreatorBridgeApp.isSafeImageUrl(rawImg) ? rawImg : null;
    const heroImgHtml = safeImg
      ? `<img class="detail-hero-media" src="${escapeHtml(safeImg)}" alt="${escapeHtml(
          campaign.title
        )}" />`
      : "";

    const collabType = campaign.collab_type || "paid";
    const collabLabel =
      collabType === "barter"
        ? "Barter"
        : collabType === "hybrid"
          ? "Paid + Barter"
          : "Paid";
    const collabClass =
      collabType === "barter"
        ? "badge badge--barter"
        : collabType === "hybrid"
          ? "badge badge--hybrid"
          : "badge badge--paid";

    return `
      <div class="section-stack">
        <article class="card">
          ${heroImgHtml}
          <div class="campaign-card__top" style="margin-bottom: 0.75rem;">
            <div class="badge-group">
              <span class="badge badge--primary">${escapeHtml(
                formatLabel(campaign.platform)
              )}</span>
              <span class="${collabClass}">${collabLabel}</span>
              <span class="badge badge--neutral">${escapeHtml(
                formatLabel(campaign.niche)
              )}</span>
            </div>
            <span class="${statusBadgeClass(campaign.status)}">${escapeHtml(
              formatLabel(campaign.status)
            )}</span>
          </div>

          <h1 style="margin: 0 0 0.5rem;">${escapeHtml(campaign.title)}</h1>
          <p class="muted" style="margin: 0 0 1rem;">
            Posted by <strong>${escapeHtml(campaign.company_name)}</strong>
            ${
              campaign.is_demo
                ? '<span class="badge badge--demo" style="margin-left: 0.35rem;">Demo listing</span>'
                : campaign.brand_email_verified
                  ? '<span class="verified-tick" title="Verified brand email" aria-label="Verified brand" style="margin-left: 0.25rem;">&#10003;</span>'
                  : ""
            }
          </p>

          <h2 style="font-size: 1.05rem; margin-bottom: 0.35rem;">Campaign Brief</h2>
          <p style="margin-top: 0;">${escapeHtml(campaign.description)}</p>

          <h2 style="font-size: 1.05rem; margin-bottom: 0.35rem;">Deliverables</h2>
          <p style="margin-top: 0;">${escapeHtml(campaign.deliverables)}</p>

          <dl class="detail-meta-list">
            <div class="detail-meta-item">
              <dt>Budget (per campaign)</dt>
              <dd>${budget}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>Deadline</dt>
              <dd>${deadline}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>Applications</dt>
              <dd id="detail-app-count">${escapeHtml(appLabel)}</dd>
            </div>
          </dl>
        </article>

        <section class="card" aria-labelledby="apply-heading">
          <h2 id="apply-heading">Apply to This Campaign</h2>
          <div id="apply-panel">Loading application status...</div>
        </section>
      </div>

      <aside class="card" aria-labelledby="brand-heading">
        <h2 id="brand-heading" style="font-size: 1.1rem;">About the Brand</h2>
        <p style="margin: 0; font-weight: 700;">${escapeHtml(campaign.company_name)}</p>
        <p class="muted" style="margin: 0.2rem 0 0;">${escapeHtml(campaign.industry)}</p>
        ${brandDesc}
        ${websiteMarkup}
      </aside>
    `;
  }

  function renderExistingApplication(app, persona) {
    const canWithdraw = app.status === "pending" || app.status === "shortlisted";
    const notesHtml = app.brand_notes
      ? `<p class="muted" style="margin: 0;"><strong>Brand notes:</strong> ${escapeHtml(
          app.brand_notes
        )}</p>`
      : "";

    return `
      <div id="apply-feedback" class="callout" role="status" hidden style="margin-bottom: 0.85rem;"></div>
      <div class="application-item">
        <div class="application-item__header">
          <div>
            <p class="application-item__title">Your Application</p>
            <span class="muted">Proposed rate: <strong>${escapeHtml(
              formatCurrencyCents(app.proposed_rate_cents, currentCampaign.currency)
            )}</strong></span>
          </div>
          <span class="${statusBadgeClass(app.status)}">${escapeHtml(
            formatLabel(app.status)
          )}</span>
        </div>
        <p class="application-item__pitch">${escapeHtml(app.pitch)}</p>
        ${notesHtml}
        ${
          canWithdraw
            ? `<div class="action-row">
                 <button id="withdraw-app-btn" class="btn btn--danger btn--sm" type="button">
                   Withdraw Application
                 </button>
                 <a class="muted" href="/pages/creator.html">View all my applications &rarr;</a>
               </div>`
            : `<a class="muted" href="/pages/creator.html">View all my applications &rarr;</a>`
        }
      </div>
    `;
  }

  function renderApplyForm(user) {
    const label = user.handle ? `${user.display_name} (${user.handle})` : user.display_name;
    return `
      <p class="muted" style="margin-top: 0;">
        Applying as <strong>${escapeHtml(label)}</strong>.
      </p>
      <div id="apply-feedback" class="callout" role="status" hidden style="margin-bottom: 0.85rem;"></div>
      <form id="apply-campaign-form" class="form-grid" novalidate>
        <div class="field">
          <label for="apply-rate">Proposed Rate (INR ₹)</label>
          <input
            id="apply-rate"
            class="form-control"
            type="number"
            min="1"
            step="0.01"
            placeholder="e.g. 15000"
            required
          />
          <span class="field-error" data-error-for="proposed_rate_inr"></span>
        </div>

        <div class="field field--full">
          <label for="apply-pitch">Your Pitch</label>
          <textarea
            id="apply-pitch"
            class="form-control"
            maxlength="1500"
            placeholder="Explain why your audience is a great fit and how you'd approach the deliverables..."
            required
          ></textarea>
          <span class="field-error" data-error-for="pitch"></span>
        </div>

        <div class="field--full">
          <button id="submit-application-btn" class="btn btn--primary" type="submit">
            Submit Application
          </button>
        </div>
      </form>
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

  async function refreshCampaignHeaderCount() {
    if (!currentCampaign) return;
    try {
      const data = await window.CreatorBridgeAPI.getCampaign(currentCampaign.id);
      if (data && data.campaign) {
        currentCampaign = data.campaign;
        const countEl = document.getElementById("detail-app-count");
        if (countEl) {
          const count = Number(currentCampaign.application_count) || 0;
          countEl.textContent =
            count === 1 ? "1 application" : `${count} applications`;
        }
      }
    } catch (_err) {
      // Non-fatal UI refresh; ignore silently.
    }
  }

  async function syncApplyPanel(successMessage = "") {
    const panelEl = document.getElementById("apply-panel");
    if (!panelEl || !currentCampaign) return;

    const user = getCurrentUser();
    if (!user) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      panelEl.innerHTML = `
        <div class="callout callout--muted">
          <a href="/pages/login.html?next=${next}"><strong>Log in</strong></a>
          or <a href="/pages/signup.html?next=${next}"><strong>sign up as a Creator</strong></a>
          to apply to this campaign.
        </div>
      `;
      return;
    }

    if (user.role !== "creator") {
      panelEl.innerHTML = `
        <div class="callout callout--muted">
          You are signed in as a <strong>Brand</strong>. Visit
          <a href="/pages/brand.html">Brand Workspace</a> to manage your campaigns and review applications.
        </div>
      `;
      return;
    }

    try {
      const data = await window.CreatorBridgeAPI.getApplications({
        campaign_id: currentCampaign.id,
      });
      const existing =
        Array.isArray(data.applications) && data.applications.length > 0
          ? data.applications[0]
          : null;

      if (existing) {
        panelEl.innerHTML = renderExistingApplication(existing, user);
        if (successMessage) {
          const fb = document.getElementById("apply-feedback");
          fb.className = "callout callout--success";
          fb.textContent = successMessage;
          fb.hidden = false;
        }
        const withdrawBtn = document.getElementById("withdraw-app-btn");
        if (withdrawBtn) {
          withdrawBtn.addEventListener("click", async () => {
            withdrawBtn.disabled = true;
            withdrawBtn.textContent = "Withdrawing...";
            try {
              await window.CreatorBridgeAPI.updateApplicationStatus(existing.id, {
                status: "withdrawn",
              });
              syncApplyPanel("Application withdrawn.");
            } catch (error) {
              const fb = document.getElementById("apply-feedback");
              fb.className = "callout callout--error";
              fb.textContent = error.message;
              fb.hidden = false;
              withdrawBtn.disabled = false;
              withdrawBtn.textContent = "Withdraw Application";
            }
          });
        }
        return;
      }

      if (currentCampaign.status !== "open") {
        panelEl.innerHTML = `
          <div class="callout callout--muted">
            This campaign is currently <strong>${escapeHtml(
              formatLabel(currentCampaign.status)
            )}</strong> and is not accepting new applications.
          </div>
        `;
        return;
      }

      panelEl.innerHTML = renderApplyForm(user);
      const form = document.getElementById("apply-campaign-form");
      const feedbackEl = document.getElementById("apply-feedback");
      const submitBtn = document.getElementById("submit-application-btn");

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearFieldErrors(form);
        feedbackEl.hidden = true;

        const proposedRate = document.getElementById("apply-rate").value.trim();
        const pitch = document.getElementById("apply-pitch").value.trim();

        const clientErrors = {};
        if (
          !proposedRate ||
          !/^\d+(\.\d{1,2})?$/.test(proposedRate) ||
          Number(proposedRate) <= 0
        ) {
          clientErrors.proposed_rate_inr =
            "Enter a positive rate in INR (max 2 decimal places).";
        }
        if (pitch.length < 15) {
          clientErrors.pitch = "Pitch must be at least 15 characters.";
        }

        if (Object.keys(clientErrors).length > 0) {
          showFieldErrors(form, clientErrors);
          feedbackEl.className = "callout callout--error";
          feedbackEl.textContent = "Please fix the highlighted fields.";
          feedbackEl.hidden = false;
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = "Submitting...";

        try {
          await window.CreatorBridgeAPI.createApplication({
            campaign_id: currentCampaign.id,
            proposed_rate_inr: proposedRate,
            pitch,
          });
          await refreshCampaignHeaderCount();
          syncApplyPanel("Application submitted! Track its status in Creators -> My Applications.");
        } catch (error) {
          showFieldErrors(form, error.details);
          feedbackEl.className = "callout callout--error";
          feedbackEl.textContent = error.message;
          feedbackEl.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = "Submit Application";
        }
      });
    } catch (error) {
      panelEl.innerHTML = `<div class="callout callout--error">${escapeHtml(
        error.message
      )}</div>`;
    }
  }

  async function initCampaignDetailPage() {
    const stateEl = document.getElementById("detail-state");
    const contentEl = document.getElementById("detail-content");
    if (!stateEl || !contentEl) return;

    const params = new URLSearchParams(window.location.search);
    const rawId = params.get("id");

    if (!rawId || !/^\d+$/.test(rawId) || Number(rawId) <= 0) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = "Missing or invalid campaign ID in URL.";
      return;
    }

    try {
      const data = await window.CreatorBridgeAPI.getCampaign(rawId);
      const campaign = data && data.campaign;

      if (!campaign) {
        stateEl.className = "callout callout--error";
        stateEl.textContent = "Campaign not found.";
        return;
      }

      currentCampaign = campaign;
      document.title = `${campaign.title} — CreatorBridge`;
      contentEl.innerHTML = renderCampaignDetail(campaign);
      stateEl.hidden = true;
      contentEl.hidden = false;
      await authReady;
      syncApplyPanel();

      window.addEventListener("auth:change", () => syncApplyPanel());
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
    }
  }

  document.addEventListener("DOMContentLoaded", initCampaignDetailPage);
})();
