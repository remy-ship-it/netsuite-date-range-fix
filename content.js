(() => {
  // Inject external script file (NOT inline) to satisfy NetSuite CSP.
  const s = document.createElement("script");
  s.src = chrome.runtime.getURL("page.js");
  s.async = false;

  (document.documentElement || document.head).appendChild(s);

  // optional: remove after load
  s.onload = () => s.remove();
})();
