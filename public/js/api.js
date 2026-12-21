/* CreatorBridge API client */

(function () {
  "use strict";

  /** API error retaining HTTP status and validation details. */
  class ApiError extends Error {
    constructor(message, status, details = null) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.details = details;
    }
  }

  /** Fetch wrapper returning parsed JSON or throwing ApiError. */
  async function request(path, options = {}) {
    const fetchOptions = {
      method: options.method || "GET",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(options.headers || {}),
      },
    };

    if (options.body !== undefined) {
      fetchOptions.headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await fetch(path, fetchOptions);
    } catch (_networkError) {
      throw new ApiError(
        "Could not reach the server. Please check your connection and try again.",
        0
      );
    }

    // Parse JSON when present.
    let data = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch (_parseError) {
        data = null;
      }
    }

    if (!response.ok) {
      const message =
        (data && data.error) || `Request failed with status ${response.status}`;
      throw new ApiError(message, response.status, data ? data.details : null);
    }

    return data;
  }

  /** Check API and database health (returns raw status even on 503). */
  async function getHealth() {
    const response = await fetch("/api/health", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    let data = null;
    try {
      data = await response.json();
    } catch (_err) {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  }

  function getCurrentUser() {
    return request("/api/auth/me");
  }

  function signup(payload) {
    return request("/api/auth/signup", {
      method: "POST",
      body: payload,
    });
  }

  function login(payload) {
    return request("/api/auth/login", {
      method: "POST",
      body: payload,
    });
  }

  function logout() {
    return request("/api/auth/logout", { method: "POST" });
  }

  function verifyEmail(code) {
    return request("/api/auth/verify-email", {
      method: "POST",
      body: { code },
    });
  }

  function resendVerification() {
    return request("/api/auth/resend-verification", { method: "POST" });
  }

  function checkHandle(handle, platform = "instagram") {
    const params = new URLSearchParams({ handle, platform });
    return request(`/api/auth/check-handle?${params.toString()}`);
  }

  function getCampaigns(filters = {}) {
    const params = new URLSearchParams();
    if (filters.platform) params.set("platform", filters.platform);
    if (filters.niche) params.set("niche", filters.niche);
    if (filters.status) params.set("status", filters.status);
    if (filters.collab_type) params.set("collab_type", filters.collab_type);
    if (filters.q) params.set("q", filters.q);
    if (filters.sort) params.set("sort", filters.sort);
    if (filters.brand_profile_id) {
      params.set("brand_profile_id", filters.brand_profile_id);
    }

    const queryString = params.toString();
    const path = queryString ? `/api/campaigns?${queryString}` : "/api/campaigns";
    return request(path);
  }

  function getCampaign(campaignId) {
    return request(`/api/campaigns/${encodeURIComponent(campaignId)}`);
  }

  function createCampaign(payload) {
    return request("/api/campaigns", {
      method: "POST",
      body: payload,
    });
  }

  function updateCampaign(campaignId, payload) {
    return request(`/api/campaigns/${encodeURIComponent(campaignId)}`, {
      method: "PATCH",
      body: payload,
    });
  }

  function deleteCampaign(campaignId) {
    return request(`/api/campaigns/${encodeURIComponent(campaignId)}`, {
      method: "DELETE",
    });
  }

  function getCreators(filters = {}) {
    const params = new URLSearchParams();
    if (filters.platform) params.set("platform", filters.platform);
    if (filters.niche) params.set("niche", filters.niche);
    if (filters.tier) params.set("tier", filters.tier);
    if (filters.q) params.set("q", filters.q);

    const queryString = params.toString();
    const path = queryString ? `/api/creators?${queryString}` : "/api/creators";
    return request(path);
  }

  function getCreator(creatorId) {
    return request(`/api/creators/${encodeURIComponent(creatorId)}`);
  }

  function updateCreator(creatorId, payload) {
    return request(`/api/creators/${encodeURIComponent(creatorId)}`, {
      method: "PATCH",
      body: payload,
    });
  }

  function getApplications(filters = {}) {
    const params = new URLSearchParams();
    if (filters.campaign_id) params.set("campaign_id", filters.campaign_id);
    if (filters.creator_profile_id) {
      params.set("creator_profile_id", filters.creator_profile_id);
    }
    if (filters.brand_profile_id) {
      params.set("brand_profile_id", filters.brand_profile_id);
    }
    if (filters.status) params.set("status", filters.status);

    const queryString = params.toString();
    const path = queryString
      ? `/api/applications?${queryString}`
      : "/api/applications";
    return request(path);
  }

  function createApplication(payload) {
    return request("/api/applications", {
      method: "POST",
      body: payload,
    });
  }

  function updateApplicationStatus(applicationId, payload) {
    return request(
      `/api/applications/${encodeURIComponent(applicationId)}/status`,
      {
        method: "PATCH",
        body: payload,
      }
    );
  }

  window.CreatorBridgeAPI = {
    ApiError,
    request,
    getHealth,
    getCurrentUser,
    signup,
    login,
    logout,
    verifyEmail,
    resendVerification,
    checkHandle,
    getCampaigns,
    getCampaign,
    createCampaign,
    updateCampaign,
    deleteCampaign,
    getCreators,
    getCreator,
    updateCreator,
    getApplications,
    createApplication,
    updateApplicationStatus,
  };
})();
