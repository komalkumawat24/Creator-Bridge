/* Login and signup page handlers. */

(function () {
  "use strict";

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

  /** Allow same-origin relative redirects only. */
  function getSafeNextUrl(user) {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next") || "";
    const isAuthPath =
      next.startsWith("/pages/login.html") ||
      next.startsWith("/pages/signup.html");
    if (next.startsWith("/") && !next.startsWith("//") && !isAuthPath) {
      if (user.role === "creator" && (next.startsWith("/pages/brand.html") || next === "/pages/creator.html")) {
        return "/pages/campaigns.html";
      }
      return next;
    }
    return user.role === "brand" ? "/pages/brand.html" : "/pages/campaigns.html";
  }

  function preserveNextOnSwitchLink(linkId, targetPath) {
    const link = document.getElementById(linkId);
    if (!link) return;
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next");
    if (next) {
      link.href = `${targetPath}?next=${encodeURIComponent(next)}`;
    }
  }

  function syncRoleFields() {
    const selected = document.querySelector('input[name="signup-role"]:checked');
    const role = selected ? selected.value : "creator";
    const isBrand = role === "brand";

    const creatorFields = document.getElementById("signup-creator-fields");
    const brandFields = document.getElementById("signup-brand-fields");
    if (creatorFields) creatorFields.hidden = isBrand;
    if (brandFields) brandFields.hidden = !isBrand;
  }

  function initLoginForm() {
    const form = document.getElementById("login-form");
    const feedback = document.getElementById("auth-feedback");
    const btn = document.getElementById("login-submit-btn");
    if (!form) return;

    preserveNextOnSwitchLink("switch-to-signup", "/pages/signup.html");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      feedback.hidden = true;

      const email = document.getElementById("login-email").value.trim();
      const password = document.getElementById("login-password").value;

      const clientErrors = {};
      if (!email) clientErrors.email = "Email is required.";
      if (!password) clientErrors.password = "Password is required.";
      if (Object.keys(clientErrors).length > 0) {
        showFieldErrors(form, clientErrors);
        return;
      }

      btn.disabled = true;
      btn.textContent = "Logging in...";
      try {
        const data = await window.CreatorBridgeAPI.login({ email, password });
        window.location.href = getSafeNextUrl(data.user);
      } catch (error) {
        showFieldErrors(form, error.details);
        feedback.className = "callout callout--error";
        feedback.textContent = error.message;
        feedback.hidden = false;
        btn.disabled = false;
        btn.textContent = "Log In";
      }
    });
  }

  function initLiveHandleChecker() {
    const handleInput = document.getElementById("signup-handle");
    const platformSelect = document.getElementById("signup-platform");
    const statusEl = document.getElementById("handle-status");
    const previewLink = document.getElementById("handle-preview-link");
    if (!handleInput || !platformSelect || !statusEl || !previewLink) return () => true;

    let timer = null;
    let latestCheckId = 0;
    let lastResult = { handle: "", valid: false, available: false };

    function updatePreview(rawHandle, platform, isValid) {
      const cleaned = rawHandle.trim().replace(/^@+/, "");
      if (platform === "instagram" && isValid && cleaned) {
        previewLink.href = `https://www.instagram.com/${encodeURIComponent(cleaned)}/`;
        previewLink.hidden = false;
      } else {
        previewLink.hidden = true;
        previewLink.removeAttribute("href");
      }
    }

    async function runCheck() {
      const rawHandle = handleInput.value.trim();
      const platform = platformSelect.value.trim().toLowerCase();

      if (!rawHandle || rawHandle === "@") {
        statusEl.textContent = "";
        statusEl.className = "handle-status";
        updatePreview("", platform, false);
        lastResult = { handle: "", valid: false, available: false };
        return;
      }

      const checkId = ++latestCheckId;
      statusEl.textContent = "Checking availability...";
      statusEl.className = "handle-status";
      updatePreview("", platform, false);

      try {
        const result = await window.CreatorBridgeAPI.checkHandle(rawHandle, platform);
        // Ignore stale responses if the user kept typing.
        if (checkId !== latestCheckId) return;

        lastResult = {
          handle: rawHandle,
          valid: Boolean(result.valid),
          available: Boolean(result.available),
        };

        if (!result.valid) {
          statusEl.textContent = `✗ ${result.reason}`;
          statusEl.className = "handle-status handle-status--bad";
          updatePreview(rawHandle, platform, false);
        } else if (result.available) {
          statusEl.textContent = `✓ ${result.reason}`;
          statusEl.className = "handle-status handle-status--ok";
          updatePreview(result.handle || rawHandle, platform, true);
        } else {
          statusEl.textContent = `✗ ${result.reason}`;
          statusEl.className = "handle-status handle-status--bad";
          updatePreview(result.handle || rawHandle, platform, true);
        }
      } catch (_err) {
        if (checkId !== latestCheckId) return;
        statusEl.textContent = "";
        statusEl.className = "handle-status";
      }
    }

    function scheduleCheck() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(runCheck, 350);
    }

    handleInput.addEventListener("input", scheduleCheck);
    platformSelect.addEventListener("change", () => {
      if (handleInput.value.trim()) runCheck();
      else updatePreview("", platformSelect.value, false);
    });

    return () => {
      const current = handleInput.value.trim();
      if (lastResult.handle === current && (!lastResult.valid || !lastResult.available)) {
        return false;
      }
      return true;
    };
  }

  function initSignupForm() {
    const form = document.getElementById("signup-form");
    const feedback = document.getElementById("auth-feedback");
    const btn = document.getElementById("signup-submit-btn");
    if (!form) return;

    preserveNextOnSwitchLink("switch-to-login", "/pages/login.html");

    document.querySelectorAll('input[name="signup-role"]').forEach((radio) => {
      radio.addEventListener("change", syncRoleFields);
    });
    syncRoleFields();
    const isHandleCheckOkay = initLiveHandleChecker();

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      feedback.hidden = true;

      const selected = document.querySelector('input[name="signup-role"]:checked');
      const role = selected ? selected.value : "creator";
      const payload = {
        role,
        display_name: document.getElementById("signup-name").value.trim(),
        email: document.getElementById("signup-email").value.trim(),
        password: document.getElementById("signup-password").value,
      };

      const clientErrors = {};
      if (payload.display_name.length < 2) {
        clientErrors.display_name = "Name must be at least 2 characters.";
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.email)) {
        clientErrors.email = "Enter a valid email address.";
      }
      if (payload.password.length < 8) {
        clientErrors.password = "Password must be at least 8 characters.";
      }

      if (role === "brand") {
        payload.company_name = document.getElementById("signup-company").value.trim();
        payload.industry = document.getElementById("signup-industry").value.trim();
        if (payload.company_name.length < 2) {
          clientErrors.company_name = "Company name is required.";
        }
        if (!payload.industry) {
          clientErrors.industry = "Industry is required.";
        }
      } else {
        payload.handle = document.getElementById("signup-handle").value.trim();
        payload.platform = document.getElementById("signup-platform").value.trim();
        payload.niche = document.getElementById("signup-niche").value.trim();
        if (!payload.handle) {
          clientErrors.handle = "Creator handle is required.";
        } else if (!isHandleCheckOkay()) {
          clientErrors.handle = "Please enter a valid, available handle.";
        }
        if (!payload.niche) {
          clientErrors.niche = "Niche is required.";
        }
      }

      if (Object.keys(clientErrors).length > 0) {
        showFieldErrors(form, clientErrors);
        feedback.className = "callout callout--error";
        feedback.textContent = "Please fix the highlighted fields.";
        feedback.hidden = false;
        return;
      }

      btn.disabled = true;
      btn.textContent = "Creating account...";
      try {
        const data = await window.CreatorBridgeAPI.signup(payload);
        const targetNext = encodeURIComponent(getSafeNextUrl(data.user));
        const deliveryParam =
          data.verification_delivery === "console_dev" ? "&delivery=console_dev" : "";
        window.location.href = `/pages/verify-email.html?next=${targetNext}${deliveryParam}`;
      } catch (error) {
        showFieldErrors(form, error.details);
        feedback.className = "callout callout--error";
        feedback.textContent = error.message;
        feedback.hidden = false;
        btn.disabled = false;
        btn.textContent = "Create Account";
      }
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    initLoginForm();
    initSignupForm();

    // If already logged in, send them straight to their workspace.
    const existing = await window.CreatorBridgeApp.authReady;
    if (existing) {
      window.location.href = getSafeNextUrl(existing);
    }
  });
})();
