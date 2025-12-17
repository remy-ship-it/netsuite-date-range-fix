(() => {
  // ---- debug toggle ----
  const debugEnabled = () => {
    try { return localStorage.getItem("NS_ALERT_DEBUG") === "1"; } catch { return false; }
  };
  const log = (...args) => { if (debugEnabled()) console.log("[NS Ext][page]", ...args); };

  // ---- state: detect user intent to refresh ----
  window.__NS_ALERT_EXT__ = window.__NS_ALERT_EXT__ || {
    injectedAt: Date.now(),
    refreshIntentUntil: 0,
    bypassHits: 0,
    realValidationHits: 0
  };

  const setRefreshIntent = (ms = 1500) => {
    window.__NS_ALERT_EXT__.refreshIntentUntil = Date.now() + ms;
    log("refresh intent set", window.__NS_ALERT_EXT__.refreshIntentUntil);
  };

  const isRefreshIntent = () => Date.now() < (window.__NS_ALERT_EXT__.refreshIntentUntil || 0);

  // ---- detect Refresh / Run / Submit (best-effort across NetSuite pages) ----
  document.addEventListener("click", (e) => {
    const el = e.target?.closest?.("button, input[type=button], input[type=submit], a");
    if (!el) return;

    const txt = (el.innerText || el.value || el.getAttribute("title") || "").trim().toLowerCase();
    const id = (el.id || "").toLowerCase();
    const name = (el.name || "").toLowerCase();

    const looksLikeRefresh =
      txt === "refresh" || txt.includes("refresh") ||
      txt.includes("run report") || txt.includes("run") ||
      txt.includes("update") ||
      id.includes("refresh") || name.includes("refresh");

    if (looksLikeRefresh) setRefreshIntent();
  }, true);

  document.addEventListener("submit", () => setRefreshIntent(), true);

  // ---- Optional: suppress just the annoying alert (doesn't affect value sticking) ----
  const originalAlert = window.alert?.bind(window);
  window.alert = function (msg) {
    const text = String(msg ?? "");
    const isDateRangeAlert =
      text.includes("Please enter a valid date range") ||
      text.includes("The From date must precede the To date");
    if (isDateRangeAlert) {
      log("suppressed alert", text);
      return;
    }
    return originalAlert ? originalAlert(msg) : undefined;
  };

  // ---- Core patch: validatePeriodRange should NOT block dropdown selection ----
  function patchValidatePeriodRange() {
    if (typeof window.validatePeriodRange !== "function") return false;

    // Avoid double-patching
    if (window.validatePeriodRange.__ns_patched) return true;

    const origValidate = window.validatePeriodRange;

    const wrapped = function (...args) {
      if (isRefreshIntent()) {
        window.__NS_ALERT_EXT__.realValidationHits++;
        log("validatePeriodRange: REAL validation (refresh)", {
          hits: window.__NS_ALERT_EXT__.realValidationHits
        });
        return origValidate.apply(this, args);
      }

      window.__NS_ALERT_EXT__.bypassHits++;
      log("validatePeriodRange: BYPASSED (dropdown change)", {
        hits: window.__NS_ALERT_EXT__.bypassHits,
        args: args?.map(a => (a && a.name) ? a.name : typeof a)
      });

      // Allow temporary invalid intermediate states
      return true;
    };

    wrapped.__ns_patched = true;
    wrapped.__ns_original = origValidate;
    window.validatePeriodRange = wrapped;

    log("patched validatePeriodRange");
    return true;
  }

  // ---- Extra safety: stop inline onchange on the hidden From/To fields during selection ----
  // This prevents NetSuite’s inline handler from running other logic when range is invalid.
  // We only block when NOT refresh intent.
  function attachHiddenFieldGuards() {
    const form = document.forms["footerform"];
    if (!form) return false;

    const from = form.elements["crit_1_from"];
    const to = form.elements["crit_1_to"];

    if (!from || !to) return false;

    const guard = (e) => {
      const target = e.target;
      if (target !== from && target !== to) return;

      if (!isRefreshIntent()) {
        // Block NetSuite inline onchange handler from executing right now
        e.stopImmediatePropagation();
        log("blocked hidden onchange (temporary selection)", {
          field: target.name,
          value: target.value
        });

        // Do not preventDefault; we want value to stick.
      }
    };

    // Capture phase runs before inline onchange handlers
    from.addEventListener("change", guard, true);
    to.addEventListener("change", guard, true);

    log("attached guards for hidden fields", { from: from.id, to: to.id });
    return true;
  }

  // ---- bootstrap with retries (NetSuite loads stuff late) ----
  let tries = 0;
  const timer = setInterval(() => {
    tries++;

    const okValidate = patchValidatePeriodRange();
    const okGuards = attachHiddenFieldGuards();

    if ((okValidate && okGuards) || tries >= 30) {
      clearInterval(timer);
      log("bootstrap done", { okValidate, okGuards, tries });
    }
  }, 200);

  log("extension installed on page", { href: location.href, top: window.top === window });
})();
