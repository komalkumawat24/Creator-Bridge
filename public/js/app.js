/* CreatorBridge shared app shell, auth header, and helpers. */

(function () {
  "use strict";

  const NAV_ROLE_HINT_KEY = "creatorbridge_nav_role";
  let currentUser = null;
  let resolveAuthReady;
  const authReady = new Promise((resolve) => {
    resolveAuthReady = resolve;
  });

  function readNavRoleHint() {
    try {
      return localStorage.getItem(NAV_ROLE_HINT_KEY) || "";
    } catch (_err) {
      return "";
    }
  }

  function writeNavRoleHint(role) {
    try {
      if (role === "creator" || role === "brand") {
        localStorage.setItem(NAV_ROLE_HINT_KEY, role);
      } else {
        localStorage.removeItem(NAV_ROLE_HINT_KEY);
      }
    } catch (_err) {
      // Non-fatal; ignore storage errors.
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function isSafeImageUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return false;
    if (rawUrl.startsWith("/assets/") && !rawUrl.includes("..")) return true;
    if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawUrl)) {
      return rawUrl.length <= 700000;
    }
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (_err) {
      return false;
    }
  }

  function getInitials(name) {
    const words = String(name || "?")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }

  /** Compress and resize an uploaded image in the browser to a JPEG data URL. */
  function compressImageFile(file, options = {}) {
    const maxWidth = options.maxWidth || 1000;
    const maxHeight = options.maxHeight || 650;
    const squareCrop = Boolean(options.squareCrop);
    const quality = options.quality || 0.82;

    return new Promise((resolve, reject) => {
      if (!file) {
        reject(new Error("No image selected."));
        return;
      }
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        reject(new Error("Please upload a JPG, PNG, or WebP image."));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error("Image is too large (max 8 MB before compression)."));
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read that image file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("That file could not be loaded as an image."));
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");

          if (squareCrop) {
            const size = maxWidth;
            const side = Math.min(img.width, img.height);
            const sx = (img.width - side) / 2;
            const sy = (img.height - side) / 2;
            canvas.width = size;
            canvas.height = size;
            ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          } else {
            let width = img.width;
            let height = img.height;
            const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
            canvas.width = width;
            canvas.height = height;
            ctx.drawImage(img, 0, 0, width, height);
          }

          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          if (dataUrl.length > 700000) {
            const fallbackUrl = canvas.toDataURL("image/jpeg", 0.65);
            if (fallbackUrl.length > 700000) {
              reject(new Error("Compressed image is still too large. Try a smaller photo."));
              return;
            }
            resolve(fallbackUrl);
            return;
          }
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function formatCurrencyCents(subunits, currency = "INR") {
    const numeric = Number(subunits);
    if (!Number.isFinite(numeric)) return "—";
    const resolvedCurrency = currency || "INR";
    const locale = resolvedCurrency === "INR" ? "en-IN" : "en-US";
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: resolvedCurrency,
      maximumFractionDigits: numeric % 100 === 0 ? 0 : 2,
    }).format(numeric / 100);
  }

  function getCurrentUser() {
    return currentUser;
  }

  function updateUserSummary(user) {
    const summaryEl = document.getElementById("active-user-summary");
    if (!summaryEl) return;

    if (!summaryEl.dataset.guestText) {
      summaryEl.dataset.guestText = summaryEl.textContent.trim();
    }

    if (!user) {
      summaryEl.textContent = summaryEl.dataset.guestText;
      return;
    }

    if (user.role === "brand") {
      summaryEl.textContent = `Signed in as ${user.display_name} (${user.company_name} · Brand)`;
    } else {
      summaryEl.textContent = `Signed in as ${user.display_name} (${user.handle} · Creator)`;
    }
  }

  function renderNavForRole(role) {
    const navEl = document.querySelector(".site-nav");
    if (!navEl) return;

    const path = window.location.pathname;
    const hasId = new URLSearchParams(window.location.search).has("id");
    const isHome = path === "/" || path.endsWith("/index.html");
    const isCampaigns = path.endsWith("/campaigns.html") || path.endsWith("/campaign.html");
    const isCreators = path.endsWith("/creator.html");
    const isBrand = path.endsWith("/brand.html");

    const links = [
      { href: "/", label: "Home", active: isHome },
      { href: "/pages/campaigns.html", label: "Campaigns", active: isCampaigns },
    ];

    if (role === "creator") {
      // Creators never see Creators directory or Brand Workspace.
      links.push({
        href: "/pages/creator.html",
        label: "My Applications",
        active: isCreators && !hasId,
      });
    } else if (role === "brand" || role === "guest") {
      // Brands and confirmed logged-out visitors see all sections.
      links.push({ href: "/pages/creator.html", label: "Creators", active: isCreators });
      links.push({ href: "/pages/brand.html", label: "Brand Workspace", active: isBrand });
    }

    navEl.innerHTML = links
      .map(
        (link) =>
          `<a class="nav-link${link.active ? " nav-link--active" : ""}" href="${link.href}">${link.label}</a>`
      )
      .join("");
  }

  function renderNavForUser(user) {
    if (user && (user.role === "creator" || user.role === "brand")) {
      writeNavRoleHint(user.role);
      renderNavForRole(user.role);
    } else {
      writeNavRoleHint("");
      renderNavForRole("guest");
    }
  }

  function updateVerifyBanner(user) {
    const existing = document.getElementById("global-verify-banner");
    const isVerifyPage = window.location.pathname.endsWith("/verify-email.html");

    if (!user || user.email_verified || isVerifyPage) {
      if (existing) existing.remove();
      return;
    }

    const nextParam = encodeURIComponent(window.location.pathname + window.location.search);
    const markup = `
      <div class="container verify-banner__inner">
        <span>Please verify your email (<strong>${escapeHtml(user.email)}</strong>) to confirm your account.</span>
        <a href="/pages/verify-email.html?next=${nextParam}">Verify now &rarr;</a>
      </div>
    `;

    if (existing) {
      existing.innerHTML = markup;
      return;
    }

    const banner = document.createElement("div");
    banner.id = "global-verify-banner";
    banner.className = "verify-banner";
    banner.setAttribute("role", "status");
    banner.innerHTML = markup;

    const header = document.querySelector(".site-header");
    if (header && header.parentNode) {
      header.insertAdjacentElement("afterend", banner);
    }
  }

  function renderAuthBar(user) {
    const authBar = document.getElementById("auth-bar");
    if (!authBar) return;

    if (!user) {
      updateVerifyBanner(null);
      const nextParam = encodeURIComponent(window.location.pathname + window.location.search);
      const isAuthPage =
        window.location.pathname.endsWith("/login.html") ||
        window.location.pathname.endsWith("/signup.html");
      const loginHref = isAuthPage ? "/pages/login.html" : `/pages/login.html?next=${nextParam}`;
      const signupHref = isAuthPage ? "/pages/signup.html" : `/pages/signup.html?next=${nextParam}`;

      authBar.innerHTML = `
        <a class="btn btn--secondary btn--sm" href="${loginHref}">Log in</a>
        <a class="btn btn--primary btn--sm" href="${signupHref}">Sign up</a>
      `;
      return;
    }

    const roleLabel = user.role === "brand" ? "Brand" : "Creator";
    const chipLabel =
      user.role === "brand" ? user.company_name || user.display_name : user.handle || user.display_name;
    const chipHref =
      user.role === "creator" && user.creator_profile_id
        ? `/pages/creator.html?id=${encodeURIComponent(user.creator_profile_id)}`
        : "/pages/brand.html";

    const chipAvatar =
      user.role === "creator" && isSafeImageUrl(user.avatar_url)
        ? `<img class="avatar avatar--sm" src="${escapeHtml(user.avatar_url)}" alt="" />`
        : "";

    const verifiedBadge = user.email_verified
      ? `<span class="verified-tick" title="Verified email" aria-label="Verified email">&#10003;</span>`
      : "";

    authBar.innerHTML = `
      <a class="user-chip" href="${chipHref}" style="text-decoration: none;">
        ${chipAvatar}
        <span>${escapeHtml(chipLabel)}</span>
        ${verifiedBadge}
        <span class="badge badge--primary">${roleLabel}</span>
      </a>
      <button id="logout-btn" class="btn btn--secondary btn--sm" type="button">Log out</button>
    `;

    updateVerifyBanner(user);

    const logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        logoutBtn.disabled = true;
        try {
          await window.CreatorBridgeAPI.logout();
          currentUser = null;
          renderNavForUser(null);
          renderAuthBar(null);
          updateUserSummary(null);
          window.dispatchEvent(new CustomEvent("auth:change", { detail: null }));
        } catch (_err) {
          logoutBtn.disabled = false;
        }
      });
    }
  }

  async function initAuthHeader() {
    try {
      const data = await window.CreatorBridgeAPI.getCurrentUser();
      currentUser = data && data.user ? data.user : null;
    } catch (error) {
      currentUser = null;
      const errorEl = document.getElementById("auth-error");
      if (errorEl) {
        errorEl.textContent = error.message;
        errorEl.hidden = false;
      }
    }

    renderNavForUser(currentUser);
    renderAuthBar(currentUser);
    updateUserSummary(currentUser);
    resolveAuthReady(currentUser);
    window.dispatchEvent(new CustomEvent("auth:change", { detail: currentUser }));
  }

  window.CreatorBridgeApp = {
    escapeHtml,
    isSafeImageUrl,
    getInitials,
    compressImageFile,
    formatCurrencyCents,
    getCurrentUser,
    updateCurrentUser(user) {
      currentUser = user;
      renderNavForUser(user);
      renderAuthBar(user);
      updateUserSummary(user);
    },
    authReady,
  };

  document.addEventListener("DOMContentLoaded", () => {
    // Render cached role hint immediately to prevent nav flicker.
    const hint = readNavRoleHint();
    if (hint) {
      renderNavForRole(hint);
    }
    initAuthHeader();
  });
})();
