/* Campaigns listing and home metrics. */

(function () {
  "use strict";

  const { escapeHtml, formatCurrencyCents } = window.CreatorBridgeApp;

  function statusBadgeClass(status) {
    if (status === "open") return "badge badge--success";
    if (status === "draft") return "badge badge--warning";
    return "badge badge--neutral";
  }

  function formatLabel(value) {
    if (!value) return "—";
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function platformBadgeClass(platform) {
    if (platform === "instagram") return "badge badge--instagram";
    if (platform === "youtube") return "badge badge--youtube";
    if (platform === "tiktok") return "badge badge--tiktok";
    if (platform === "blog") return "badge badge--blog";
    return "badge badge--primary";
  }

  function getSafeImageUrl(rawUrl) {
    return window.CreatorBridgeApp.isSafeImageUrl(rawUrl) ? rawUrl : null;
  }

  function collabBadgeMeta(collabType) {
    if (collabType === "barter") return { cls: "badge badge--barter", label: "Barter" };
    if (collabType === "hybrid") return { cls: "badge badge--hybrid", label: "Paid + Barter" };
    return { cls: "badge badge--paid", label: "Paid" };
  }

  function renderCampaignCard(campaign) {
    const id = encodeURIComponent(campaign.id);
    const title = escapeHtml(campaign.title);
    const brand = escapeHtml(campaign.company_name);
    const platform = escapeHtml(formatLabel(campaign.platform));
    const niche = escapeHtml(formatLabel(campaign.niche));
    const status = escapeHtml(formatLabel(campaign.status));
    const collab = collabBadgeMeta(campaign.collab_type);
    const budget = escapeHtml(
      formatCurrencyCents(campaign.budget_cents, campaign.currency)
    );
    const deadline = campaign.deadline ? escapeHtml(campaign.deadline) : "Flexible";
    const appCount = Number(campaign.application_count) || 0;
    const appLabel = appCount === 1 ? "1 application" : `${appCount} applications`;
    const deliverables = escapeHtml(campaign.deliverables || "See brief for deliverables");
    const trustBadge = campaign.is_demo
      ? `<span class="badge badge--demo">Demo</span>`
      : campaign.brand_email_verified
        ? `<span class="verified-tick" title="Verified brand email" aria-label="Verified brand">&#10003;</span>`
        : "";
    const safeImg = getSafeImageUrl(campaign.image_url);
    const mediaHtml = safeImg
      ? `<a class="campaign-card__media" href="/pages/campaign.html?id=${id}">
           <img class="campaign-card__img" src="${escapeHtml(safeImg)}" alt="${title}" loading="lazy" />
         </a>`
      : `<a class="campaign-card__media" href="/pages/campaign.html?id=${id}">
           <div class="campaign-card__placeholder">${niche}</div>
         </a>`;

    return `
      <article class="campaign-card">
        ${mediaHtml}
        <div class="campaign-card__body">
          <div class="campaign-card__top">
            <div class="badge-group">
              <span class="${platformBadgeClass(campaign.platform)}">${platform}</span>
              <span class="${collab.cls}">${collab.label}</span>
              <span class="badge badge--neutral">${niche}</span>
            </div>
            <span class="${statusBadgeClass(campaign.status)}">${status}</span>
          </div>

          <div>
            <h3 class="campaign-card__title">
              <a href="/pages/campaign.html?id=${id}">${title}</a>
            </h3>
            <p class="campaign-card__brand">by ${brand} ${trustBadge}</p>
          </div>

          <p class="muted line-clamp-2" style="margin: 0;">${escapeHtml(campaign.description)}</p>

          <div class="campaign-card__specs">
            <div class="campaign-card__spec-row">
              <span class="spec-label">Deliverables</span>
              <span class="spec-val line-clamp-1">${deliverables}</span>
            </div>
            <div class="campaign-card__spec-row">
              <span class="spec-label">Deadline</span>
              <span class="spec-val">${deadline}</span>
            </div>
            <div class="campaign-card__spec-row">
              <span class="spec-label">Applicants</span>
              <span class="spec-val">${escapeHtml(appLabel)}</span>
            </div>
          </div>

          <div class="campaign-card__footer">
            <div>
              <span class="campaign-card__budget">${budget}</span>
              <span class="budget-unit">per campaign</span>
            </div>
            <a class="btn btn--secondary btn--sm" href="/pages/campaign.html?id=${id}">
              View details
            </a>
          </div>
        </div>
      </article>
    `;
  }

  function readFiltersFromForm() {
    return {
      q: document.getElementById("filter-search").value.trim(),
      platform: document.getElementById("filter-platform").value.trim(),
      collab_type: document.getElementById("filter-collab-type").value.trim(),
      niche: document.getElementById("filter-niche").value.trim(),
      status: document.getElementById("filter-status").value.trim(),
      sort: document.getElementById("filter-sort").value.trim(),
    };
  }

  function updateBentoStats(campaigns) {
    const countStat = document.getElementById("stat-campaign-count");
    const poolStat = document.getElementById("stat-budget-pool");
    const avgStat = document.getElementById("stat-avg-budget");
    const platformsStat = document.getElementById("stat-platforms");
    if (!countStat || !poolStat || !avgStat || !platformsStat) return;

    const totalCount = campaigns.length;
    countStat.textContent = String(totalCount);

    if (totalCount === 0) {
      poolStat.textContent = "₹0";
      avgStat.textContent = "₹0";
      platformsStat.textContent = "0";
      return;
    }

    const totalCents = campaigns.reduce(
      (sum, item) => sum + (Number(item.budget_cents) || 0),
      0
    );
    const avgCents = Math.round(totalCents / totalCount);
    const uniquePlatforms = new Set(campaigns.map((item) => item.platform).filter(Boolean));
    const displayCurrency = campaigns[0].currency || "INR";

    poolStat.textContent = formatCurrencyCents(totalCents, displayCurrency);
    avgStat.textContent = formatCurrencyCents(avgCents, displayCurrency);
    platformsStat.textContent = String(uniquePlatforms.size);
  }

  async function loadCampaigns() {
    const gridEl = document.getElementById("campaign-grid");
    const stateEl = document.getElementById("campaign-state");
    const countEl = document.getElementById("campaign-count");
    if (!gridEl || !stateEl || !countEl) return;

    const filters = readFiltersFromForm();
    gridEl.innerHTML = "";
    stateEl.className = "callout callout--muted";
    stateEl.textContent = "Loading campaigns...";
    stateEl.hidden = false;
    countEl.textContent = "—";

    try {
      const data = await window.CreatorBridgeAPI.getCampaigns(filters);
      const campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];

      countEl.textContent =
        campaigns.length === 1 ? "1 result" : `${campaigns.length} results`;
      updateBentoStats(campaigns);

      if (campaigns.length === 0) {
        stateEl.textContent =
          "No campaigns match those filters. Try resetting a filter to see more.";
        stateEl.hidden = false;
        return;
      }

      stateEl.hidden = true;
      gridEl.innerHTML = campaigns.map(renderCampaignCard).join("");
    } catch (error) {
      stateEl.className = "callout callout--error";
      stateEl.textContent = error.message;
      stateEl.hidden = false;
      countEl.textContent = "—";
      updateBentoStats([]);
    }
  }

  async function loadHomeStats() {
    try {
      const data = await window.CreatorBridgeAPI.getCampaigns({ status: "open" });
      const campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
      updateBentoStats(campaigns);
    } catch (_err) {
      updateBentoStats([]);
    }
  }

  function initCampaignListPage() {
    const form = document.getElementById("campaign-filter-form");
    const clearBtn = document.getElementById("clear-filters-btn");
    if (!form) {
      // On the Home landing page, populate only the live Bento metrics strip.
      if (document.getElementById("stat-campaign-count")) {
        loadHomeStats();
      }
      return;
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      loadCampaigns();
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        document.getElementById("filter-search").value = "";
        document.getElementById("filter-platform").value = "";
        document.getElementById("filter-collab-type").value = "";
        document.getElementById("filter-niche").value = "";
        document.getElementById("filter-status").value = "open";
        document.getElementById("filter-sort").value = "newest";
        loadCampaigns();
      });
    }

    const sortEl = document.getElementById("filter-sort");
    if (sortEl) sortEl.addEventListener("change", loadCampaigns);

    loadCampaigns();
  }

  document.addEventListener("DOMContentLoaded", initCampaignListPage);
})();
