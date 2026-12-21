/* CreatorBridge — 6-Digit OTP Email Verification Page */

(function () {
  "use strict";

  const { authReady, updateCurrentUser } = window.CreatorBridgeApp;
  let cooldownTimer = null;

  function getSafeNextUrl(user) {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next") || "";
    const isAuthPath =
      next.startsWith("/pages/login.html") ||
      next.startsWith("/pages/signup.html") ||
      next.startsWith("/pages/verify-email.html");
    if (next.startsWith("/") && !next.startsWith("//") && !isAuthPath) {
      return next;
    }
    if (user && user.role === "brand") return "/pages/brand.html";
    return "/pages/campaigns.html";
  }

  function startResendCooldown(seconds) {
    const btn = document.getElementById("resend-otp-btn");
    if (!btn) return;
    if (cooldownTimer) clearInterval(cooldownTimer);

    let remaining = seconds;
    btn.disabled = true;
    btn.textContent = `Resend in ${remaining}s`;

    cooldownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
        btn.disabled = false;
        btn.textContent = "Resend Code";
      } else {
        btn.textContent = `Resend in ${remaining}s`;
      }
    }, 1000);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const subtitleEl = document.getElementById("verify-subtitle");
    const feedbackEl = document.getElementById("verify-feedback");
    const loginPromptEl = document.getElementById("verify-login-prompt");
    const alreadyDoneEl = document.getElementById("verify-already-done");
    const continueLink = document.getElementById("verify-continue-link");
    const form = document.getElementById("verify-form");
    const skipLink = document.getElementById("verify-skip-link");
    const codeInput = document.getElementById("otp-code");
    const submitBtn = document.getElementById("verify-submit-btn");
    const resendBtn = document.getElementById("resend-otp-btn");

    const user = await authReady;
    if (!user) {
      subtitleEl.textContent = "Sign in to verify your email address.";
      loginPromptEl.hidden = false;
      return;
    }

    const nextUrl = getSafeNextUrl(user);
    continueLink.href = nextUrl;
    skipLink.href = nextUrl;

    if (user.email_verified) {
      subtitleEl.textContent = `Confirmed for ${user.email}.`;
      alreadyDoneEl.hidden = false;
      return;
    }

    subtitleEl.textContent = `We sent a 6-digit code to ${user.email}.`;
    form.hidden = false;

    const params = new URLSearchParams(window.location.search);
    if (params.get("delivery") === "console_dev") {
      feedbackEl.className = "callout callout--muted";
      feedbackEl.textContent =
        "Dev mode: Email delivery is not configured yet, so your 6-digit code was logged locally.";
      feedbackEl.hidden = false;
    }

    codeInput.addEventListener("input", () => {
      codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      feedbackEl.hidden = true;
      const code = codeInput.value.trim();

      if (!/^\d{6}$/.test(code)) {
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = "Please enter all 6 digits.";
        feedbackEl.hidden = false;
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = "Verifying...";

      try {
        const data = await window.CreatorBridgeAPI.verifyEmail(code);
        updateCurrentUser(data.user);
        form.hidden = true;
        feedbackEl.className = "callout callout--success";
        feedbackEl.textContent = "Email verified! Taking you to your workspace...";
        feedbackEl.hidden = false;
        setTimeout(() => {
          window.location.href = getSafeNextUrl(data.user);
        }, 900);
      } catch (error) {
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = error.message;
        feedbackEl.hidden = false;
        submitBtn.disabled = false;
        submitBtn.textContent = "Verify Email";
      }
    });

    resendBtn.addEventListener("click", async () => {
      feedbackEl.hidden = true;
      resendBtn.disabled = true;
      try {
        const data = await window.CreatorBridgeAPI.resendVerification();
        feedbackEl.className =
          data.delivery === "console_dev"
            ? "callout callout--muted"
            : "callout callout--success";
        feedbackEl.textContent = data.message || "Fresh code sent!";
        feedbackEl.hidden = false;
        startResendCooldown(60);
      } catch (error) {
        feedbackEl.className = "callout callout--error";
        feedbackEl.textContent = error.message;
        feedbackEl.hidden = false;
        const wait = error.details && error.details.retry_after_seconds;
        if (wait) {
          startResendCooldown(wait);
        } else {
          resendBtn.disabled = false;
        }
      }
    });
  });
})();
